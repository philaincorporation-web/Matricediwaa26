import "server-only";
import { and, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { ACTIVATION_TTL_MS } from "@/lib/auth/constants";
import { hashPassword, PASSWORD_MIN_LENGTH } from "@/lib/auth/password";
import { revokeAllSessions, type SessionUser } from "@/lib/auth/session";
import { generateToken, hashToken } from "@/lib/auth/tokens";
import { can } from "@/lib/auth/permissions";
import { db, type Tx } from "@/lib/db";
import {
  accountTokens,
  chatReads,
  dossierViews,
  evaluations,
  juryAssignments,
  juryRecusals,
  notifications,
  presence,
  pushSubscriptions,
  userAvatars,
  users,
  userRole,
  type AccountStatus,
  type UserRole,
} from "@/lib/db/schema";

export class AccountError extends Error {}

export const newAccountSchema = z.object({
  name: z.string().trim().min(2, "Nom trop court.").max(120),
  email: z.email("Adresse e-mail invalide.").trim().toLowerCase().max(254),
  role: z.enum(userRole.enumValues),
});

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Au moins ${PASSWORD_MIN_LENGTH} caractères.`)
  .max(200);

async function appOrigin() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  // En ligne, jamais d'adresse tirée des en-têtes de la requête : adresse fixée par Vercel, sinon refus.
  if (process.env.NODE_ENV === "production") {
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    if (vercel) return `https://${vercel}`;
    throw new AccountError("Adresse du site non configurée (APP_URL) : impossible de créer un lien.");
  }
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

/** Lien de réinitialisation du mot de passe : valable 24 h, à usage unique. */
export const RESET_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_PATH = "/nouveau-mot-de-passe";

async function issueToken(tx: Tx, userId: string, createdBy: string | null, purpose: "activation" | "password_reset") {
  // Un seul lien valide à la fois : les précédents sont invalidés.
  await tx
    .update(accountTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(accountTokens.userId, userId), isNull(accountTokens.usedAt)));
  const token = generateToken();
  await tx.insert(accountTokens).values({
    tokenHash: hashToken(token),
    userId,
    purpose,
    expiresAt: new Date(Date.now() + (purpose === "activation" ? ACTIVATION_TTL_MS : RESET_TTL_MS)),
    createdBy,
  });
  return `${await appOrigin()}${purpose === "activation" ? "/activation" : RESET_PATH}/${token}`;
}

const issueActivationToken = (tx: Tx, userId: string, createdBy: string | null) => issueToken(tx, userId, createdBy, "activation");

function assertCanManage(actor: SessionUser) {
  if (!can(actor.role, "accounts.manage")) throw new AccountError("Accès refusé.");
}

/** Crée un compte « invité » et renvoie un lien d'activation à usage unique (72 h). */
export async function createAccount(actor: SessionUser, input: z.infer<typeof newAccountSchema>) {
  assertCanManage(actor);
  if (input.role === "super_admin" && !can(actor.role, "roles.grantSuperAdmin")) {
    throw new AccountError("Seul un Super Admin peut créer un compte Super Admin.");
  }
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(sql`lower(${users.email}) = ${input.email}`)
      .limit(1);
    if (existing) throw new AccountError("Un compte existe déjà avec cette adresse e-mail.");

    const [user] = await tx
      .insert(users)
      .values({ name: input.name, email: input.email, role: input.role, status: "invited" })
      .returning({ id: users.id });
    const link = await issueActivationToken(tx, user.id, actor.id);
    await audit(
      { actorId: actor.id, action: "account.created", entityType: "user", entityId: user.id, metadata: { role: input.role } },
      tx,
    );
    return { userId: user.id, activationLink: link };
  });
}

export async function regenerateActivationLink(actor: SessionUser, userId: string) {
  assertCanManage(actor);
  return db.transaction(async (tx) => {
    const [user] = await tx.select({ status: users.status, role: users.role }).from(users).where(eq(users.id, userId));
    if (!user) throw new AccountError("Compte introuvable.");
    // Qui détient le lien choisit le mot de passe : même règle que pour toute autre action sur un Super Admin.
    if (user.role === "super_admin" && !can(actor.role, "roles.grantSuperAdmin")) {
      throw new AccountError("Seul un Super Admin peut envoyer un lien à un Super Admin.");
    }
    if (user.status !== "invited") throw new AccountError("Ce compte est déjà activé.");
    const link = await issueActivationToken(tx, userId, actor.id);
    await audit({ actorId: actor.id, action: "account.activation_link_regenerated", entityType: "user", entityId: userId }, tx);
    return link;
  });
}

const INVALID_ACTIVATION = "Ce lien d'activation est invalide ou expiré.";

/** Vérifie qu'un lien d'activation est valide, sans le consommer. */
export async function findValidActivation(token: string) {
  const [row] = await db
    .select({ userId: users.id, name: users.name, email: users.email })
    .from(accountTokens)
    .innerJoin(users, eq(users.id, accountTokens.userId))
    .where(
      and(
        eq(accountTokens.tokenHash, hashToken(token)),
        eq(accountTokens.purpose, "activation"),
        isNull(accountTokens.usedAt),
        gt(accountTokens.expiresAt, new Date()),
        eq(users.status, "invited"),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function activateAccount(token: string, password: string) {
  // Lien vérifié avant le calcul (coûteux) du mot de passe : un lien inventé ne coûte presque rien au serveur.
  if (!(await findValidActivation(token))) throw new AccountError(INVALID_ACTIVATION);
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    // Consommation atomique : un lien ne sert qu'une fois, même en cas de double envoi.
    const [consumed] = await tx
      .update(accountTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(accountTokens.tokenHash, hashToken(token)),
          eq(accountTokens.purpose, "activation"),
          isNull(accountTokens.usedAt),
          gt(accountTokens.expiresAt, new Date()),
        ),
      )
      .returning({ userId: accountTokens.userId });
    if (!consumed) throw new AccountError(INVALID_ACTIVATION);

    const [user] = await tx
      .update(users)
      .set({ passwordHash, status: "active" })
      .where(and(eq(users.id, consumed.userId), eq(users.status, "invited")))
      .returning({ id: users.id });
    if (!user) throw new AccountError("Ce compte ne peut pas être activé.");

    await audit({ actorId: user.id, action: "account.activated", entityType: "user", entityId: user.id }, tx);
    return user.id;
  });
}

/* ───────────── Mot de passe oublié (lien créé par l'organisation) ───────────── */

/**
 * Crée un lien pour choisir un nouveau mot de passe, à transmettre à la personne.
 * Compte actif uniquement (un compte suspendu ou révoqué doit d'abord être réactivé).
 */
export async function createPasswordResetLink(actor: SessionUser, userId: string) {
  assertCanManage(actor);
  if (userId === actor.id) throw new AccountError("Vous ne pouvez pas réinitialiser votre propre mot de passe : demandez-le à un autre membre de la direction.");
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ status: users.status, role: users.role, hasPassword: sql<boolean>`${users.passwordHash} is not null` })
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    if (!user) throw new AccountError("Compte introuvable.");
    // Qui détient le lien choisit le mot de passe : même règle que pour toute action sur un Super Admin.
    if (user.role === "super_admin" && !can(actor.role, "roles.grantSuperAdmin")) {
      throw new AccountError("Seul un Super Admin peut réinitialiser le mot de passe d'un Super Admin.");
    }
    if (user.status === "invited" || !user.hasPassword) {
      throw new AccountError("Ce compte n'a pas encore été activé : envoyez plutôt un nouveau lien d'activation.");
    }
    if (user.status !== "active") throw new AccountError("Réactivez d'abord ce compte, puis réinitialisez son mot de passe.");
    const link = await issueToken(tx, userId, actor.id, "password_reset");
    await audit({ actorId: actor.id, action: "account.password_reset_link", entityType: "user", entityId: userId }, tx);
    return link;
  });
}

/**
 * « Mot de passe oublié » demandé par la personne elle-même : un lien n'est créé que pour un compte actif
 * déjà activé. Renvoie de quoi lui écrire, ou null (sans dire pourquoi, pour ne rien révéler des comptes).
 */
export async function requestPasswordReset(rawEmail: string) {
  const email = rawEmail.trim().toLowerCase();
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id, name: users.name, email: users.email, status: users.status, hasPassword: sql<boolean>`${users.passwordHash} is not null` })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1)
      .for("update");
    if (!user || user.status !== "active" || !user.hasPassword) return null;
    const link = await issueToken(tx, user.id, null, "password_reset");
    await audit({ actorId: user.id, action: "account.password_reset_requested", entityType: "user", entityId: user.id }, tx);
    return { name: user.name, email: user.email, link };
  });
}

/** Nom et adresse d'un compte, pour lui envoyer un lien. */
export async function accountContact(userId: string) {
  const [row] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId));
  return row ?? null;
}

/** Lien de réinitialisation encore valable, sans le consommer. */
export async function findValidReset(token: string) {
  const [row] = await db
    .select({ userId: users.id, name: users.name, email: users.email })
    .from(accountTokens)
    .innerJoin(users, eq(users.id, accountTokens.userId))
    .where(
      and(
        eq(accountTokens.tokenHash, hashToken(token)),
        eq(accountTokens.purpose, "password_reset"),
        isNull(accountTokens.usedAt),
        gt(accountTokens.expiresAt, new Date()),
        eq(users.status, "active"),
      ),
    )
    .limit(1);
  return row ?? null;
}

const INVALID_RESET = "Ce lien ne fonctionne plus : il a déjà servi ou il a expiré.";

/** Enregistre le nouveau mot de passe et ferme toutes les sessions ouvertes du compte. */
export async function resetPassword(token: string, password: string) {
  // Lien vérifié avant le calcul (coûteux) du mot de passe.
  if (!(await findValidReset(token))) throw new AccountError(INVALID_RESET);
  const passwordHash = await hashPassword(password);
  const userId = await db.transaction(async (tx) => {
    const [consumed] = await tx
      .update(accountTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(accountTokens.tokenHash, hashToken(token)),
          eq(accountTokens.purpose, "password_reset"),
          isNull(accountTokens.usedAt),
          gt(accountTokens.expiresAt, new Date()),
        ),
      )
      .returning({ userId: accountTokens.userId });
    if (!consumed) throw new AccountError(INVALID_RESET);
    const [user] = await tx
      .update(users)
      .set({ passwordHash })
      .where(and(eq(users.id, consumed.userId), eq(users.status, "active")))
      .returning({ id: users.id });
    if (!user) throw new AccountError(INVALID_RESET);
    await audit({ actorId: user.id, action: "account.password_reset", entityType: "user", entityId: user.id }, tx);
    return user.id;
  });
  // Les anciennes sessions (un autre appareil, une personne qui connaissait l'ancien mot de passe) sont fermées.
  await revokeAllSessions(userId);
  return userId;
}

/** Garde : il doit toujours rester au moins un Super Admin actif en dehors de `userId`. */
async function assertAnotherActiveSuperAdmin(tx: Tx, userId: string) {
  // Verrou des lignes Super Admin pour éviter deux rétrogradations simultanées.
  const others = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "super_admin"), eq(users.status, "active"), ne(users.id, userId)))
    .for("update");
  if (others.length === 0) {
    throw new AccountError("Opération refusée : ce compte est le dernier Super Admin actif.");
  }
}

export async function setAccountStatus(
  actor: SessionUser,
  userId: string,
  status: Extract<AccountStatus, "active" | "suspended" | "revoked">,
) {
  assertCanManage(actor);
  if (userId === actor.id && status !== "active") {
    throw new AccountError("Vous ne pouvez pas suspendre ou révoquer votre propre compte.");
  }
  await db.transaction(async (tx) => {
    const [target] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!target) throw new AccountError("Compte introuvable.");
    // Un compte révoqué ne peut qu'être réactivé.
    if (target.status === "revoked" && status !== "active") throw new AccountError("Ce compte est déjà révoqué.");
    if (target.role === "super_admin" && !can(actor.role, "roles.grantSuperAdmin")) {
      throw new AccountError("Seul un Super Admin peut modifier le compte d'un Super Admin.");
    }
    if (status === "active" && target.status === "invited") {
      throw new AccountError("Ce compte doit d'abord être activé par son titulaire.");
    }
    if (target.role === "super_admin" && status !== "active") {
      await assertAnotherActiveSuperAdmin(tx, userId);
    }
    // Réactivation d'un compte jamais activé (sans mot de passe) : il redevient « invité », un nouveau lien est à envoyer.
    const next = status === "active" && !target.passwordHash ? "invited" : status;
    await tx.update(users).set({ status: next }).where(eq(users.id, userId));
    // Un compte suspendu, révoqué ou remis en invitation perd ses anciens liens : seul un nouveau lien pourra servir.
    if (next !== "active") {
      await tx
        .update(accountTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(accountTokens.userId, userId), isNull(accountTokens.usedAt)));
    }
    await audit(
      { actorId: actor.id, action: `account.${status}`, entityType: "user", entityId: userId, metadata: { from: target.status, to: next } },
      tx,
    );
  });
  if (status !== "active") await revokeAllSessions(userId);
}

export async function changeRole(actor: SessionUser, userId: string, role: UserRole) {
  assertCanManage(actor);
  if (role === "super_admin" && !can(actor.role, "roles.grantSuperAdmin")) {
    throw new AccountError("Seul un Super Admin peut nommer un Super Admin.");
  }
  await db.transaction(async (tx) => {
    const [target] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!target) throw new AccountError("Compte introuvable.");
    if (target.role === role) return;
    if (target.role === "super_admin" && !can(actor.role, "roles.grantSuperAdmin")) {
      throw new AccountError("Seul un Super Admin peut modifier le rôle d'un Super Admin.");
    }
    if (target.role === "super_admin") await assertAnotherActiveSuperAdmin(tx, userId);
    await tx.update(users).set({ role }).where(eq(users.id, userId));
    await audit(
      { actorId: actor.id, action: "account.role_changed", entityType: "user", entityId: userId, metadata: { from: target.role, to: role } },
      tx,
    );
  });
  // Les droits changent : on force une reconnexion.
  await revokeAllSessions(userId);
}

/** Adresse attribuée à un compte supprimé dont l'historique doit rester (journal, messages). */
export const DELETED_EMAIL_DOMAIN = "compte-supprime.invalid";
export const DELETED_ACCOUNT_NAME = "Compte supprimé";

/** Compte encore référencé : clé étrangère (23503) ou règle « restrict » (23001, ex. journal d'activité). */
const isForeignKeyViolation = (e: unknown): boolean => {
  const err = e as { code?: string; cause?: unknown } | null;
  return err?.code === "23503" || err?.code === "23001" || (err?.cause ? isForeignKeyViolation(err.cause) : false);
};

/**
 * Supprime un compte. Refusé si la personne a déjà soumis des évaluations (elles font partie des résultats :
 * il faut alors révoquer le compte). Sans aucun historique, le compte est effacé ; sinon ses données personnelles
 * sont effacées et le compte est fermé définitivement, pour que le journal et les messages restent cohérents.
 */
export async function deleteAccount(actor: SessionUser, userId: string) {
  assertCanManage(actor);
  if (userId === actor.id) throw new AccountError("Vous ne pouvez pas supprimer votre propre compte.");

  const result = await db.transaction(async (tx) => {
    const [target] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!target || target.email.endsWith(`@${DELETED_EMAIL_DOMAIN}`)) throw new AccountError("Compte introuvable.");
    if (target.role === "super_admin") {
      if (!can(actor.role, "roles.grantSuperAdmin")) throw new AccountError("Seul un Super Admin peut supprimer le compte d'un Super Admin.");
      await assertAnotherActiveSuperAdmin(tx, userId);
    }
    const [votes] = await tx
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(evaluations)
      .where(and(eq(evaluations.jurorId, userId), inArray(evaluations.status, ["submitted", "resubmitted", "reopened"])));
    if (votes.n > 0) {
      throw new AccountError(
        `${target.name} a déjà soumis ${votes.n} évaluation${votes.n > 1 ? "s" : ""} : elles comptent dans les résultats. Révoquez plutôt le compte.`,
      );
    }

    // Tout ce qui ne concerne que cette personne disparaît (brouillons, affectations, appareils, notifications…).
    await tx.delete(evaluations).where(eq(evaluations.jurorId, userId));
    for (const table of [juryAssignments, juryRecusals, notifications, pushSubscriptions, presence, chatReads, dossierViews, userAvatars]) {
      await tx.delete(table).where(eq(table.userId, userId));
    }
    await tx.delete(accountTokens).where(eq(accountTokens.userId, userId));

    // Effacement complet si rien d'autre ne la référence ; sinon, anonymisation.
    let mode: "deleted" | "anonymized" = "deleted";
    try {
      await tx.transaction(async (sp) => {
        await sp.delete(users).where(eq(users.id, userId));
      });
    } catch (e) {
      if (!isForeignKeyViolation(e)) throw e;
      mode = "anonymized";
      await tx
        .update(users)
        .set({
          name: DELETED_ACCOUNT_NAME,
          email: `${userId}@${DELETED_EMAIL_DOMAIN}`,
          passwordHash: null,
          avatarUrl: null,
          status: "revoked",
        })
        .where(eq(users.id, userId));
    }
    await audit({ actorId: actor.id, action: "account.deleted", entityType: "user", entityId: userId, metadata: { mode, role: target.role } }, tx);
    return { mode, name: target.name };
  });
  await revokeAllSessions(userId);
  return result;
}

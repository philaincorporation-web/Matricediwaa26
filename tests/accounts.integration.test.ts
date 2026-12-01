/**
 * Statut des comptes (suspension, révocation, réactivation). Le module dépend de Next (session, en-têtes) :
 * ces dépendances sont remplacées par une base PGlite et des doublures.
 */
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/lib/db/schema";

const { revoked, hashed } = vi.hoisted(() => ({ revoked: [] as string[], hashed: { count: 0 } }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/db", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const s = await import("@/lib/db/schema");
  return { db: drizzle(new PGlite(), { schema: s }) };
});
vi.mock("@/lib/request-meta", () => ({ getRequestMeta: async () => ({ ip: null }) }));
vi.mock("@/lib/auth/password", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/password")>();
  return { ...actual, hashPassword: async (p: string) => (hashed.count++, actual.hashPassword(p)) };
});
vi.mock("@/lib/auth/session", () => ({ revokeAllSessions: async (id: string) => void revoked.push(id) }));

const {
  AccountError,
  activateAccount,
  createAccount,
  createPasswordResetLink,
  DELETED_EMAIL_DOMAIN,
  deleteAccount,
  findValidActivation,
  findValidReset,
  regenerateActivationLink,
  requestPasswordReset,
  resetPassword,
  setAccountStatus,
} = await import("@/lib/accounts");
const { importReferential } = await import("@/lib/referential");
const { assignAllCategories, AssignmentError } = await import("@/lib/tracking-service");
const db = (await import("@/lib/db")).db as unknown as import("drizzle-orm/pglite").PgliteDatabase<typeof schema>;
const { auditLogs, users } = schema;

type Actor = Parameters<typeof setAccountStatus>[0];
let sa: Actor;
let president: Actor;

async function makeUser(role: schema.UserRole, email: string, status: schema.AccountStatus, withPassword = true) {
  const [u] = await db
    .insert(users)
    .values({ email, name: email.split("@")[0], role, status, passwordHash: withPassword ? "hash-de-test" : null })
    .returning();
  return u;
}
const asActor = (u: typeof users.$inferSelect) => ({ id: u.id, role: u.role, name: u.name, email: u.email, avatarUrl: null }) as unknown as Actor;
const statusOf = async (id: string) => (await db.select({ s: users.status }).from(users).where(eq(users.id, id)))[0].s;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  sa = asActor(await makeUser("super_admin", "sa@example.org", "active"));
  president = asActor(await makeUser("jury_president", "pres@example.org", "active"));
}, 60_000);

describe("réactivation d'un compte révoqué", () => {
  it("rend l'accès à un compte qui avait déjà été activé", async () => {
    const juror = await makeUser("juror", "jure@example.org", "active");
    await setAccountStatus(sa, juror.id, "revoked");
    expect(await statusOf(juror.id)).toBe("revoked");
    expect(revoked).toContain(juror.id);

    await setAccountStatus(president, juror.id, "active");
    expect(await statusOf(juror.id)).toBe("active");
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, juror.id));
    expect(logs.at(-1)).toMatchObject({ action: "account.active", actorId: president.id, metadata: { from: "revoked", to: "active" } });
  });

  it("remet en « invité » un compte révoqué avant d'avoir été activé", async () => {
    const invited = await makeUser("juror", "invite@example.org", "revoked", false);
    await setAccountStatus(sa, invited.id, "active");
    expect(await statusOf(invited.id)).toBe("invited");
  });

  it("un compte révoqué ne peut qu'être réactivé", async () => {
    const r = await makeUser("juror", "rev@example.org", "revoked");
    await expect(setAccountStatus(sa, r.id, "suspended")).rejects.toThrow(/déjà révoqué/);
    await expect(setAccountStatus(sa, r.id, "revoked")).rejects.toBeInstanceOf(AccountError);
  });

  it("seul un Super Admin réactive un Super Admin", async () => {
    const other = await makeUser("super_admin", "sa2@example.org", "revoked");
    await expect(setAccountStatus(president, other.id, "active")).rejects.toThrow(/Super Admin/);
    await setAccountStatus(sa, other.id, "active");
    expect(await statusOf(other.id)).toBe("active");
  });
});

describe("suppression d'un compte", () => {
  it("efface entièrement un compte sans historique, avec ses brouillons et ses affectations", async () => {
    await importReferential(db);
    const [c] = await db.select().from(schema.categories).limit(1);
    const [nom] = await db.select().from(schema.nominations).where(eq(schema.nominations.categoryId, c.id)).limit(1);
    const [campaign] = await db.select().from(schema.campaigns);
    const ghost = await makeUser("juror", "erreur@example.org", "invited", false);
    await db.insert(schema.juryAssignments).values({ userId: ghost.id, categoryId: c.id });
    await db.insert(schema.evaluations).values({ campaignId: campaign.id, nominationId: nom.id, jurorId: ghost.id, status: "draft" });

    expect(await deleteAccount(sa, ghost.id)).toMatchObject({ mode: "deleted", name: "erreur" });
    expect(await db.select().from(users).where(eq(users.id, ghost.id))).toEqual([]);
    expect(await db.select().from(schema.evaluations).where(eq(schema.evaluations.jurorId, ghost.id))).toEqual([]);
    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.action, "account.deleted"));
    expect(log).toMatchObject({ actorId: sa.id, entityId: ghost.id, metadata: { mode: "deleted", role: "juror" } });
  });

  it("efface les données personnelles d'un compte qui a un historique, et libère son adresse", async () => {
    const actorUser = await makeUser("admin", "ancien@example.org", "active");
    await db.insert(auditLogs).values({ actorId: actorUser.id, action: "auth.login", entityType: "user", entityId: actorUser.id });

    expect((await deleteAccount(president, actorUser.id)).mode).toBe("anonymized");
    const [after] = await db.select().from(users).where(eq(users.id, actorUser.id));
    expect(after).toMatchObject({ name: "Compte supprimé", status: "revoked", passwordHash: null, email: actorUser.id + "@" + DELETED_EMAIL_DOMAIN });
    // L'adresse peut resservir pour un nouveau compte.
    await expect(makeUser("juror", "ancien@example.org", "invited", false)).resolves.toBeTruthy();
    await expect(deleteAccount(sa, actorUser.id)).rejects.toThrow(/introuvable/);
  });

  it("refuse si la personne a déjà voté, ou s'il s'agit de son propre compte", async () => {
    const [nom] = await db.select().from(schema.nominations).limit(1);
    const [campaign] = await db.select().from(schema.campaigns);
    const voter = await makeUser("juror", "votant@example.org", "active");
    await db.insert(schema.evaluations).values({ campaignId: campaign.id, nominationId: nom.id, jurorId: voter.id, status: "submitted", totalScore: 70, submittedAt: new Date() });
    await expect(deleteAccount(sa, voter.id)).rejects.toThrow(/Révoquez plutôt/);
    await expect(deleteAccount(sa, sa.id)).rejects.toThrow(/propre compte/);
  });

  it("protège les Super Admins : réservé aux Super Admins, jamais le dernier", async () => {
    const other = await makeUser("super_admin", "sa3@example.org", "active");
    await expect(deleteAccount(president, other.id)).rejects.toThrow(/Super Admin/);
    await db.update(users).set({ status: "suspended" }).where(eq(users.role, "super_admin"));
    await db.update(users).set({ status: "active" }).where(eq(users.id, other.id));
    // « other » est le seul Super Admin actif restant : le supprimer est refusé.
    await expect(deleteAccount(sa, other.id)).rejects.toThrow(/dernier Super Admin/);
  });
});

describe("réaffectation à toutes les catégories", () => {
  it("confie les catégories manquantes, prévient la personne, et ne refait rien la seconde fois", async () => {
    const total = (await db.select().from(schema.categories)).length;
    expect(total).toBeGreaterThan(0);
    const member = await makeUser("juror", "retour@example.org", "revoked");
    const [first] = await db.select().from(schema.categories).limit(1);
    await db.insert(schema.juryAssignments).values({ userId: member.id, categoryId: first.id });

    await setAccountStatus(sa, member.id, "active");
    expect(await assignAllCategories(db, president, member.id, { ip: null })).toEqual({ added: total - 1, total });
    expect(await db.select().from(schema.juryAssignments).where(eq(schema.juryAssignments.userId, member.id))).toHaveLength(total);
    const notes = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, member.id));
    expect(notes.map((n) => n.title)).toEqual([(total - 1) + " nouvelles catégories vous ont été confiées."]);

    expect(await assignAllCategories(db, sa, member.id, { ip: null })).toEqual({ added: 0, total });
    expect(await db.select().from(schema.notifications).where(eq(schema.notifications.userId, member.id))).toHaveLength(1);
  });

  it("refuse un membre qui ne vote pas, et un juré ne peut pas le faire", async () => {
    const admin = await makeUser("admin", "admin-cat@example.org", "active");
    await expect(assignAllCategories(db, sa, admin.id, { ip: null })).rejects.toThrow(/votent/);
    const juror = await makeUser("juror", "jure-cat@example.org", "active");
    await expect(assignAllCategories(db, asActor(juror), juror.id, { ip: null })).rejects.toBeInstanceOf(AssignmentError);
  });
});

describe("liens d'activation", () => {
  const tokenOf = (link: string) => link.split("/activation/")[1];

  it("une présidente ne peut pas envoyer de lien à un Super Admin pas encore activé", async () => {
    const { userId, activationLink } = await createAccount(sa, { name: "Autre Admin", email: "sa-invite@example.org", role: "super_admin" });
    await expect(regenerateActivationLink(president, userId)).rejects.toThrow(/Super Admin/);
    // Le lien d'origine reste le seul valable ; un Super Admin peut en envoyer un nouveau.
    expect(await findValidActivation(tokenOf(activationLink))).not.toBeNull();
    expect(await regenerateActivationLink(sa, userId)).toMatch(/\/activation\//);
    expect(await findValidActivation(tokenOf(activationLink))).toBeNull();
  });

  it("révoquer ou suspendre un compte invité annule son lien, même après réactivation", async () => {
    const { userId, activationLink } = await createAccount(sa, { name: "Jure Invite", email: "jure-lien@example.org", role: "juror" });
    const token = tokenOf(activationLink);
    await setAccountStatus(president, userId, "revoked");
    await setAccountStatus(president, userId, "active");
    expect(await statusOf(userId)).toBe("invited");
    expect(await findValidActivation(token)).toBeNull();
    await expect(activateAccount(token, "mot-de-passe-solide")).rejects.toBeInstanceOf(AccountError);

    // Un nouveau lien fonctionne ; une suspension l'annule aussi.
    const fresh = tokenOf(await regenerateActivationLink(president, userId));
    await setAccountStatus(president, userId, "suspended");
    await setAccountStatus(president, userId, "active");
    expect(await statusOf(userId)).toBe("invited");
    expect(await findValidActivation(fresh)).toBeNull();

    const last = tokenOf(await regenerateActivationLink(president, userId));
    expect(await activateAccount(last, "mot-de-passe-solide")).toBe(userId);
    expect(await statusOf(userId)).toBe("active");
  });

  it("un lien inventé est refusé sans calculer le mot de passe", async () => {
    const before = hashed.count;
    await expect(activateAccount("x".repeat(43), "mot-de-passe-solide")).rejects.toThrow(/invalide ou expiré/);
    expect(hashed.count).toBe(before);
  });
});

describe("réinitialisation du mot de passe", () => {
  const tokenOf = (link: string) => link.split("/nouveau-mot-de-passe/")[1];

  it("crée un lien, enregistre le nouveau mot de passe et ferme les anciennes sessions", async () => {
    const juror = await makeUser("juror", "oubli@example.org", "active");
    const link = await createPasswordResetLink(president, juror.id);
    const token = tokenOf(link);
    expect(await findValidReset(token)).toMatchObject({ userId: juror.id });

    const before = (await db.select().from(users).where(eq(users.id, juror.id)))[0].passwordHash;
    expect(await resetPassword(token, "nouveau-mot-de-passe-1")).toBe(juror.id);
    const after = (await db.select().from(users).where(eq(users.id, juror.id)))[0].passwordHash;
    expect(after).not.toBe(before);
    expect(revoked).toContain(juror.id);
    // Usage unique.
    await expect(resetPassword(token, "encore-un-autre-mdp")).rejects.toThrow(/ne fonctionne plus/);
    // Un lien d'activation ne sert pas à réinitialiser, et inversement.
    await expect(activateAccount(token, "nouveau-mot-de-passe-1")).rejects.toBeInstanceOf(AccountError);
  });

  it("refuse : son propre compte, un Super Admin pour une présidente, un compte non activé ou suspendu", async () => {
    await expect(createPasswordResetLink(sa, sa.id)).rejects.toThrow(/propre mot de passe/);
    const otherSa = await makeUser("super_admin", "sa-oubli@example.org", "active");
    await expect(createPasswordResetLink(president, otherSa.id)).rejects.toThrow(/Super Admin/);
    expect(await createPasswordResetLink(sa, otherSa.id)).toMatch(/nouveau-mot-de-passe/);

    const invited = await makeUser("juror", "pas-active@example.org", "invited", false);
    await expect(createPasswordResetLink(sa, invited.id)).rejects.toThrow(/lien d'activation/);
    const suspended = await makeUser("juror", "suspendu@example.org", "suspended");
    await expect(createPasswordResetLink(sa, suspended.id)).rejects.toThrow(/Réactivez/);
  });

  it("suspendre le compte annule le lien de réinitialisation", async () => {
    const juror = await makeUser("juror", "oubli2@example.org", "active");
    const token = tokenOf(await createPasswordResetLink(sa, juror.id));
    await setAccountStatus(sa, juror.id, "suspended");
    await setAccountStatus(sa, juror.id, "active");
    expect(await findValidReset(token)).toBeNull();
    await expect(resetPassword(token, "nouveau-mot-de-passe-2")).rejects.toBeInstanceOf(AccountError);
  });
});

describe("mot de passe oublié (demande par la personne)", () => {
  it("crée un lien pour un compte actif, rien pour une adresse inconnue ou un compte non activé", async () => {
    const juror = await makeUser("juror", "Oubli-Mail@example.org", "active");
    const r = await requestPasswordReset("  oubli-mail@EXAMPLE.org ");
    expect(r).toMatchObject({ email: "Oubli-Mail@example.org" });
    expect(await findValidReset(r!.link.split("/nouveau-mot-de-passe/")[1])).toMatchObject({ userId: juror.id });

    expect(await requestPasswordReset("personne@example.org")).toBeNull();
    await makeUser("juror", "jamais-active@example.org", "invited", false);
    expect(await requestPasswordReset("jamais-active@example.org")).toBeNull();
    await makeUser("juror", "revoque-oubli@example.org", "revoked");
    expect(await requestPasswordReset("revoque-oubli@example.org")).toBeNull();
  });
});

/**
 * Gestion des nominées par les Super Admins et les présidentes du jury — sans dépendance à Next.js (testé sur PGlite).
 *
 * - Modifier les informations d'une nominée (nom affiché, profession, structure, présentation).
 *   La fiche est commune à toutes ses catégories. La clé d'origine (nom de la liste officielle) ne change pas :
 *   les imports (référentiel, dossiers) continuent de la reconnaître.
 * - Ajouter une nomination dans une catégorie (nouvelle nominée, ou fiche existante si le nom est déjà connu).
 * - Retirer une nomination : elle disparaît pour le jury et sort des décomptes et des résultats.
 *   Rien n'est effacé (évaluations conservées) et elle peut être rétablie.
 * Chaque opération est inscrite au journal d'activité.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { can, VOTING_ROLES } from "./auth/permissions";
import { normalizeName } from "./data-integrity";
import { auditLogs, campaigns, categories, juryAssignments, nominationDossiers, nominations, nominees, notifications, users } from "./db/schema";
import { FICHE_FIELDS, FICHE_STATUSES, type FicheFieldKey } from "./fiche-fields";
import { officialCode } from "./nomination-code";
import { FROZEN_IDENTITY_MESSAGE, FROZEN_STATUSES, resultsFrozen } from "./results-freeze";
import type { AnyDb } from "./db/types";
import type { Actor, RequestMeta } from "./evaluation-service";

export class NomineeAdminError extends Error {}

export const NOMINEE_LIMITS = { displayName: 160, headline: 200, organization: 200, bio: 4000 } as const;
export const WITHDRAW_REASON_MIN = 5;


function assertCanManage(actor: Actor) {
  if (!can(actor.role, "nominations.manage")) throw new NomineeAdminError("Seuls les Super Admins et les présidentes du jury peuvent gérer les nominées.");
}

const clean = (value: unknown, max: number, label: string) => {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new NomineeAdminError(`${label} invalide.`);
  const v = value.replace(/\r\n?/g, "\n").trim();
  if (v.length > max) throw new NomineeAdminError(`${label} : ${max} caractères au maximum.`);
  return v.length ? v : null;
};

export type NomineeUpdate = { displayName: unknown; headline: unknown; organization: unknown; bio: unknown };

export async function updateNominee(db: AnyDb, actor: Actor, nomineeId: string, input: NomineeUpdate, meta: RequestMeta) {
  assertCanManage(actor);
  const displayName = clean(input.displayName, NOMINEE_LIMITS.displayName, "Nom");
  if (!displayName || displayName.length < 2) throw new NomineeAdminError("Le nom est obligatoire.");
  const values = {
    displayName: displayName.replace(/\s+/g, " "),
    headline: clean(input.headline, NOMINEE_LIMITS.headline, "Profession"),
    organization: clean(input.organization, NOMINEE_LIMITS.organization, "Structure"),
    bio: clean(input.bio, NOMINEE_LIMITS.bio, "Présentation"),
  };

  return db.transaction(async (tx) => {
    const [before] = await tx.select().from(nominees).where(eq(nominees.id, nomineeId));
    if (!before) throw new NomineeAdminError("Nominée introuvable.");
    const changed = (Object.keys(values) as (keyof typeof values)[]).filter((k) => (before[k] ?? null) !== values[k]);
    if (changed.length === 0) return { changed: [] as string[] };
    if (changed.includes("displayName") && (await resultsFrozen(tx))) throw new NomineeAdminError(FROZEN_IDENTITY_MESSAGE);

    await tx.update(nominees).set({ ...values, updatedAt: new Date() }).where(eq(nominees.id, nomineeId));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "nominee.updated",
      entityType: "nominee",
      entityId: nomineeId,
      // Le nom avant/après est utile au suivi ; les textes longs ne sont pas recopiés.
      metadata: { changed, ...(changed.includes("displayName") && { from: before.displayName, to: values.displayName }) },
      ip: meta.ip,
    });
    return { changed: changed as string[] };
  });
}

async function nominationForChange(db: AnyDb, nominationId: string) {
  const [row] = await db
    .select({
      id: nominations.id,
      withdrawnAt: nominations.withdrawnAt,
      categoryNumber: categories.number,
      campaignStatus: campaigns.status,
      name: nominees.displayName,
    })
    .from(nominations)
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .innerJoin(campaigns, eq(campaigns.id, categories.campaignId))
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .where(eq(nominations.id, nominationId));
  if (!row) throw new NomineeAdminError("Nomination introuvable.");
  if (FROZEN_STATUSES.includes(row.campaignStatus)) {
    throw new NomineeAdminError("Les résultats sont validés : la liste des nominations ne peut plus changer.");
  }
  return row;
}

export async function withdrawNomination(db: AnyDb, actor: Actor, nominationId: string, rawReason: unknown, meta: RequestMeta) {
  assertCanManage(actor);
  const reason = clean(rawReason, 500, "Motif");
  if (!reason || reason.length < WITHDRAW_REASON_MIN) throw new NomineeAdminError("Indiquez le motif du retrait.");
  const row = await nominationForChange(db, nominationId);
  if (row.withdrawnAt) throw new NomineeAdminError("Cette nomination est déjà retirée.");

  await db.transaction(async (tx) => {
    await tx
      .update(nominations)
      .set({ withdrawnAt: new Date(), withdrawnReason: reason, withdrawnBy: actor.id })
      .where(and(eq(nominations.id, nominationId), sql`${nominations.withdrawnAt} is null`));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "nomination.withdrawn",
      entityType: "nomination",
      entityId: nominationId,
      metadata: { nominee: row.name, category: row.categoryNumber, reason },
      ip: meta.ip,
    });
  });
}

export async function restoreNomination(db: AnyDb, actor: Actor, nominationId: string, meta: RequestMeta) {
  assertCanManage(actor);
  const row = await nominationForChange(db, nominationId);
  if (!row.withdrawnAt) throw new NomineeAdminError("Cette nomination n'est pas retirée.");

  await db.transaction(async (tx) => {
    await tx.update(nominations).set({ withdrawnAt: null, withdrawnReason: null, withdrawnBy: null }).where(eq(nominations.id, nominationId));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "nomination.restored",
      entityType: "nomination",
      entityId: nominationId,
      metadata: { nominee: row.name, category: row.categoryNumber },
      ip: meta.ip,
    });
  });
}

export type NewNomination = NomineeUpdate & { externalCode: unknown };

/**
 * Ajoute une nomination à une catégorie. Si une fiche porte déjà ce nom (casse et accents ignorés),
 * elle est réutilisée : une même personne garde une seule fiche, quelle que soit la catégorie.
 */
export async function addNomination(db: AnyDb, actor: Actor, categoryId: string, input: NewNomination, meta: RequestMeta) {
  assertCanManage(actor);
  const displayName = clean(input.displayName, NOMINEE_LIMITS.displayName, "Nom")?.replace(/\s+/g, " ");
  if (!displayName || displayName.length < 2) throw new NomineeAdminError("Le nom est obligatoire.");
  const details = {
    headline: clean(input.headline, NOMINEE_LIMITS.headline, "Profession"),
    organization: clean(input.organization, NOMINEE_LIMITS.organization, "Structure"),
    bio: clean(input.bio, NOMINEE_LIMITS.bio, "Présentation"),
  };
  const rawCode = clean(input.externalCode, 40, "Code de nomination");
  const externalCode = rawCode ? officialCode(rawCode) : null;
  if (rawCode && !externalCode) throw new NomineeAdminError("Code de nomination invalide (exemple : FACMA01).");

  return db.transaction(async (tx) => {
    const [category] = await tx
      .select({ id: categories.id, number: categories.number, name: categories.name, campaignStatus: campaigns.status })
      .from(categories)
      .innerJoin(campaigns, eq(campaigns.id, categories.campaignId))
      .where(eq(categories.id, categoryId));
    if (!category) throw new NomineeAdminError("Catégorie introuvable.");
    if (FROZEN_STATUSES.includes(category.campaignStatus)) {
      throw new NomineeAdminError("Les résultats sont validés : la liste des nominations ne peut plus changer.");
    }

    const key = normalizeName(displayName);
    // Clé d'origine, ou nom affiché (une fiche renommée garde sa clé d'origine).
    const existing =
      (await tx.select().from(nominees).where(eq(nominees.normalizedName, key)))[0] ??
      (await tx.select().from(nominees)).find((n) => normalizeName(n.displayName) === key);
    const reused = Boolean(existing);
    let nominee: typeof nominees.$inferSelect;
    if (existing) {
      nominee = existing;
      const [already] = await tx
        .select({ withdrawnAt: nominations.withdrawnAt })
        .from(nominations)
        .where(and(eq(nominations.categoryId, categoryId), eq(nominations.nomineeId, nominee.id)));
      if (already) {
        throw new NomineeAdminError(
          already.withdrawnAt
            ? `${nominee.displayName} a été retirée de cette catégorie : rétablissez sa nomination plutôt que de l'ajouter à nouveau.`
            : `${nominee.displayName} est déjà nommée dans cette catégorie.`,
        );
      }
      // Fiche existante : on ne complète que les informations encore vides.
      const fill = Object.fromEntries(Object.entries(details).filter(([k, v]) => v && !existing[k as keyof typeof details]));
      if (Object.keys(fill).length > 0) await tx.update(nominees).set({ ...fill, updatedAt: new Date() }).where(eq(nominees.id, nominee.id));
    } else {
      [nominee] = await tx.insert(nominees).values({ displayName, normalizedName: key, ...details }).returning();
    }

    const [{ next }] = await tx
      .select({ next: sql<number>`coalesce(max(${nominations.position}), 0) + 1`.mapWith(Number) })
      .from(nominations)
      .where(eq(nominations.categoryId, categoryId));
    const [nomination] = await tx
      .insert(nominations)
      .values({ categoryId, nomineeId: nominee.id, position: next, externalCode })
      .returning({ id: nominations.id });

    // Les jurés de la catégorie ont une nomination de plus à évaluer.
    const jurors = await tx
      .select({ id: users.id })
      .from(juryAssignments)
      .innerJoin(users, and(eq(users.id, juryAssignments.userId), eq(users.status, "active"), inArray(users.role, [...VOTING_ROLES])))
      .where(eq(juryAssignments.categoryId, categoryId));
    const num = String(category.number).padStart(2, "0");
    if (jurors.length > 0) {
      await tx.insert(notifications).values(
        jurors.map((j) => ({
          userId: j.id,
          type: "nomination.added",
          title: `Nouvelle nomination à évaluer : ${nominee.displayName}`,
          body: `Catégorie ${num} · ${category.name}`,
          href: `/categories/${category.number}/${nomination.id}`,
        })),
      );
    }
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "nomination.created",
      entityType: "nomination",
      entityId: nomination.id,
      metadata: { nominee: nominee.displayName, category: category.number, reusedNominee: reused },
      ip: meta.ip,
    });
    return { nominationId: nomination.id, categoryNumber: category.number, reusedNominee: reused };
  });
}

/* ───────────── Fiche technique (saisie dans l'application) ───────────── */


export type FicheInput = {
  displayName: unknown;
  code: unknown;
  country: unknown;
  structure: unknown;
  domain: unknown;
  presentation: unknown;
  status: unknown;
  fields: Partial<Record<FicheFieldKey, unknown>>;
};

/**
 * Complète la fiche technique d'une nomination (et le nom affiché de la nominée).
 * La fiche est marquée « modifiée dans l'application » : l'import du Drive ne réécrira plus son contenu.
 */
export async function updateFiche(db: AnyDb, actor: Actor, nominationId: string, input: FicheInput, meta: RequestMeta) {
  assertCanManage(actor);
  const displayName = clean(input.displayName, NOMINEE_LIMITS.displayName, "Nom")?.replace(/\s+/g, " ");
  if (!displayName || displayName.length < 2) throw new NomineeAdminError("Le nom est obligatoire.");
  const rawCode = clean(input.code, 40, "Code de nomination");
  const code = rawCode ? officialCode(rawCode) : null;
  if (rawCode && !code) throw new NomineeAdminError("Code de nomination invalide (exemple : FACMA01).");
  const status = typeof input.status === "string" && (FICHE_STATUSES as readonly string[]).includes(input.status) ? input.status : "En cours";
  const header = {
    country: clean(input.country, 120, "Pays"),
    structure: clean(input.structure, 200, "Structure"),
    domain: clean(input.domain, 300, "Domaine d'activité"),
    presentation: clean(input.presentation, NOMINEE_LIMITS.bio, "Présentation"),
  };
  const edited = FICHE_FIELDS.flatMap((f) => {
    const value = clean(input.fields[f.key], f.max, f.title);
    return value ? [{ section: f.section, label: f.label, value }] : [];
  });

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ nomineeId: nominations.nomineeId, code: nominations.externalCode, name: nominees.displayName })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .where(eq(nominations.id, nominationId));
    if (!row) throw new NomineeAdminError("Nomination introuvable.");
    if ((displayName !== row.name || (code && code !== row.code)) && (await resultsFrozen(tx))) {
      throw new NomineeAdminError(FROZEN_IDENTITY_MESSAGE);
    }
    const [existing] = await tx.select().from(nominationDossiers).where(eq(nominationDossiers.nominationId, nominationId));

    // Les rubriques hors formulaire (ex. « Autre nomination DIWAA 2026 ») sont conservées.
    const editable = new Set<string>(FICHE_FIELDS.map((f) => f.label));
    const kept = ((existing?.fields ?? []) as { section: string; label: string; value: string }[]).filter((f) => !editable.has(f.label));
    const values = { ...header, ficheStatus: status, fields: [...edited, ...kept], editedAt: new Date(), editedBy: actor.id };

    if (existing) await tx.update(nominationDossiers).set(values).where(eq(nominationDossiers.nominationId, nominationId));
    else await tx.insert(nominationDossiers).values({ nominationId, ...values, sources: [], syncedAt: new Date() });

    if (displayName !== row.name) await tx.update(nominees).set({ displayName, updatedAt: new Date() }).where(eq(nominees.id, row.nomineeId));
    if (code && code !== row.code) await tx.update(nominations).set({ externalCode: code }).where(eq(nominations.id, nominationId));

    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "fiche.updated",
      entityType: "nomination",
      entityId: nominationId,
      metadata: {
        nominee: displayName,
        status,
        fields: edited.length,
        ...(displayName !== row.name && { from: row.name, to: displayName }),
        ...(code && code !== row.code && { code }),
      },
      ip: meta.ip,
    });
  });
}

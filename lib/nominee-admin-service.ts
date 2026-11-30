/**
 * Gestion des nominées par les Super Admins et les présidentes du jury — sans dépendance à Next.js (testé sur PGlite).
 *
 * - Modifier les informations d'une nominée (nom affiché, profession, structure, présentation).
 *   La fiche est commune à toutes ses catégories. La clé d'origine (nom de la liste officielle) ne change pas :
 *   les imports (référentiel, dossiers) continuent de la reconnaître.
 * - Retirer une nomination : elle disparaît pour le jury et sort des décomptes et des résultats.
 *   Rien n'est effacé (évaluations conservées) et elle peut être rétablie.
 * Chaque opération est inscrite au journal d'activité.
 */
import { and, eq, sql } from "drizzle-orm";
import { can } from "./auth/permissions";
import { auditLogs, campaigns, categories, nominations, nominees } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor, RequestMeta } from "./evaluation-service";

export class NomineeAdminError extends Error {}

export const NOMINEE_LIMITS = { displayName: 160, headline: 200, organization: 200, bio: 4000 } as const;
export const WITHDRAW_REASON_MIN = 5;

/** Après validation des résultats, on ne retire ni ne rétablit plus rien : les résultats sont figés. */
const FROZEN_STATUSES = ["results_validated", "results_published"];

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

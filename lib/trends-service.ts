/**
 * Tendances des résultats pendant le vote (classement provisoire), avant la publication officielle.
 *
 * Règles (décision de l'organisation) :
 * - la direction (Super Admins, présidentes) voit toutes les catégories ;
 * - un membre du jury voit une catégorie seulement après y avoir soumis toutes ses évaluations :
 *   il ne peut plus être influencé ;
 * - pour un juré, la moyenne d'une nomination est calculée par paquets complets de TREND_MIN_EVALUATIONS évaluations,
 *   dans l'ordre de soumission : elle ne bouge qu'à chaque nouveau paquet. Comparer deux relevés successifs
 *   ne révèle donc jamais une note isolée, au mieux la moyenne de plusieurs.
 * - un Super Admin peut couper, membre par membre, l'accès aux tendances et à leur export Excel.
 * Même calcul que le dépouillement (moyenne des notes finales sur 100). Sans dépendance à Next.js.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { can, isVotingRole, VOTING_ROLES } from "./auth/permissions";
import { auditLogs, campaigns, categories, evaluations, juryAssignments, juryRecusals, nominations, users } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor } from "./evaluation-service";
import { activeNomination } from "./nomination-filters";
import { computeResults } from "./results-service";
import { notAwaitingJustification } from "./voting-rules";

export const TREND_MIN_EVALUATIONS = 3;
const SUBMITTED = ["submitted", "resubmitted"] as const;

export type TrendRow = {
  nominationId: string;
  nominee: string;
  submitted: number;
  expected: number;
  /** Moyenne sur 100 ; null si masquée (trop peu d'évaluations) ou sans évaluation. */
  average: number | null;
  rank: number | null;
  tied: boolean;
};

export type TrendCategory = { number: number; name: string; submitted: number; expected: number; rows: TrendRow[] };

export type Trends = {
  campaignName: string;
  /** true : direction (tout voir) ; false : membre du jury (catégories terminées). */
  full: boolean;
  /** Téléchargement Excel autorisé pour cette personne. */
  canExport: boolean;
  categories: TrendCategory[];
  /** Catégories du juré pas encore débloquées : il lui reste des évaluations à soumettre. */
  locked: { number: number; name: string; remaining: number }[];
  generatedAt: Date;
};

export class TrendsError extends Error {}

/** Classement « compétition » (1, 1, 3) sur les moyennes visibles. */
function rank(rows: TrendRow[]) {
  const ranked = rows.filter((r) => r.average !== null).sort((a, b) => b.average! - a.average!);
  ranked.forEach((r, i) => {
    r.rank = i > 0 && ranked[i - 1].average === r.average ? ranked[i - 1].rank : i + 1;
  });
  for (const r of ranked) r.tied = ranked.some((o) => o !== r && o.average === r.average);
  return rows.sort(
    (a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) || a.nominee.localeCompare(b.nominee, "fr"),
  );
}

/**
 * Moyennes vues par un juré : seulement sur les premiers paquets complets de TREND_MIN_EVALUATIONS évaluations
 * (ordre de soumission). Une nouvelle évaluation ne change rien tant que son paquet n'est pas complet.
 */
async function batchedAverages(db: AnyDb, campaignId: string, nominationIds: string[]) {
  const out = new Map<string, number>();
  if (nominationIds.length === 0) return out;
  const rows = await db
    .select({ nominationId: evaluations.nominationId, total: evaluations.totalScore })
    .from(evaluations)
    .where(
      and(
        eq(evaluations.campaignId, campaignId),
        inArray(evaluations.nominationId, nominationIds),
        inArray(evaluations.status, [...SUBMITTED]),
        notAwaitingJustification(),
      ),
    )
    .orderBy(evaluations.submittedAt, evaluations.id);
  const byNomination = new Map<string, number[]>();
  for (const r of rows) {
    if (r.total === null) continue;
    const list = byNomination.get(r.nominationId) ?? [];
    list.push(Number(r.total));
    byNomination.set(r.nominationId, list);
  }
  for (const [id, totals] of byNomination) {
    const kept = totals.slice(0, Math.floor(totals.length / TREND_MIN_EVALUATIONS) * TREND_MIN_EVALUATIONS);
    if (kept.length === 0) continue;
    out.set(id, Math.round((kept.reduce((s, t) => s + t, 0) / kept.length) * 100) / 100);
  }
  return out;
}

/** Réglages relus en base à chaque demande (jamais depuis la session) ; un Super Admin a toujours accès. */
async function accessOf(db: AnyDb, actor: Actor) {
  if (actor.role === "super_admin") return { trends: true, export: true };
  const [row] = await db
    .select({ trends: users.trendsEnabled, export: users.trendsExportEnabled })
    .from(users)
    .where(eq(users.id, actor.id));
  return { trends: Boolean(row?.trends), export: Boolean(row?.trends && row?.export) };
}

export async function getTrends(db: AnyDb, actor: Actor, now = new Date()): Promise<Trends> {
  const full = can(actor.role, "trends.viewAll");
  if (!full && !isVotingRole(actor.role)) throw new TrendsError("Les tendances sont réservées au jury.");
  const access = await accessOf(db, actor);
  if (!access.trends) throw new TrendsError("Les tendances ne sont pas ouvertes pour votre compte.");
  const [campaign] = await db.select().from(campaigns).orderBy(desc(campaigns.year)).limit(1);
  if (!campaign) throw new TrendsError("Aucune campagne.");

  // Même calcul que le dépouillement ; toute nomination ayant au moins une évaluation est prise en compte.
  const results = await computeResults(db, { ...campaign, quorum: 1 });

  let unlocked: Set<number> | null = null;
  const locked: Trends["locked"] = [];
  if (!full) {
    // Pour chaque catégorie confiée : nominations à évaluer par ce juré (hors récusations) et déjà soumises.
    const rows = await db
      .select({
        number: categories.number,
        name: categories.name,
        expected: sql<number>`count(*) filter (where ${juryRecusals.userId} is null)`.mapWith(Number),
        done: sql<number>`count(*) filter (where ${juryRecusals.userId} is null and ${evaluations.status} in ('submitted','resubmitted'))`.mapWith(Number),
      })
      .from(juryAssignments)
      .innerJoin(categories, eq(categories.id, juryAssignments.categoryId))
      .innerJoin(nominations, and(eq(nominations.categoryId, categories.id), activeNomination()))
      .leftJoin(juryRecusals, and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, actor.id)))
      .leftJoin(
        evaluations,
        and(eq(evaluations.nominationId, nominations.id), eq(evaluations.jurorId, actor.id), inArray(evaluations.status, [...SUBMITTED])),
      )
      .where(and(eq(juryAssignments.userId, actor.id), eq(categories.campaignId, campaign.id)))
      .groupBy(categories.number, categories.name)
      .orderBy(categories.number);
    unlocked = new Set();
    for (const r of rows) {
      // Récusé de toute la catégorie : rien à soumettre, donc pas d'accès à son classement.
      if (r.expected === 0) continue;
      if (r.done >= r.expected) unlocked.add(r.number);
      else locked.push({ number: r.number, name: r.name, remaining: r.expected - r.done });
    }
  }

  const visible = results.filter((c) => unlocked === null || unlocked.has(c.number));
  const batched = full ? null : await batchedAverages(db, campaign.id, visible.flatMap((c) => c.nominations.map((n) => n.nominationId)));
  return {
    campaignName: campaign.name,
    full,
    canExport: access.export,
    locked,
    generatedAt: now,
    categories: visible.map((c) => {
      // Pour un juré, le nombre attendu est le même pour toute la catégorie : un écart trahirait une récusation.
      const maxExpected = Math.max(0, ...c.nominations.map((n) => n.expected));
      const rows: TrendRow[] = c.nominations.map((n) => ({
        nominationId: n.nominationId,
        nominee: n.nomineeName,
        submitted: n.submitted,
        expected: full ? n.expected : maxExpected,
        average: batched ? (batched.get(n.nominationId) ?? null) : n.average,
        rank: null,
        tied: false,
      }));
      return {
        number: c.number,
        name: c.name,
        submitted: c.nominations.reduce((s, n) => s + n.submitted, 0),
        expected: full ? c.nominations.reduce((s, n) => s + n.expected, 0) : maxExpected * c.nominations.length,
        rows: rank(rows),
      };
    }),
  };
}

/* ───────────── Réglage des accès (Super Admin) ───────────── */

export type TrendsAccess = { trends?: boolean; export?: boolean };

function accessValues(input: TrendsAccess) {
  const values: { trendsEnabled?: boolean; trendsExportEnabled?: boolean } = {};
  if (typeof input.trends === "boolean") values.trendsEnabled = input.trends;
  if (typeof input.export === "boolean") values.trendsExportEnabled = input.export;
  if (Object.keys(values).length === 0) throw new TrendsError("Aucun réglage à appliquer.");
  return values;
}

/** Ouvre ou ferme les tendances (et/ou l'export Excel) pour un membre du jury. */
export async function setTrendsAccess(db: AnyDb, actor: Actor, userId: string, input: TrendsAccess, meta: { ip: string | null }) {
  if (!can(actor.role, "trends.manageAccess")) throw new TrendsError("Seul un Super Admin règle l'accès aux tendances.");
  const values = accessValues(input);
  await db.transaction(async (tx) => {
    const [target] = await tx.select({ role: users.role }).from(users).where(eq(users.id, userId));
    if (!target) throw new TrendsError("Compte introuvable.");
    if (!isVotingRole(target.role)) throw new TrendsError("Ce réglage concerne les membres du jury.");
    await tx.update(users).set(values).where(eq(users.id, userId));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "trends.access_changed",
      entityType: "user",
      entityId: userId,
      metadata: input,
      ip: meta.ip,
    });
  });
}

/** Même réglage pour tous les membres du jury d'un coup. */
export async function setTrendsAccessForAll(db: AnyDb, actor: Actor, input: TrendsAccess, meta: { ip: string | null }) {
  if (!can(actor.role, "trends.manageAccess")) throw new TrendsError("Seul un Super Admin règle l'accès aux tendances.");
  const values = accessValues(input);
  return db.transaction(async (tx) => {
    const changed = await tx
      .update(users)
      .set(values)
      .where(inArray(users.role, [...VOTING_ROLES]))
      .returning({ id: users.id });
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "trends.access_changed",
      entityType: "campaign",
      metadata: { ...input, all: true, members: changed.length },
      ip: meta.ip,
    });
    return changed.length;
  });
}

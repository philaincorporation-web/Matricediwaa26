/**
 * Tendances des résultats pendant le vote (classement provisoire), avant la publication officielle.
 *
 * Règles (décision de l'organisation) :
 * - la direction (Super Admins, présidentes) voit toutes les catégories ;
 * - un membre du jury voit une catégorie seulement après y avoir soumis toutes ses évaluations :
 *   il ne peut plus être influencé ;
 * - pour un juré, la moyenne d'une nomination n'apparaît qu'à partir de TREND_MIN_EVALUATIONS évaluations reçues,
 *   pour qu'aucune note individuelle ne puisse être déduite.
 * Même calcul que le dépouillement (moyenne des notes finales sur 100). Sans dépendance à Next.js.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { can, isVotingRole } from "./auth/permissions";
import { campaigns, categories, evaluations, juryAssignments, juryRecusals, nominations } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor } from "./evaluation-service";
import { activeNomination } from "./nomination-filters";
import { computeResults } from "./results-service";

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

export async function getTrends(db: AnyDb, actor: Actor, now = new Date()): Promise<Trends> {
  const full = can(actor.role, "trends.viewAll");
  if (!full && !isVotingRole(actor.role)) throw new TrendsError("Les tendances sont réservées au jury.");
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
      if (r.done >= r.expected) unlocked.add(r.number);
      else locked.push({ number: r.number, name: r.name, remaining: r.expected - r.done });
    }
  }

  const visible = results.filter((c) => unlocked === null || unlocked.has(c.number));
  return {
    campaignName: campaign.name,
    full,
    locked,
    generatedAt: now,
    categories: visible.map((c) => {
      const rows: TrendRow[] = c.nominations.map((n) => ({
        nominationId: n.nominationId,
        nominee: n.nomineeName,
        submitted: n.submitted,
        expected: n.expected,
        average: n.average !== null && (full || n.submitted >= TREND_MIN_EVALUATIONS) ? n.average : null,
        rank: null,
        tied: false,
      }));
      return {
        number: c.number,
        name: c.name,
        submitted: c.nominations.reduce((s, n) => s + n.submitted, 0),
        expected: c.nominations.reduce((s, n) => s + n.expected, 0),
        rows: rank(rows),
      };
    }),
  };
}

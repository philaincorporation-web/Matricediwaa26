/**
 * Votes du jury, membre par membre — Super Admin uniquement, sans dépendance à Next.js (testé sur PGlite).
 *
 * Sert à vérifier la pertinence des notes pendant le vote : chaque évaluation soumise, comparée à la
 * moyenne des autres jurés sur la même nominée. Chaque consultation est inscrite au journal.
 * Les brouillons ne sont jamais montrés : seules les évaluations soumises comptent.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { can, VOTING_ROLES } from "./auth/permissions";
import {
  auditLogs,
  campaigns,
  categories,
  dossierViews,
  evaluationRevisions,
  evaluationScores,
  evaluations,
  nominations,
  nominees,
  users,
} from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor } from "./evaluation-service";
import { activeNomination } from "./nomination-filters";
import { CRITERION_CODES, type CriterionCode } from "./scoring/matrix";

export class JurorVotesError extends Error {}

const SUBMITTED = ["submitted", "resubmitted"] as const;

/** Écart (en points sur 100) avec la moyenne des autres jurés à partir duquel une note est signalée. */
export const GAP_ALERT = 20;

function assertAllowed(actor: Actor) {
  if (!can(actor.role, "votes.viewIndividual")) throw new JurorVotesError("Accès refusé.");
}

async function latestCampaign(db: AnyDb) {
  const [campaign] = await db.select().from(campaigns).orderBy(sql`${campaigns.year} desc`).limit(1);
  return campaign ?? null;
}

/** Toutes les évaluations soumises de la campagne (nominations actives), avec leurs notes par critère. */
async function submittedEvaluations(db: AnyDb, campaignId: string) {
  const evs = await db
    .select({
      id: evaluations.id,
      jurorId: evaluations.jurorId,
      nominationId: evaluations.nominationId,
      total: evaluations.totalScore,
    })
    .from(evaluations)
    .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
    .where(and(eq(evaluations.campaignId, campaignId), inArray(evaluations.status, [...SUBMITTED]), activeNomination()));
  const ids = evs.map((e) => e.id);
  const scores = ids.length ? await db.select().from(evaluationScores).where(inArray(evaluationScores.evaluationId, ids)) : [];
  const byEval = new Map<string, Partial<Record<CriterionCode, { score: number; weighted: number }>>>();
  for (const s of scores) {
    const m = byEval.get(s.evaluationId) ?? {};
    m[s.criterionCode as CriterionCode] = { score: s.score, weighted: s.weightedScore };
    byEval.set(s.evaluationId, m);
  }
  // Somme et nombre des totaux par nomination, pour la moyenne « des autres ».
  const perNomination = new Map<string, { sum: number; count: number }>();
  for (const e of evs) {
    const p = perNomination.get(e.nominationId) ?? { sum: 0, count: 0 };
    p.sum += e.total ?? 0;
    p.count += 1;
    perNomination.set(e.nominationId, p);
  }
  return { evs, byEval, perNomination };
}

/** Moyenne des autres jurés sur la même nomination, ou null si personne d'autre n'a voté. */
function othersAverage(per: { sum: number; count: number } | undefined, mine: number) {
  if (!per || per.count < 2) return null;
  return (per.sum - mine) / (per.count - 1);
}

/** Même note sur tous les critères : signe possible d'une notation rapide. */
function isUniform(scores: Partial<Record<CriterionCode, { score: number }>> | undefined) {
  const values = CRITERION_CODES.map((c) => scores?.[c]?.score).filter((v): v is number => v !== undefined);
  return values.length === CRITERION_CODES.length && values.every((v) => v === values[0]);
}

async function openedDossiers(db: AnyDb, userIds?: string[]) {
  const rows = await db
    .selectDistinct({ userId: dossierViews.userId, nominationId: dossierViews.nominationId })
    .from(dossierViews)
    .where(userIds ? inArray(dossierViews.userId, userIds) : undefined);
  return new Set(rows.map((r) => `${r.userId}:${r.nominationId}`));
}

/** Vue d'ensemble : un résumé par membre du jury, pour repérer les votes à examiner. */
export async function getJurorVotesOverview(db: AnyDb, actor: Actor) {
  assertAllowed(actor);
  const campaign = await latestCampaign(db);
  if (!campaign) return null;

  const [jurors, { evs, byEval, perNomination }, opened] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, role: users.role, status: users.status })
      .from(users)
      .where(inArray(users.role, [...VOTING_ROLES]))
      .orderBy(asc(users.name)),
    submittedEvaluations(db, campaign.id),
    openedDossiers(db),
  ]);

  const rows = jurors.map((j) => {
    const mine = evs.filter((e) => e.jurorId === j.id);
    const totals = mine.map((e) => e.total ?? 0);
    const gaps = mine
      .map((e) => {
        const others = othersAverage(perNomination.get(e.nominationId), e.total ?? 0);
        return others === null ? null : (e.total ?? 0) - others;
      })
      .filter((g): g is number => g !== null);
    return {
      id: j.id,
      name: j.name,
      role: j.role,
      status: j.status,
      submitted: mine.length,
      average: totals.length ? totals.reduce((s, t) => s + t, 0) / totals.length : null,
      min: totals.length ? Math.min(...totals) : null,
      max: totals.length ? Math.max(...totals) : null,
      /** Écart moyen avec les autres jurés (positif : plus généreux, négatif : plus sévère). */
      averageGap: gaps.length ? gaps.reduce((s, g) => s + g, 0) / gaps.length : null,
      largeGaps: gaps.filter((g) => Math.abs(g) >= GAP_ALERT).length,
      uniform: mine.filter((e) => isUniform(byEval.get(e.id))).length,
      withoutDossier: mine.filter((e) => !opened.has(`${j.id}:${e.nominationId}`)).length,
    };
  });

  await db.insert(auditLogs).values({ actorId: actor.id, action: "votes.individual_viewed", entityType: "campaign", entityId: campaign.id });

  return { campaign: { id: campaign.id, status: campaign.status }, jurors: rows.filter((r) => r.status === "active" || r.submitted > 0) };
}

/** Toutes les évaluations soumises d'un membre du jury, catégorie par catégorie. */
export async function getJurorVotes(db: AnyDb, actor: Actor, jurorId: string) {
  assertAllowed(actor);
  const campaign = await latestCampaign(db);
  if (!campaign) return null;
  const [juror] = await db
    .select({ id: users.id, name: users.name, role: users.role, status: users.status })
    .from(users)
    .where(and(eq(users.id, jurorId), inArray(users.role, [...VOTING_ROLES])));
  if (!juror) return null;

  const [{ byEval, perNomination }, mine, opened] = await Promise.all([
    submittedEvaluations(db, campaign.id),
    db
      .select({
        id: evaluations.id,
        nominationId: evaluations.nominationId,
        total: evaluations.totalScore,
        comment: evaluations.comment,
        submittedAt: evaluations.submittedAt,
        nominee: nominees.displayName,
        position: nominations.position,
        categoryId: categories.id,
        categoryNumber: categories.number,
        categoryName: categories.name,
        family: categories.family,
        specificLabel: categories.specificCriterionLabel,
      })
      .from(evaluations)
      .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .innerJoin(categories, eq(categories.id, nominations.categoryId))
      .where(
        and(
          eq(evaluations.campaignId, campaign.id),
          eq(evaluations.jurorId, jurorId),
          inArray(evaluations.status, [...SUBMITTED]),
          activeNomination(),
        ),
      )
      .orderBy(asc(categories.number), asc(nominations.position)),
    openedDossiers(db, [jurorId]),
  ]);
  const ids = mine.map((e) => e.id);
  const revisions = ids.length
    ? await db
        .select({ evaluationId: evaluationRevisions.evaluationId })
        .from(evaluationRevisions)
        .where(inArray(evaluationRevisions.evaluationId, ids))
    : [];

  await db.insert(auditLogs).values({ actorId: actor.id, action: "votes.individual_viewed", entityType: "user", entityId: jurorId });

  const groups = new Map<
    string,
    {
      number: number;
      name: string;
      family: string | null;
      specificLabel: string | null;
      evaluations: {
        id: string;
        nominationId: string;
        nominee: string;
        total: number;
        othersAverage: number | null;
        othersCount: number;
        gap: number | null;
        uniform: boolean;
        dossierOpened: boolean;
        revisions: number;
        comment: string | null;
        submittedAt: Date | null;
        scores: Partial<Record<CriterionCode, { score: number; weighted: number }>>;
      }[];
    }
  >();
  for (const e of mine) {
    const g = groups.get(e.categoryId) ?? {
      number: e.categoryNumber,
      name: e.categoryName,
      family: e.family,
      specificLabel: e.specificLabel,
      evaluations: [],
    };
    const total = e.total ?? 0;
    const per = perNomination.get(e.nominationId);
    const others = othersAverage(per, total);
    g.evaluations.push({
      id: e.id,
      nominationId: e.nominationId,
      nominee: e.nominee,
      total,
      othersAverage: others,
      othersCount: per ? per.count - 1 : 0,
      gap: others === null ? null : total - others,
      uniform: isUniform(byEval.get(e.id)),
      dossierOpened: opened.has(`${jurorId}:${e.nominationId}`),
      revisions: revisions.filter((r) => r.evaluationId === e.id).length,
      comment: e.comment,
      submittedAt: e.submittedAt,
      scores: byEval.get(e.id) ?? {},
    });
    groups.set(e.categoryId, g);
  }

  return { campaign: { id: campaign.id, status: campaign.status }, juror, categories: [...groups.values()] };
}

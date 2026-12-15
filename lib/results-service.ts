/**
 * Dépouillement — sans dépendance à Next.js (testé sur PGlite).
 *
 * Méthode (cahier des charges §8.2, recommandation à confirmer par l'organisation au moment de la validation) :
 * moyenne des notes finales sur 100 des jurés ayant soumis une évaluation valide. Elle est identique
 * à la somme des moyennes pondérées par critère, puisque seules des évaluations complètes sont comptées.
 *
 * Les égalités sont signalées, jamais tranchées automatiquement. Les résultats validés sont figés
 * (table campaign_results) avec une empreinte SHA-256 recalculable à tout moment.
 */
import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { csvCell } from "./audit-labels";
import { activeNomination } from "./nomination-filters";
import { can, VOTING_ROLES } from "./auth/permissions";
import {
  auditLogs,
  campaignResults,
  campaigns,
  categories,
  evaluationRevisions,
  evaluationScores,
  evaluations,
  juryAssignments,
  juryRecusals,
  nominations,
  nominees,
  notifications,
  scoreJustifications,
  users,
} from "./db/schema";
import type { AnyDb, AnyTx } from "./db/types";
import type { Actor, RequestMeta } from "./evaluation-service";
import { CRITERION_CODES, type CriterionCode } from "./scoring/matrix";
import { notAwaitingJustification } from "./voting-rules";

export class ResultsError extends Error {}

export const CONSOLIDATION_METHOD =
  "Moyenne des notes finales (sur 100) des jurés ayant soumis une évaluation valide pour la nomination.";
export const TIE_POLICY =
  "Les égalités sont signalées et ne sont pas départagées automatiquement. Les moyennes du critère spécifique puis de l'Impact sont fournies pour aider le jury à trancher.";

const SUBMITTED = ["submitted", "resubmitted"] as const;
const COUNTING_STATUSES = ["counting_authorized", "results_validated", "results_published"] as const;
type CampaignRow = typeof campaigns.$inferSelect;

/** Arrondi de comparaison et de stockage (4 décimales, comme en base). */
const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

export type NominationResult = {
  nominationId: string;
  nomineeName: string;
  submitted: number;
  expected: number;
  average: number | null;
  /** Moyenne des scores pondérés par critère (points), pour l'aide au départage. */
  criterionAverages: Partial<Record<CriterionCode, number>>;
  quorumMet: boolean;
  rank: number | null;
  tied: boolean;
};

export type CategoryResult = {
  id: string;
  number: number;
  name: string;
  specificLabel: string | null;
  nominations: NominationResult[];
  rankedCount: number;
  hasTie: boolean;
};

async function latestCampaign(db: AnyDb | AnyTx, lock = false): Promise<CampaignRow | null> {
  const query = db.select().from(campaigns).orderBy(desc(campaigns.year)).limit(1);
  // Verrouillée dans les actions de la direction : deux actions simultanées ne se croisent pas.
  const [c] = lock ? await query.for("update") : await query;
  return c ?? null;
}

function quorumMetFor(quorum: number | null, submitted: number, expected: number) {
  if (submitted === 0) return false;
  return quorum === null ? submitted >= expected : submitted >= quorum;
}

/** Calcul complet à partir des évaluations soumises. Ne dépend d'aucun état d'interface. */
export async function computeResults(db: AnyDb | AnyTx, campaign: CampaignRow): Promise<CategoryResult[]> {
  const cats = await db
    .select()
    .from(categories)
    .where(eq(categories.campaignId, campaign.id))
    .orderBy(asc(categories.number));
  if (cats.length === 0) return [];
  const catIds = cats.map((c) => c.id);

  const [noms, assignmentRows, recusalRows, evalRows] = await Promise.all([
    db
      .select({ id: nominations.id, categoryId: nominations.categoryId, position: nominations.position, name: nominees.displayName })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      // Les nominations retirées ne sont ni classées ni comptées.
      .where(and(inArray(nominations.categoryId, catIds), activeNomination()))
      .orderBy(asc(nominations.position)),
    db
      .select({ categoryId: juryAssignments.categoryId, userId: juryAssignments.userId })
      .from(juryAssignments)
      .innerJoin(users, and(eq(users.id, juryAssignments.userId), inArray(users.role, [...VOTING_ROLES]), eq(users.status, "active")))
      .where(inArray(juryAssignments.categoryId, catIds)),
    db
      .select({ nominationId: juryRecusals.nominationId, userId: juryRecusals.userId })
      .from(juryRecusals)
      .innerJoin(nominations, eq(nominations.id, juryRecusals.nominationId))
      .where(inArray(nominations.categoryId, catIds)),
    db
      .select({
        evaluationId: evaluations.id,
        nominationId: evaluations.nominationId,
        jurorId: evaluations.jurorId,
        total: evaluations.totalScore,
        code: evaluationScores.criterionCode,
        weighted: evaluationScores.weightedScore,
      })
      .from(evaluations)
      .innerJoin(evaluationScores, eq(evaluationScores.evaluationId, evaluations.id))
      .where(and(eq(evaluations.campaignId, campaign.id), inArray(evaluations.status, [...SUBMITTED]), notAwaitingJustification())),
  ]);

  const assignedByCategory = new Map<string, Set<string>>();
  for (const a of assignmentRows) {
    if (!assignedByCategory.has(a.categoryId)) assignedByCategory.set(a.categoryId, new Set());
    assignedByCategory.get(a.categoryId)!.add(a.userId);
  }
  const recused = new Set(recusalRows.map((r) => `${r.nominationId}:${r.userId}`));

  // Évaluations soumises regroupées par nomination.
  const evals = new Map<string, Map<string, { total: number; weighted: Partial<Record<CriterionCode, number>> }>>();
  for (const r of evalRows) {
    if (!evals.has(r.nominationId)) evals.set(r.nominationId, new Map());
    const byEval = evals.get(r.nominationId)!;
    if (!byEval.has(r.evaluationId)) byEval.set(r.evaluationId, { total: r.total ?? 0, weighted: {} });
    byEval.get(r.evaluationId)!.weighted[r.code as CriterionCode] = r.weighted;
  }
  const submittersByNomination = new Map<string, Set<string>>();
  for (const r of evalRows) {
    if (!submittersByNomination.has(r.nominationId)) submittersByNomination.set(r.nominationId, new Set());
    submittersByNomination.get(r.nominationId)!.add(r.jurorId);
  }

  return cats.map((cat) => {
    const assigned = assignedByCategory.get(cat.id) ?? new Set<string>();
    const results: NominationResult[] = noms
      .filter((n) => n.categoryId === cat.id)
      .map((n) => {
        const list = [...(evals.get(n.id)?.values() ?? [])];
        // Attendues : jurés actifs affectés non récusés, plus tout juré ayant effectivement soumis.
        const expectedJurors = new Set([...assigned].filter((u) => !recused.has(`${n.id}:${u}`)));
        for (const u of submittersByNomination.get(n.id) ?? []) expectedJurors.add(u);
        const submitted = list.length;
        const average = submitted > 0 ? round4(list.reduce((s, e) => s + e.total, 0) / submitted) : null;
        const criterionAverages: Partial<Record<CriterionCode, number>> = {};
        if (submitted > 0) {
          for (const code of CRITERION_CODES) {
            criterionAverages[code] = round4(list.reduce((s, e) => s + (e.weighted[code] ?? 0), 0) / submitted);
          }
        }
        return {
          nominationId: n.id,
          nomineeName: n.name,
          submitted,
          expected: expectedJurors.size,
          average,
          criterionAverages,
          quorumMet: quorumMetFor(campaign.quorum, submitted, expectedJurors.size),
          rank: null,
          tied: false,
        };
      });

    // Classement « compétition » (1, 1, 3) parmi les nominations ayant atteint le quorum.
    const ranked = results.filter((r) => r.quorumMet).sort((a, b) => b.average! - a.average!);
    ranked.forEach((r, i) => {
      r.rank = i > 0 && ranked[i - 1].average === r.average ? ranked[i - 1].rank : i + 1;
    });
    for (const r of ranked) r.tied = ranked.some((o) => o !== r && o.average === r.average);

    results.sort(
      (a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) || a.nomineeName.localeCompare(b.nomineeName, "fr"),
    );
    return {
      id: cat.id,
      number: cat.number,
      name: cat.name,
      specificLabel: cat.specificCriterionLabel,
      nominations: results,
      rankedCount: ranked.length,
      hasTie: results.some((r) => r.tied),
    };
  });
}

/**
 * Empreinte canonique des résultats : identique tant que rien ne change, quelle que soit la machine.
 * Version 2 : le nom affiché des nominées en fait partie (un nom changé après validation se voit).
 * La version 1 (sans les noms) reste reconnue pour les résultats validés avant ce changement.
 */
export function fingerprintOf(campaign: Pick<CampaignRow, "id" | "quorum">, results: CategoryResult[], version: 1 | 2 = 2): string {
  const rows = results
    .flatMap((c) => c.nominations)
    .map((n) => [
      n.nominationId,
      n.rank,
      n.average === null ? null : n.average.toFixed(4),
      n.submitted,
      n.expected,
      n.quorumMet,
      n.tied,
      ...(version === 2 ? [n.nomineeName] : []),
    ])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const canonical = JSON.stringify({ campaign: campaign.id, method: CONSOLIDATION_METHOD, quorum: campaign.quorum, rows });
  return createHash("sha256").update(canonical).digest("hex");
}

function assertSuperAdmin(actor: Actor) {
  if (!can(actor.role, "results.view")) throw new ResultsError("Accès refusé.");
}

/* ───────────── Consultation (Super Admin) ───────────── */

export async function getCounting(db: AnyDb, actor: Actor) {
  assertSuperAdmin(actor);
  const campaign = await latestCampaign(db);
  if (!campaign) return null;
  const allowed = (COUNTING_STATUSES as readonly string[]).includes(campaign.status);
  if (!allowed) return { campaign, allowed: false as const };

  const results = await computeResults(db, campaign);
  const fingerprint = fingerprintOf(campaign, results);
  return {
    campaign,
    allowed: true as const,
    results,
    fingerprint,
    // Les résultats ne peuvent plus changer après clôture : on vérifie que le calcul retrouve l'empreinte validée.
    integrity: campaign.resultsFingerprint
      ? campaign.resultsFingerprint === fingerprint || campaign.resultsFingerprint === fingerprintOf(campaign, results, 1)
      : null,
    method: CONSOLIDATION_METHOD,
    tiePolicy: TIE_POLICY,
  };
}

/** Détail d'une nomination : notes de chaque juré, visibles du seul Super Admin pendant le dépouillement. */
export async function getNominationCounting(db: AnyDb, actor: Actor, nominationId: string) {
  assertSuperAdmin(actor);
  const campaign = await latestCampaign(db);
  if (!campaign || !(COUNTING_STATUSES as readonly string[]).includes(campaign.status)) {
    throw new ResultsError("Le dépouillement n'est pas autorisé.");
  }
  const [nom] = await db
    .select({ id: nominations.id, name: nominees.displayName, category: categories })
    .from(nominations)
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .where(and(eq(nominations.id, nominationId), eq(categories.campaignId, campaign.id)));
  if (!nom) return null;

  const evs = await db
    .select({
      id: evaluations.id,
      status: evaluations.status,
      total: evaluations.totalScore,
      comment: evaluations.comment,
      submittedAt: evaluations.submittedAt,
      juror: users.name,
    })
    .from(evaluations)
    .innerJoin(users, eq(users.id, evaluations.jurorId))
    .where(
      and(eq(evaluations.nominationId, nominationId), eq(evaluations.campaignId, campaign.id), inArray(evaluations.status, [...SUBMITTED]), notAwaitingJustification()),
    )
    .orderBy(asc(users.name));
  const ids = evs.map((e) => e.id);
  const [scores, revisions] = await Promise.all([
    ids.length ? db.select().from(evaluationScores).where(inArray(evaluationScores.evaluationId, ids)) : [],
    ids.length ? db.select({ evaluationId: evaluationRevisions.evaluationId }).from(evaluationRevisions).where(inArray(evaluationRevisions.evaluationId, ids)) : [],
  ]);

  await db.insert(auditLogs).values({
    actorId: actor.id,
    action: "results.detail_viewed",
    entityType: "nomination",
    entityId: nominationId,
  });

  return {
    campaign,
    nominee: nom.name,
    category: { number: nom.category.number, name: nom.category.name, family: nom.category.family, specificLabel: nom.category.specificCriterionLabel },
    evaluations: evs.map((e) => ({
      ...e,
      revisions: revisions.filter((r) => r.evaluationId === e.id).length,
      scores: Object.fromEntries(scores.filter((s) => s.evaluationId === e.id).map((s) => [s.criterionCode, { score: s.score, weighted: s.weightedScore }])) as Partial<
        Record<CriterionCode, { score: number; weighted: number }>
      >,
    })),
  };
}

/* ───────────── Paramètres et transitions ───────────── */

export async function setQuorum(db: AnyDb, actor: Actor, value: number | null, meta: RequestMeta) {
  assertSuperAdmin(actor);
  if (value !== null && (!Number.isInteger(value) || value < 1 || value > 100)) {
    throw new ResultsError("Le quorum doit être un nombre entier d'évaluations, de 1 à 100.");
  }
  await db.transaction(async (tx) => {
    const campaign = await latestCampaign(tx, true);
    if (!campaign) throw new ResultsError("Campagne introuvable.");
    if (campaign.status === "results_validated" || campaign.status === "results_published") {
      throw new ResultsError("Les résultats sont validés : le quorum ne peut plus changer.");
    }
    await tx.update(campaigns).set({ quorum: value }).where(eq(campaigns.id, campaign.id));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "results.quorum_changed",
      entityType: "campaign",
      entityId: campaign.id,
      metadata: { from: campaign.quorum, to: value },
      ip: meta.ip,
    });
  });
}

/** Valide et fige les résultats. La méthode et le quorum en vigueur sont enregistrés avec l'empreinte. */
export async function validateResults(db: AnyDb, actor: Actor, meta: RequestMeta) {
  assertSuperAdmin(actor);
  return db.transaction(async (tx) => {
    const campaign = await latestCampaign(tx, true);
    if (!campaign) throw new ResultsError("Campagne introuvable.");
    if (campaign.status !== "counting_authorized") throw new ResultsError("Les résultats ne peuvent être validés qu'après autorisation du dépouillement.");
    const [pending] = await tx
      .select({ n: sql<number>`count(*)`.mapWith(Number) })
      .from(scoreJustifications)
      .where(and(eq(scoreJustifications.campaignId, campaign.id), eq(scoreJustifications.status, "pending")));
    if (pending.n > 0) {
      throw new ResultsError(
        `${pending.n} justification${pending.n > 1 ? "s" : ""} « mêmes notes partout » attend${pending.n > 1 ? "ent" : ""} encore une décision : les votes concernés ne sont pas comptés. Traitez-les avant de valider.`,
      );
    }

    const results = await computeResults(tx, campaign);
    const fingerprint = fingerprintOf(campaign, results);
    const rows = results.flatMap((c) =>
      c.nominations.map((n) => ({
        campaignId: campaign.id,
        nominationId: n.nominationId,
        categoryId: c.id,
        rank: n.rank,
        average: n.average,
        submittedCount: n.submitted,
        expectedCount: n.expected,
        quorumMet: n.quorumMet,
        tied: n.tied,
      })),
    );
    await tx.delete(campaignResults).where(eq(campaignResults.campaignId, campaign.id));
    if (rows.length > 0) await tx.insert(campaignResults).values(rows);
    const now = new Date();
    await tx
      .update(campaigns)
      .set({ status: "results_validated", resultsFingerprint: fingerprint, resultsValidatedAt: now, resultsValidatedBy: actor.id })
      .where(eq(campaigns.id, campaign.id));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "results.validated",
      entityType: "campaign",
      entityId: campaign.id,
      metadata: {
        fingerprint,
        method: CONSOLIDATION_METHOD,
        quorum: campaign.quorum,
        ranked: results.reduce((s, c) => s + c.rankedCount, 0),
        categoriesWithTie: results.filter((c) => c.hasTie).map((c) => c.number),
      },
      ip: meta.ip,
    });
    return { fingerprint };
  });
}

export async function revokeValidation(db: AnyDb, actor: Actor, reason: string, meta: RequestMeta) {
  assertSuperAdmin(actor);
  const motive = reason.trim();
  if (motive.length < 10) throw new ResultsError("Le motif doit être explicite (10 caractères minimum).");
  await db.transaction(async (tx) => {
    const campaign = await latestCampaign(tx, true);
    if (!campaign || campaign.status !== "results_validated") throw new ResultsError("Aucune validation à annuler.");
    await tx.delete(campaignResults).where(eq(campaignResults.campaignId, campaign.id));
    await tx
      .update(campaigns)
      .set({ status: "counting_authorized", resultsFingerprint: null, resultsValidatedAt: null, resultsValidatedBy: null })
      .where(eq(campaigns.id, campaign.id));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "results.validation_revoked",
      entityType: "campaign",
      entityId: campaign.id,
      metadata: { reason: motive, previousFingerprint: campaign.resultsFingerprint },
      ip: meta.ip,
    });
  });
}

export async function publishResults(db: AnyDb, actor: Actor, meta: RequestMeta) {
  assertSuperAdmin(actor);
  await db.transaction(async (tx) => {
    const campaign = await latestCampaign(tx, true);
    if (!campaign || campaign.status !== "results_validated") throw new ResultsError("Seuls des résultats validés peuvent être publiés.");
    await tx.update(campaigns).set({ status: "results_published", resultsPublishedAt: new Date() }).where(eq(campaigns.id, campaign.id));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "results.published",
      entityType: "campaign",
      entityId: campaign.id,
      metadata: { fingerprint: campaign.resultsFingerprint },
      ip: meta.ip,
    });
    const everyone = await tx.select({ id: users.id }).from(users).where(eq(users.status, "active"));
    if (everyone.length > 0) {
      await tx.insert(notifications).values(
        everyone.map((u) => ({
          userId: u.id,
          type: "results.published",
          title: `Les résultats du jury ${campaign.name} sont publiés.`,
          href: "/resultats",
        })),
      );
    }
  });
}

/* ───────────── Résultats publiés (tous les rôles) ───────────── */

/** Classements figés, sans aucune note individuelle ; uniquement après publication. */
export async function getPublishedResults(db: AnyDb, actor: Actor) {
  if (!can(actor.role, "categories.view")) throw new ResultsError("Accès refusé.");
  const campaign = await latestCampaign(db);
  if (!campaign || campaign.status !== "results_published") return { campaign, published: false as const };

  const rows = await db
    .select({
      categoryId: categories.id,
      number: categories.number,
      categoryName: categories.name,
      nominationId: campaignResults.nominationId,
      nominee: nominees.displayName,
      rank: campaignResults.rank,
      average: campaignResults.average,
      submitted: campaignResults.submittedCount,
      expected: campaignResults.expectedCount,
      quorumMet: campaignResults.quorumMet,
      tied: campaignResults.tied,
    })
    .from(campaignResults)
    .innerJoin(categories, eq(categories.id, campaignResults.categoryId))
    .innerJoin(nominations, eq(nominations.id, campaignResults.nominationId))
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .where(eq(campaignResults.campaignId, campaign.id))
    .orderBy(asc(categories.number), asc(campaignResults.rank), asc(nominees.displayName));

  const byCategory = new Map<string, { number: number; name: string; entries: typeof rows }>();
  for (const r of rows) {
    if (!byCategory.has(r.categoryId)) byCategory.set(r.categoryId, { number: r.number, name: r.categoryName, entries: [] });
    byCategory.get(r.categoryId)!.entries.push(r);
  }
  return {
    campaign: { name: campaign.name, publishedAt: campaign.resultsPublishedAt, fingerprint: campaign.resultsFingerprint },
    published: true as const,
    method: CONSOLIDATION_METHOD,
    categories: [...byCategory.values()].map((c) => ({
      ...c,
      // Rang null (quorum non atteint) en fin de liste.
      entries: [...c.entries].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.nominee.localeCompare(b.nominee, "fr")),
    })),
  };
}

/* ───────────── Procès-verbal ───────────── */

/** Procès-verbal CSV (Super Admin) : méthode, quorum, empreinte, puis le classement de chaque catégorie. */
export async function exportResultsCsv(db: AnyDb, actor: Actor, meta: RequestMeta) {
  const data = await getCounting(db, actor);
  if (!data || !data.allowed) throw new ResultsError("Le dépouillement n'est pas autorisé.");
  const { campaign, results } = data;
  const fmt = (n: number | null) => (n === null ? "" : n.toFixed(2).replace(".", ","));
  const statusLabel: Record<string, string> = {
    counting_authorized: "Dépouillement autorisé (résultats non validés)",
    results_validated: "Résultats validés",
    results_published: "Résultats publiés",
  };

  const preamble = [
    ["Procès-verbal du dépouillement", campaign.name],
    ["Statut", statusLabel[campaign.status] ?? campaign.status],
    ["Méthode", CONSOLIDATION_METHOD],
    ["Quorum", campaign.quorum === null ? "Toutes les évaluations attendues" : `${campaign.quorum} évaluation(s) minimum`],
    ["Égalités", TIE_POLICY],
    ["Empreinte SHA-256", campaign.resultsFingerprint ?? data.fingerprint],
    ["Validés le (UTC)", campaign.resultsValidatedAt?.toISOString() ?? ""],
    ["Édité le (UTC)", new Date().toISOString()],
    [],
  ];
  const header = ["Catégorie", "Intitulé", "Rang", "Nomination", "Moyenne /100", "Évaluations soumises", "Évaluations attendues", "Statut"];
  const lines = results.flatMap((c) =>
    c.nominations.map((n) => [
      String(c.number).padStart(2, "0"),
      c.name,
      n.rank ?? "",
      n.nomineeName,
      fmt(n.average),
      n.submitted,
      n.expected,
      !n.quorumMet ? "Quorum non atteint" : n.tied ? "Ex æquo" : "Classée",
    ]),
  );

  await db.insert(auditLogs).values({
    actorId: actor.id,
    action: "results.exported",
    entityType: "campaign",
    entityId: campaign.id,
    metadata: { fingerprint: campaign.resultsFingerprint ?? data.fingerprint, status: campaign.status },
    ip: meta.ip,
  });

  const rows = [...preamble, header, ...lines].map((r) => r.map((v) => csvCell(v as string | number)).join(";"));
  return "﻿" + rows.join("\r\n");
}

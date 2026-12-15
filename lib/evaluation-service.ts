/**
 * Règles métier de la notation — sans dépendance à Next.js (testées sur PGlite).
 * Toutes les vérifications d'accès sont refaites ici, côté serveur, à chaque appel :
 * l'interface ne fait qu'afficher ce que ces fonctions autorisent.
 */
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { can, isVotingRole, VOTING_ROLES } from "./auth/permissions";
import {
  auditLogs,
  campaignCriteria,
  campaigns,
  categories,
  evaluationRevisions,
  evaluationScores,
  evaluations,
  juryAssignments,
  juryRecusals,
  nominationPosters,
  nominations,
  nominees,
  nomineeLinks,
  notifications,
  scoreJustifications,
  users,
  type UserRole,
} from "./db/schema";
import { activeNomination, inCurrentCampaign } from "./nomination-filters";
import { categoryLock, identicalScoresInCategory, lockMessage, missingDossierItems, missingDossierMessage } from "./voting-rules";
import type { AnyDb, AnyTx } from "./db/types";
import { computeEvaluation, isValidScore, type Scores } from "./scoring/compute";
import {
  CATEGORY_GROUPS,
  CRITERION_CODES,
  criteriaForGroup,
  type CategoryGroup,
  GROUP_WEIGHTS,
  groupOf,
  specificCriterionFor,
  type Criterion,
  type CriterionCode,
} from "./scoring/matrix";

export class EvaluationError extends Error {}

/** Mêmes notes à toutes les nominées de la catégorie : la soumission attend une justification écrite. */
export class JustificationRequiredError extends EvaluationError {
  constructor(
    public readonly scores: Partial<Record<CriterionCode, number>>,
    public readonly count: number,
  ) {
    super(
      `Vous avez donné exactement les mêmes notes aux ${count} nominées de cette catégorie. Expliquez pourquoi : une présidente ou un Super Admin validera votre justification.`,
    );
  }
}

export const JUSTIFICATION_MIN = 20;
export const JUSTIFICATION_MAX = 2000;

export type Actor = { id: string; role: UserRole };
export type RequestMeta = { ip: string | null };

const SUBMITTED_STATUSES = ["submitted", "resubmitted"] as const;
export const COMMENT_MAX = 2000;

type CampaignStatus = (typeof campaigns.$inferSelect)["status"];

/* ───────────── Matrice de la campagne ───────────── */

/**
 * Critères figés avec la campagne. Le 5ᵉ est le critère spécifique de la catégorie : son intitulé défini,
 * sinon la définition générale de la note explicative appliquée à la catégorie (jamais bloquant).
 */
export async function loadCriteria(
  db: AnyDb | AnyTx,
  campaignId: string,
  category: { name: string; number: number; family: string | null; specificCriterionLabel: string | null; specificCriterionDescription: string | null },
): Promise<Criterion[]> {
  const specific = specificCriterionFor(category);
  // Pondérations et intitulés propres à la famille de la catégorie (Structure, Technique, Influence).
  const group = groupOf(category);
  const rows = await db
    .select()
    .from(campaignCriteria)
    .where(eq(campaignCriteria.campaignId, campaignId))
    .orderBy(asc(campaignCriteria.position));

  return rows.map((r) => {
    if (!CRITERION_CODES.includes(r.code as CriterionCode)) {
      throw new EvaluationError(`Critère inconnu dans la matrice : ${r.code}`);
    }
    const isSpecific = r.code === "specific";
    const code = r.code as CriterionCode;
    return {
      code,
      weight: GROUP_WEIGHTS[group][code],
      label: isSpecific ? specific.label : code === "professionalism" ? criteriaForGroup(group).find((c) => c.code === code)!.label : r.label,
      description: isSpecific ? specific.description : r.description,
    };
  });
}

/* ───────────── Contexte d'une nomination ───────────── */

export type EvaluationAccess =
  | { canEvaluate: true }
  | { canEvaluate: false; reason: "not_juror" | "not_assigned" | "campaign_not_open" | "recused" | "outside_window" };

/**
 * Tout ce dont l'écran de notation a besoin, pour l'utilisateur courant uniquement.
 * Renvoie null si la nomination n'existe pas OU n'est pas dans le périmètre du juré :
 * les deux cas sont indiscernables pour l'appelant.
 */
export async function loadEvaluationContext(db: AnyDb, actor: Actor, categoryNumber: number, nominationId: string) {
  if (!can(actor.role, "nominees.view")) return null;

  const [row] = await db
    .select({
      nominationId: nominations.id,
      position: nominations.position,
      externalCode: nominations.externalCode,
      withdrawnAt: nominations.withdrawnAt,
      withdrawnReason: nominations.withdrawnReason,
      posterHash: nominationPosters.sourceHash,
      category: categories,
      campaign: campaigns,
      nominee: nominees,
    })
    .from(nominations)
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .innerJoin(campaigns, eq(campaigns.id, categories.campaignId))
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .leftJoin(nominationPosters, eq(nominationPosters.nominationId, nominations.id))
    .where(and(eq(nominations.id, nominationId), eq(categories.number, categoryNumber), inCurrentCampaign()))
    .limit(1);
  if (!row) return null;
  // Nomination retirée : n'existe plus pour le jury ; seul un Super Admin la voit encore (pour la rétablir).
  if (row.withdrawnAt && !can(actor.role, "nominations.manage")) return null;

  // Un juré ne voit que ses catégories ; une présidente voit tout mais ne note que ses catégories affectées.
  const isJuror = isVotingRole(actor.role);
  const assigned = isJuror ? await isAssigned(db, actor.id, row.category.id) : false;
  if (actor.role === "juror" && !assigned) return null;

  const [links, otherCategories, siblings, criteria] = await Promise.all([
    db.select().from(nomineeLinks).where(eq(nomineeLinks.nomineeId, row.nominee.id)),
    db
      .select({ number: categories.number, name: categories.name })
      .from(nominations)
      .innerJoin(categories, eq(categories.id, nominations.categoryId))
      .where(
        and(
          eq(nominations.nomineeId, row.nominee.id),
          sql`${nominations.id} <> ${nominationId}`,
          activeNomination(),
          eq(categories.campaignId, row.campaign.id),
          // Un juré ne voit que les autres catégories qui lui sont confiées.
          actor.role === "juror"
            ? sql`${categories.id} in (select ja.category_id from jury_assignments ja where ja.user_id = ${actor.id})`
            : undefined,
        ),
      )
      .orderBy(asc(categories.number)),
    db
      .select({ id: nominations.id, name: nominees.displayName })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .where(and(eq(nominations.categoryId, row.category.id), activeNomination()))
      .orderBy(asc(nominations.position)),
    loadCriteria(db, row.campaign.id, row.category),
  ]);

  // L'évaluation n'est chargée que pour son auteur : jamais celle d'un autre juré.
  let evaluation: { status: string; totalScore: number | null; comment: string | null; submittedAt: Date | null } | null = null;
  let scores: Scores = {};
  let recused = false;
  if (isJuror) {
    const [ev] = await db
      .select()
      .from(evaluations)
      .where(
        and(
          eq(evaluations.campaignId, row.campaign.id),
          eq(evaluations.jurorId, actor.id),
          eq(evaluations.nominationId, nominationId),
        ),
      );
    if (ev) {
      evaluation = { status: ev.status, totalScore: ev.totalScore, comment: ev.comment, submittedAt: ev.submittedAt };
      const rows = await db.select().from(evaluationScores).where(eq(evaluationScores.evaluationId, ev.id));
      scores = Object.fromEntries(rows.map((s) => [s.criterionCode, s.score]));
    }
    const [r] = await db
      .select({ u: juryRecusals.userId })
      .from(juryRecusals)
      .where(and(eq(juryRecusals.userId, actor.id), eq(juryRecusals.nominationId, nominationId)));
    recused = Boolean(r);
  }

  const index = siblings.findIndex((s) => s.id === nominationId);
  return {
    nominationId,
    externalCode: row.externalCode,
    posterHash: row.posterHash,
    withdrawn: row.withdrawnAt ? { at: row.withdrawnAt, reason: row.withdrawnReason } : null,
    category: row.category,
    campaign: row.campaign,
    nominee: row.nominee,
    links,
    otherCategories,
    criteria,
    evaluation,
    scores,
    access: evaluationAccess(actor, row.campaign, recused, assigned),
    previous: index > 0 ? siblings[index - 1] : null,
    next: index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null,
    position: { index: index + 1, total: siblings.length },
  };
}

function evaluationAccess(
  actor: Actor,
  campaign: { status: CampaignStatus; opensAt: Date | null; closesAt: Date | null },
  recused: boolean,
  assigned: boolean,
  now = new Date(),
): EvaluationAccess {
  if (!can(actor.role, "evaluations.submit")) return { canEvaluate: false, reason: "not_juror" };
  if (!assigned) return { canEvaluate: false, reason: "not_assigned" };
  if (recused) return { canEvaluate: false, reason: "recused" };
  if (campaign.status !== "open") return { canEvaluate: false, reason: "campaign_not_open" };
  if ((campaign.opensAt && now < campaign.opensAt) || (campaign.closesAt && now > campaign.closesAt)) {
    return { canEvaluate: false, reason: "outside_window" };
  }
  return { canEvaluate: true };
}

const ACCESS_MESSAGES: Record<Exclude<EvaluationAccess, { canEvaluate: true }>["reason"], string> = {
  not_juror: "Seuls les membres du jury peuvent noter.",
  not_assigned: "Cette catégorie ne vous a pas été confiée. Vous pouvez lire les dossiers, mais pas noter.",
  recused: "Vous avez déclaré un conflit d'intérêts pour cette nomination.",
  campaign_not_open: "La notation n'est pas ouverte pour le moment.",
  outside_window: "La période de notation est terminée ou n'a pas commencé.",
};

export function accessMessage(access: EvaluationAccess) {
  return access.canEvaluate ? null : ACCESS_MESSAGES[access.reason];
}

async function isAssigned(db: AnyDb | AnyTx, userId: string, categoryId: string, lock = false) {
  const query = db
    .select({ u: juryAssignments.userId })
    .from(juryAssignments)
    .where(and(eq(juryAssignments.userId, userId), eq(juryAssignments.categoryId, categoryId)));
  // Verrouillé pendant un vote : une récusation simultanée attend (voir declareRecusal).
  const [a] = lock ? await query.for("update") : await query;
  return Boolean(a);
}

/* ───────────── Saisie : brouillon et soumission ───────────── */

export type SaveInput = {
  nominationId: string;
  scores: Record<string, unknown>;
  comment: string | null;
  mode: "draft" | "submit";
  /** Justification, si le membre a donné les mêmes notes à toutes les nominées de la catégorie. */
  justification?: string | null;
};

export type SaveResult = {
  status: "draft" | "submitted" | "resubmitted" | "reopened";
  total: number;
  complete: boolean;
  /** Vrai si la soumission avait déjà eu lieu (double clic, deux onglets) : rien n'a été modifié. */
  alreadySubmitted?: boolean;
  categoryCompleted?: boolean;
  /** Mêmes notes partout : justification enregistrée, en attente de validation. */
  justificationPending?: boolean;
};

/** Ne garde que les cinq critères connus ; toute valeur présente doit être un entier de 1 à 5. */
export function parseScores(raw: Record<string, unknown>): Scores {
  const scores: Scores = {};
  for (const code of CRITERION_CODES) {
    const value = raw[code];
    if (value === undefined || value === null || value === "") continue;
    const n = typeof value === "string" ? Number(value) : value;
    if (!isValidScore(n)) throw new EvaluationError("Chaque note doit être un nombre entier de 1 à 5.");
    scores[code] = n;
  }
  return scores;
}

export async function saveEvaluation(db: AnyDb, actor: Actor, input: SaveInput, meta: RequestMeta): Promise<SaveResult> {
  if (!can(actor.role, "evaluations.submit")) throw new EvaluationError("Seuls les membres du jury peuvent noter.");
  const scores = parseScores(input.scores);
  const comment = input.comment?.trim() ? input.comment.trim().slice(0, COMMENT_MAX) : null;

  return db.transaction(async (tx) => {
    const [ctx] = await tx
      .select({ category: categories, campaign: campaigns })
      .from(nominations)
      .innerJoin(categories, eq(categories.id, nominations.categoryId))
      .innerJoin(campaigns, eq(campaigns.id, categories.campaignId))
      .where(and(eq(nominations.id, input.nominationId), activeNomination()))
      // Verrou partagé : une clôture du vote attend la fin de cet enregistrement (et inversement).
      .for("share", { of: campaigns });
    if (!ctx || !(await isAssigned(tx, actor.id, ctx.category.id, true))) {
      throw new EvaluationError("Nomination introuvable.");
    }
    const [recusal] = await tx
      .select({ u: juryRecusals.userId })
      .from(juryRecusals)
      .where(and(eq(juryRecusals.userId, actor.id), eq(juryRecusals.nominationId, input.nominationId)));
    const access = evaluationAccess(actor, ctx.campaign, Boolean(recusal), true);
    if (!access.canEvaluate) throw new EvaluationError(ACCESS_MESSAGES[access.reason]);
    // Une catégorie à la fois : celle qui est commencée doit être terminée avant d'en commencer une autre.
    const lock = await categoryLock(tx, actor.id, ctx.category.id);
    if (lock) throw new EvaluationError(lockMessage(lock));

    const criteria = await loadCriteria(tx, ctx.campaign.id, ctx.category);
    const result = computeEvaluation(scores, criteria);
    if (input.mode === "submit" && !result.complete) {
      throw new EvaluationError("Les cinq critères doivent être notés avant la soumission.");
    }
    if (input.mode === "submit") {
      const missing = await missingDossierItems(tx, actor.id, input.nominationId);
      if (missing.length > 0) throw new EvaluationError(missingDossierMessage(missing));
    }

    // Une seule évaluation par juré et par nomination : création au besoin, puis verrou de ligne.
    await tx
      .insert(evaluations)
      .values({ campaignId: ctx.campaign.id, nominationId: input.nominationId, jurorId: actor.id })
      .onConflictDoNothing();
    const [ev] = await tx
      .select()
      .from(evaluations)
      .where(
        and(
          eq(evaluations.campaignId, ctx.campaign.id),
          eq(evaluations.jurorId, actor.id),
          eq(evaluations.nominationId, input.nominationId),
        ),
      )
      .for("update");

    if (SUBMITTED_STATUSES.includes(ev.status as (typeof SUBMITTED_STATUSES)[number])) {
      if (input.mode === "submit") {
        return { status: ev.status as SaveResult["status"], total: ev.totalScore ?? 0, complete: true, alreadySubmitted: true };
      }
      throw new EvaluationError("Cette évaluation est soumise et verrouillée.");
    }

    await tx.delete(evaluationScores).where(eq(evaluationScores.evaluationId, ev.id));
    if (result.lines.length > 0) {
      await tx.insert(evaluationScores).values(
        result.lines.map((l) => ({
          evaluationId: ev.id,
          criterionCode: l.code,
          score: l.score,
          weightedScore: l.weighted,
        })),
      );
    }

    const submitting = input.mode === "submit";
    const newStatus: SaveResult["status"] = submitting ? (ev.status === "reopened" ? "resubmitted" : "submitted") : ev.status === "reopened" ? "reopened" : "draft";
    await tx
      .update(evaluations)
      .set({
        status: newStatus,
        comment,
        totalScore: submitting ? result.total : null,
        submittedAt: submitting ? new Date() : null,
      })
      .where(eq(evaluations.id, ev.id));

    let categoryCompleted = false;
    let justificationPending = false;
    if (submitting) {
      justificationPending = await checkIdenticalScores(tx, actor, ctx.category, ctx.campaign.id, input.justification ?? null, meta);
      // Le journal trace la soumission sans les notes, qui restent confidentielles jusqu'au dépouillement.
      await tx.insert(auditLogs).values({
        actorId: actor.id,
        action: newStatus === "resubmitted" ? "evaluation.resubmitted" : "evaluation.submitted",
        entityType: "evaluation",
        entityId: ev.id,
        metadata: { nominationId: input.nominationId },
        ip: meta.ip,
      });
      await tx.insert(notifications).values({
        userId: actor.id,
        type: "evaluation.submitted",
        title: "Votre évaluation a été enregistrée.",
        href: `/categories/${ctx.category.number}/${input.nominationId}`,
      });
      await notifyVoteCast(tx, actor, ctx.category, input.nominationId, newStatus === "resubmitted");
      categoryCompleted = await notifyIfCategoryCompleted(tx, ctx.category);
    }

    return { status: newStatus, total: result.total, complete: result.complete, categoryCompleted, justificationPending };
  });
}

/**
 * Après une soumission : si le membre a donné les mêmes notes à toutes les nominées de la catégorie,
 * une justification est exigée (sinon la soumission est annulée) puis transmise à la direction du jury.
 */
async function checkIdenticalScores(
  tx: AnyTx,
  actor: Actor,
  category: { id: string; number: number; name: string },
  campaignId: string,
  justification: string | null,
  meta: RequestMeta,
) {
  const identical = await identicalScoresInCategory(tx, actor.id, category.id, campaignId);
  if (!identical) {
    // Notes corrigées : une ancienne demande en attente n'a plus d'objet.
    await tx
      .delete(scoreJustifications)
      .where(and(eq(scoreJustifications.jurorId, actor.id), eq(scoreJustifications.categoryId, category.id), eq(scoreJustifications.status, "pending")));
    return false;
  }
  const body = justification?.trim() ?? "";
  if (body.length < JUSTIFICATION_MIN) throw new JustificationRequiredError(identical.scores, identical.count);
  if (body.length > JUSTIFICATION_MAX) throw new EvaluationError(`La justification est limitée à ${JUSTIFICATION_MAX} caractères.`);

  const [existing] = await tx
    .select({ id: scoreJustifications.id })
    .from(scoreJustifications)
    .where(and(eq(scoreJustifications.jurorId, actor.id), eq(scoreJustifications.categoryId, category.id), eq(scoreJustifications.status, "pending")));
  let id: string;
  if (existing) {
    await tx
      .update(scoreJustifications)
      .set({ body, scores: identical.scores, nominationCount: identical.count, createdAt: new Date() })
      .where(eq(scoreJustifications.id, existing.id));
    id = existing.id;
  } else {
    const [row] = await tx
      .insert(scoreJustifications)
      .values({ campaignId, jurorId: actor.id, categoryId: category.id, body, scores: identical.scores, nominationCount: identical.count })
      .returning({ id: scoreJustifications.id });
    id = row.id;
  }
  await tx.insert(auditLogs).values({
    actorId: actor.id,
    action: "justification.submitted",
    entityType: "score_justification",
    entityId: id,
    metadata: { categoryId: category.id, nominations: identical.count },
    ip: meta.ip,
  });

  const [voter] = await tx.select({ name: users.name }).from(users).where(eq(users.id, actor.id));
  const reviewers = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.status, "active"), inArray(users.role, ["super_admin", "jury_president", "jury_honorary_president"]), sql`${users.id} <> ${actor.id}`));
  if (reviewers.length > 0) {
    await tx.insert(notifications).values(
      reviewers.map((r) => ({
        userId: r.id,
        type: "justification.submitted",
        title: `${voter?.name ?? "Un membre du jury"} a donné les mêmes notes à toute une catégorie.`,
        body: `Catégorie ${String(category.number).padStart(2, "0")} · justification à valider`,
        href: "/admin/justifications",
      })),
    );
  }
  return true;
}

/**
 * Prévient les autres membres actifs qu'un vote a eu lieu, sans jamais communiquer de note.
 * Direction du jury et administrateurs : qui, quelle nomination, quelle catégorie (lien vers le suivi).
 * Autres membres du jury : qui et dans quelle catégorie.
 */
async function notifyVoteCast(
  tx: AnyTx,
  actor: Actor,
  category: { number: number; name: string },
  nominationId: string,
  corrected: boolean,
) {
  const [voter] = await tx.select({ name: users.name }).from(users).where(eq(users.id, actor.id));
  const [nominee] = await tx
    .select({ name: nominees.displayName })
    .from(nominations)
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .where(eq(nominations.id, nominationId));
  const recipients = await tx
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(and(eq(users.status, "active"), sql`${users.id} <> ${actor.id}`));
  if (recipients.length === 0) return;

  const num = String(category.number).padStart(2, "0");
  const who = voter?.name ?? "Un membre du jury";
  await tx.insert(notifications).values(
    recipients.map((r) =>
      can(r.role, "progress.viewGlobal")
        ? {
            userId: r.id,
            type: "evaluation.cast",
            title: `${who} a soumis une évaluation${corrected ? " corrigée" : ""}.`,
            body: `${nominee?.name ?? "Nomination"} · catégorie ${num}`,
            href: `/admin/suivi/${category.number}`,
          }
        : {
            userId: r.id,
            type: "evaluation.cast",
            title: `${who} a voté${corrected ? " (évaluation corrigée)" : ""}.`,
            body: `Catégorie ${num} · ${category.name}`,
            href: null,
          },
    ),
  );
}

/** Progression d'une catégorie : évaluations attendues (affectations actives − récusations) et soumises. */
export async function categoryProgress(db: AnyDb | AnyTx, categoryId: string) {
  const [expected] = await db
    .select({ n: count() })
    .from(nominations)
    .innerJoin(juryAssignments, eq(juryAssignments.categoryId, nominations.categoryId))
    .innerJoin(users, and(eq(users.id, juryAssignments.userId), eq(users.status, "active"), inArray(users.role, [...VOTING_ROLES])))
    .leftJoin(
      juryRecusals,
      and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, juryAssignments.userId)),
    )
    .where(and(eq(nominations.categoryId, categoryId), sql`${juryRecusals.userId} is null`, activeNomination()));
  const [submitted] = await db
    .select({ n: count() })
    .from(evaluations)
    .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
    .where(and(eq(nominations.categoryId, categoryId), inArray(evaluations.status, [...SUBMITTED_STATUSES]), activeNomination()));
  return { expected: expected.n, submitted: submitted.n };
}

async function notifyIfCategoryCompleted(tx: AnyTx, category: { id: string; number: number; name: string }) {
  const { expected, submitted } = await categoryProgress(tx, category.id);
  if (expected === 0 || submitted !== expected) return false;

  // Annonce unique par catégorie ; aucune note n'est communiquée.
  const href = `/categories/${category.number}`;
  const [already] = await tx
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.type, "category.completed"), eq(notifications.href, href)));
  if (already.n > 0) return true;

  const recipients = await tx
    .select({ id: users.id })
    .from(users)
    .leftJoin(juryAssignments, and(eq(juryAssignments.userId, users.id), eq(juryAssignments.categoryId, category.id)))
    .where(
      and(
        eq(users.status, "active"),
        sql`(${users.role} in ('super_admin','admin') or ${juryAssignments.userId} is not null)`,
      ),
    );
  if (recipients.length > 0) {
    await tx.insert(notifications).values(
      recipients.map((r) => ({
        userId: r.id,
        type: "category.completed",
        title: `Catégorie ${String(category.number).padStart(2, "0")} terminée : tout le jury a voté.`,
        body: category.name,
        href,
      })),
    );
  }
  return true;
}

/* ───────────── Réouverture contrôlée ───────────── */

/** Réouverture par un Super Admin, motif obligatoire ; l'ancienne version est conservée. */
export async function reopenEvaluation(db: AnyDb, actor: Actor, evaluationId: string, reason: string, meta: RequestMeta) {
  if (!can(actor.role, "evaluations.reopen")) {
    throw new EvaluationError("Seuls le Super Admin et les présidentes du jury peuvent rouvrir une évaluation.");
  }
  const motive = reason.trim();
  if (motive.length < 10) throw new EvaluationError("Le motif de réouverture doit être explicite (10 caractères minimum).");

  await db.transaction(async (tx) => {
    const [ev] = await tx.select().from(evaluations).where(eq(evaluations.id, evaluationId)).for("update");
    if (!ev) throw new EvaluationError("Évaluation introuvable.");
    // Une présidente qui vote ne rouvre pas sa propre évaluation : une autre personne de la direction doit le faire.
    if (ev.jurorId === actor.id) throw new EvaluationError("Vous ne pouvez pas rouvrir votre propre évaluation.");
    if (!SUBMITTED_STATUSES.includes(ev.status as (typeof SUBMITTED_STATUSES)[number])) {
      throw new EvaluationError("Seule une évaluation soumise peut être rouverte.");
    }
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, ev.campaignId)).for("share");
    if (campaign.status !== "open") throw new EvaluationError("La campagne doit être ouverte pour permettre une correction.");

    const scores = await tx.select().from(evaluationScores).where(eq(evaluationScores.evaluationId, ev.id));
    await tx.insert(evaluationRevisions).values({
      evaluationId: ev.id,
      reason: motive,
      reopenedBy: actor.id,
      snapshot: {
        status: ev.status,
        totalScore: ev.totalScore,
        submittedAt: ev.submittedAt,
        comment: ev.comment,
        scores: scores.map((s) => ({ code: s.criterionCode, score: s.score, weighted: s.weightedScore })),
      },
    });
    await tx
      .update(evaluations)
      .set({ status: "reopened", totalScore: null, submittedAt: null })
      .where(eq(evaluations.id, ev.id));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "evaluation.reopened",
      entityType: "evaluation",
      entityId: ev.id,
      metadata: { reason: motive },
      ip: meta.ip,
    });
    await tx.insert(notifications).values({
      userId: ev.jurorId,
      type: "evaluation.reopened",
      title: "L'organisation a rouvert une de vos évaluations.",
      body: motive,
    });
  });
}

/* ───────────── Paramètres de campagne ───────────── */

/**
 * Transitions simples. Une fois le dépouillement autorisé, la notation ne peut plus être rouverte
 * (les notes individuelles ont pu être consultées). Validation et publication passent par results-service,
 * qui fige les résultats.
 */
const TRANSITIONS: Partial<Record<CampaignStatus, CampaignStatus[]>> = {
  preparation: ["open"],
  open: ["closed"],
  closed: ["open", "counting_authorized"],
};

export function allowedTransitions(status: CampaignStatus) {
  return TRANSITIONS[status] ?? [];
}

export async function setCampaignStatus(db: AnyDb, actor: Actor, campaignId: string, to: CampaignStatus, meta: RequestMeta) {
  if (!can(actor.role, "campaign.manage")) throw new EvaluationError("Accès refusé.");
  await db.transaction(async (tx) => {
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, campaignId)).for("update");
    if (!campaign) throw new EvaluationError("Campagne introuvable.");
    if (!allowedTransitions(campaign.status).includes(to)) {
      throw new EvaluationError("Ce changement de statut n'est pas autorisé.");
    }
    await tx.update(campaigns).set({ status: to }).where(eq(campaigns.id, campaignId));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "campaign.status_changed",
      entityType: "campaign",
      entityId: campaignId,
      metadata: { from: campaign.status, to },
      ip: meta.ip,
    });
  });
}

export const SPECIFIC_LABEL_MAX = 160;
export const SPECIFIC_DESCRIPTION_MAX = 600;

/** Critère spécifique d'une catégorie ; figé dès qu'une évaluation y a été soumise. */
export async function setSpecificCriterion(
  db: AnyDb,
  actor: Actor,
  categoryId: string,
  input: { label: string; description: string | null },
  meta: RequestMeta,
) {
  if (!can(actor.role, "campaign.manage")) throw new EvaluationError("Accès refusé.");
  const label = input.label.trim();
  const description = input.description?.trim() || null;
  if (label.length < 3 || label.length > SPECIFIC_LABEL_MAX) {
    throw new EvaluationError(`L'intitulé doit comporter entre 3 et ${SPECIFIC_LABEL_MAX} caractères.`);
  }
  if (description && description.length > SPECIFIC_DESCRIPTION_MAX) {
    throw new EvaluationError(`La description est limitée à ${SPECIFIC_DESCRIPTION_MAX} caractères.`);
  }

  await db.transaction(async (tx) => {
    const [category] = await tx.select().from(categories).where(eq(categories.id, categoryId)).for("update");
    if (!category) throw new EvaluationError("Catégorie introuvable.");
    const [used] = await tx
      .select({ n: count() })
      .from(evaluations)
      .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
      .where(and(eq(nominations.categoryId, categoryId), inArray(evaluations.status, [...SUBMITTED_STATUSES, "reopened"])));
    if (used.n > 0) {
      throw new EvaluationError("Des évaluations ont déjà été soumises dans cette catégorie : son critère est figé.");
    }
    await tx
      .update(categories)
      .set({ specificCriterionLabel: label, specificCriterionDescription: description })
      .where(eq(categories.id, categoryId));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "category.specific_criterion_set",
      entityType: "category",
      entityId: categoryId,
      metadata: { from: category.specificCriterionLabel, to: label },
      ip: meta.ip,
    });
  });
}

/**
 * « Catégorie suivante » pour un membre du jury : sa prochaine catégorie confiée (par numéro), et dedans
 * la première nomination qu'il lui reste à noter (sinon la page de la catégorie). Null s'il n'y en a plus.
 */
export type JurorCategoryStep = { number: number; name: string; group: CategoryGroup; href: string };

/** Ordre de passage d'un juré : famille par famille (Structure, Technique, Influence), puis par numéro. */
const stepOrder = (c: { number: number; group: CategoryGroup }) => CATEGORY_GROUPS.indexOf(c.group) * 100 + c.number;

/** Catégories confiées au juré, dans l'ordre de passage. */
async function assignedCategories(db: AnyDb, actor: Actor) {
  const rows = await db
    .select({ id: categories.id, number: categories.number, name: categories.name, family: categories.family })
    .from(juryAssignments)
    .innerJoin(categories, eq(categories.id, juryAssignments.categoryId))
    .where(and(eq(juryAssignments.userId, actor.id), inCurrentCampaign()));
  return rows.map((r) => ({ ...r, group: groupOf(r) })).sort((a, b) => stepOrder(a) - stepOrder(b));
}

/** Première nomination à noter de la catégorie qui suit `currentNumber` dans l'ordre de passage du juré. */
export async function nextCategoryHref(db: AnyDb, actor: Actor, currentNumber: number): Promise<JurorCategoryStep | null> {
  if (!isVotingRole(actor.role)) return null;
  const list = await assignedCategories(db, actor);
  const index = list.findIndex((c) => c.number === currentNumber);
  const next = index >= 0 ? list[index + 1] : list.find((c) => c.number > currentNumber);
  if (!next) return null;
  const [todo] = await db
    .select({ id: nominations.id })
    .from(nominations)
    .leftJoin(evaluations, and(eq(evaluations.nominationId, nominations.id), eq(evaluations.jurorId, actor.id)))
    .leftJoin(juryRecusals, and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, actor.id)))
    .where(
      and(
        eq(nominations.categoryId, next.id),
        activeNomination(),
        sql`${juryRecusals.userId} is null`,
        sql`(${evaluations.status} is null or ${evaluations.status} in ('draft', 'reopened'))`,
      ),
    )
    .orderBy(asc(nominations.position))
    .limit(1);
  return {
    number: next.number,
    name: next.name,
    group: next.group,
    href: todo ? `/categories/${next.number}/${todo.id}` : `/categories/${next.number}`,
  };
}

/** Où en est le juré dans une catégorie : nominations soumises sur celles qu'il doit noter (hors récusations). */
export async function jurorCategoryProgress(db: AnyDb, actor: Actor, categoryId: string) {
  const [row] = await db
    .select({
      total: sql<number>`count(*) filter (where ${juryRecusals.userId} is null)`.mapWith(Number),
      done: sql<number>`count(*) filter (where ${juryRecusals.userId} is null and ${evaluations.status} in ('submitted','resubmitted'))`.mapWith(Number),
    })
    .from(nominations)
    .leftJoin(evaluations, and(eq(evaluations.nominationId, nominations.id), eq(evaluations.jurorId, actor.id)))
    .leftJoin(juryRecusals, and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, actor.id)))
    .where(and(eq(nominations.categoryId, categoryId), activeNomination()));
  return { done: row?.done ?? 0, total: row?.total ?? 0 };
}

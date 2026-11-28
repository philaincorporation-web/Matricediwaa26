/**
 * Règles métier de la notation — sans dépendance à Next.js (testées sur PGlite).
 * Toutes les vérifications d'accès sont refaites ici, côté serveur, à chaque appel :
 * l'interface ne fait qu'afficher ce que ces fonctions autorisent.
 */
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { can } from "./auth/permissions";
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
  nominations,
  nominees,
  nomineeLinks,
  notifications,
  users,
  type UserRole,
} from "./db/schema";
import type { AnyDb, AnyTx } from "./db/types";
import { computeEvaluation, isValidScore, type Scores } from "./scoring/compute";
import { CRITERION_CODES, type Criterion, type CriterionCode } from "./scoring/matrix";

export class EvaluationError extends Error {}

export type Actor = { id: string; role: UserRole };
export type RequestMeta = { ip: string | null };

const SUBMITTED_STATUSES = ["submitted", "resubmitted"] as const;
export const COMMENT_MAX = 2000;

type CampaignStatus = (typeof campaigns.$inferSelect)["status"];

/* ───────────── Matrice de la campagne ───────────── */

/** Critères figés avec la campagne ; le 5ᵉ prend l'intitulé spécifique de la catégorie. */
export async function loadCriteria(
  db: AnyDb | AnyTx,
  campaignId: string,
  category: { specificCriterionLabel: string | null; specificCriterionDescription: string | null },
): Promise<Criterion[]> {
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
    return {
      code: r.code as CriterionCode,
      weight: r.weight,
      label: isSpecific && category.specificCriterionLabel ? category.specificCriterionLabel : r.label,
      description:
        isSpecific && category.specificCriterionLabel
          ? (category.specificCriterionDescription ?? "Critère spécifique à la catégorie.")
          : r.description,
    };
  });
}

/* ───────────── Contexte d'une nomination ───────────── */

export type EvaluationAccess =
  | { canEvaluate: true }
  | { canEvaluate: false; reason: "not_juror" | "campaign_not_open" | "missing_specific" | "recused" | "outside_window" };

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
      category: categories,
      campaign: campaigns,
      nominee: nominees,
    })
    .from(nominations)
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .innerJoin(campaigns, eq(campaigns.id, categories.campaignId))
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .where(and(eq(nominations.id, nominationId), eq(categories.number, categoryNumber)))
    .limit(1);
  if (!row) return null;

  const isJuror = actor.role === "juror";
  if (isJuror && !(await isAssigned(db, actor.id, row.category.id))) return null;

  const [links, otherCategories, siblings, criteria] = await Promise.all([
    db.select().from(nomineeLinks).where(eq(nomineeLinks.nomineeId, row.nominee.id)),
    db
      .select({ number: categories.number, name: categories.name })
      .from(nominations)
      .innerJoin(categories, eq(categories.id, nominations.categoryId))
      .where(and(eq(nominations.nomineeId, row.nominee.id), sql`${nominations.id} <> ${nominationId}`))
      .orderBy(asc(categories.number)),
    db
      .select({ id: nominations.id, name: nominees.displayName })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .where(eq(nominations.categoryId, row.category.id))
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
    category: row.category,
    campaign: row.campaign,
    nominee: row.nominee,
    links,
    otherCategories,
    criteria,
    evaluation,
    scores,
    access: evaluationAccess(actor, row.campaign, row.category, recused),
    previous: index > 0 ? siblings[index - 1] : null,
    next: index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : null,
    position: { index: index + 1, total: siblings.length },
  };
}

function evaluationAccess(
  actor: Actor,
  campaign: { status: CampaignStatus; opensAt: Date | null; closesAt: Date | null },
  category: { specificCriterionLabel: string | null },
  recused: boolean,
  now = new Date(),
): EvaluationAccess {
  if (!can(actor.role, "evaluations.submit")) return { canEvaluate: false, reason: "not_juror" };
  if (recused) return { canEvaluate: false, reason: "recused" };
  if (campaign.status !== "open") return { canEvaluate: false, reason: "campaign_not_open" };
  if ((campaign.opensAt && now < campaign.opensAt) || (campaign.closesAt && now > campaign.closesAt)) {
    return { canEvaluate: false, reason: "outside_window" };
  }
  if (!category.specificCriterionLabel) return { canEvaluate: false, reason: "missing_specific" };
  return { canEvaluate: true };
}

const ACCESS_MESSAGES: Record<Exclude<EvaluationAccess, { canEvaluate: true }>["reason"], string> = {
  not_juror: "La saisie des notes est réservée aux membres du jury.",
  recused: "Vous vous êtes récusé(e) pour cette nomination.",
  campaign_not_open: "La notation n'est pas ouverte.",
  outside_window: "La période de notation est terminée ou n'a pas commencé.",
  missing_specific: "Le critère spécifique de cette catégorie n'a pas encore été défini par l'organisation.",
};

export function accessMessage(access: EvaluationAccess) {
  return access.canEvaluate ? null : ACCESS_MESSAGES[access.reason];
}

async function isAssigned(db: AnyDb | AnyTx, userId: string, categoryId: string) {
  const [a] = await db
    .select({ u: juryAssignments.userId })
    .from(juryAssignments)
    .where(and(eq(juryAssignments.userId, userId), eq(juryAssignments.categoryId, categoryId)));
  return Boolean(a);
}

/* ───────────── Saisie : brouillon et soumission ───────────── */

export type SaveInput = {
  nominationId: string;
  scores: Record<string, unknown>;
  comment: string | null;
  mode: "draft" | "submit";
};

export type SaveResult = {
  status: "draft" | "submitted" | "resubmitted" | "reopened";
  total: number;
  complete: boolean;
  /** Vrai si la soumission avait déjà eu lieu (double clic, deux onglets) : rien n'a été modifié. */
  alreadySubmitted?: boolean;
  categoryCompleted?: boolean;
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
      .where(eq(nominations.id, input.nominationId));
    if (!ctx || !(await isAssigned(tx, actor.id, ctx.category.id))) {
      throw new EvaluationError("Nomination introuvable.");
    }
    const [recusal] = await tx
      .select({ u: juryRecusals.userId })
      .from(juryRecusals)
      .where(and(eq(juryRecusals.userId, actor.id), eq(juryRecusals.nominationId, input.nominationId)));
    const access = evaluationAccess(actor, ctx.campaign, ctx.category, Boolean(recusal));
    if (!access.canEvaluate) throw new EvaluationError(ACCESS_MESSAGES[access.reason]);

    const criteria = await loadCriteria(tx, ctx.campaign.id, ctx.category);
    const result = computeEvaluation(scores, criteria);
    if (input.mode === "submit" && !result.complete) {
      throw new EvaluationError("Les cinq critères doivent être notés avant la soumission.");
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
    if (submitting) {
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
      categoryCompleted = await notifyIfCategoryCompleted(tx, ctx.category);
    }

    return { status: newStatus, total: result.total, complete: result.complete, categoryCompleted };
  });
}

/** Progression d'une catégorie : évaluations attendues (affectations actives − récusations) et soumises. */
export async function categoryProgress(db: AnyDb | AnyTx, categoryId: string) {
  const [expected] = await db
    .select({ n: count() })
    .from(nominations)
    .innerJoin(juryAssignments, eq(juryAssignments.categoryId, nominations.categoryId))
    .innerJoin(users, and(eq(users.id, juryAssignments.userId), eq(users.status, "active"), eq(users.role, "juror")))
    .leftJoin(
      juryRecusals,
      and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, juryAssignments.userId)),
    )
    .where(and(eq(nominations.categoryId, categoryId), sql`${juryRecusals.userId} is null`));
  const [submitted] = await db
    .select({ n: count() })
    .from(evaluations)
    .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
    .where(and(eq(nominations.categoryId, categoryId), inArray(evaluations.status, [...SUBMITTED_STATUSES])));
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
        title: `La catégorie ${String(category.number).padStart(2, "0")} est entièrement traitée.`,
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
  if (actor.role !== "super_admin") throw new EvaluationError("Seul un Super Admin peut rouvrir une évaluation.");
  const motive = reason.trim();
  if (motive.length < 10) throw new EvaluationError("Le motif de réouverture doit être explicite (10 caractères minimum).");

  await db.transaction(async (tx) => {
    const [ev] = await tx.select().from(evaluations).where(eq(evaluations.id, evaluationId)).for("update");
    if (!ev) throw new EvaluationError("Évaluation introuvable.");
    if (!SUBMITTED_STATUSES.includes(ev.status as (typeof SUBMITTED_STATUSES)[number])) {
      throw new EvaluationError("Seule une évaluation soumise peut être rouverte.");
    }
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, ev.campaignId));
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
      title: "Une de vos évaluations a été rouverte pour correction.",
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

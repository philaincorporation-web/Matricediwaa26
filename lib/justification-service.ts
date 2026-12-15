/**
 * Validation des justifications « mêmes notes à toutes les nominées d'une catégorie » —
 * Super Admins et présidentes, sans dépendance à Next.js (testé sur PGlite).
 *
 * Validée : les votes de la catégorie comptent. Refusée : ils sont rouverts (ancienne version conservée)
 * et le membre doit les corriger ; le motif du refus lui est transmis.
 */
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { can } from "./auth/permissions";
import {
  auditLogs,
  campaigns,
  categories,
  evaluationRevisions,
  evaluationScores,
  evaluations,
  nominations,
  notifications,
  scoreJustifications,
  users,
} from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor, RequestMeta } from "./evaluation-service";
import type { ScoreSet } from "./voting-rules";

export class JustificationError extends Error {}

export const REVIEW_NOTE_MIN = 10;
export const REVIEW_NOTE_MAX = 1000;

const reviewer = alias(users, "reviewer");

export async function listJustifications(db: AnyDb, actor: Actor) {
  if (!can(actor.role, "justifications.review")) throw new JustificationError("Accès refusé.");
  const rows = await db
    .select({
      id: scoreJustifications.id,
      jurorId: scoreJustifications.jurorId,
      juror: users.name,
      categoryNumber: categories.number,
      categoryName: categories.name,
      family: categories.family,
      specificLabel: categories.specificCriterionLabel,
      body: scoreJustifications.body,
      scores: scoreJustifications.scores,
      nominationCount: scoreJustifications.nominationCount,
      status: scoreJustifications.status,
      reviewNote: scoreJustifications.reviewNote,
      reviewedAt: scoreJustifications.reviewedAt,
      reviewer: reviewer.name,
      createdAt: scoreJustifications.createdAt,
    })
    .from(scoreJustifications)
    .innerJoin(users, eq(users.id, scoreJustifications.jurorId))
    .innerJoin(categories, eq(categories.id, scoreJustifications.categoryId))
    .leftJoin(reviewer, eq(reviewer.id, scoreJustifications.reviewedBy))
    .orderBy(asc(sql`${scoreJustifications.status} <> 'pending'`), desc(scoreJustifications.createdAt));
  return rows.map((r) => ({
    ...r,
    scores: r.scores as ScoreSet,
    /** Une présidente ne statue pas sur sa propre justification. */
    canReview: r.status === "pending" && r.jurorId !== actor.id,
  }));
}

export async function countPendingJustifications(db: AnyDb) {
  const [row] = await db
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(scoreJustifications)
    .where(eq(scoreJustifications.status, "pending"));
  return row?.n ?? 0;
}

export async function reviewJustification(
  db: AnyDb,
  actor: Actor,
  input: { id: string; decision: "approved" | "rejected"; note: string | null },
  meta: RequestMeta,
) {
  if (!can(actor.role, "justifications.review")) throw new JustificationError("Accès refusé.");
  const note = input.note?.trim() || null;
  if (input.decision === "rejected" && (!note || note.length < REVIEW_NOTE_MIN)) {
    throw new JustificationError(`Expliquez le refus au membre du jury (${REVIEW_NOTE_MIN} caractères minimum).`);
  }
  if (note && note.length > REVIEW_NOTE_MAX) throw new JustificationError(`Le message est limité à ${REVIEW_NOTE_MAX} caractères.`);

  return db.transaction(async (tx) => {
    const [j] = await tx.select().from(scoreJustifications).where(eq(scoreJustifications.id, input.id)).for("update");
    if (!j) throw new JustificationError("Justification introuvable.");
    if (j.status !== "pending") throw new JustificationError("Cette justification a déjà été traitée.");
    if (j.jurorId === actor.id) throw new JustificationError("Vous ne pouvez pas valider votre propre justification.");
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, j.campaignId)).for("share");
    if (input.decision === "rejected" && campaign.status !== "open") {
      throw new JustificationError("La notation doit être ouverte pour que le membre puisse corriger ses notes.");
    }
    if (campaign.status === "results_validated" || campaign.status === "results_published") {
      throw new JustificationError("Les résultats sont validés : plus aucune décision n'est possible.");
    }
    const [category] = await tx.select({ number: categories.number, name: categories.name }).from(categories).where(eq(categories.id, j.categoryId));

    await tx
      .update(scoreJustifications)
      .set({ status: input.decision, reviewedBy: actor.id, reviewedAt: new Date(), reviewNote: note })
      .where(eq(scoreJustifications.id, j.id));

    let reopened = 0;
    let firstNomination: string | null = null;
    if (input.decision === "rejected") {
      // Toutes les évaluations soumises du membre dans la catégorie sont rouvertes, l'ancienne version conservée.
      const evs = await tx
        .select({ ev: evaluations, position: nominations.position })
        .from(evaluations)
        .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
        .where(
          and(
            eq(evaluations.jurorId, j.jurorId),
            eq(evaluations.campaignId, j.campaignId),
            eq(nominations.categoryId, j.categoryId),
            inArray(evaluations.status, ["submitted", "resubmitted"]),
          ),
        )
        .orderBy(asc(nominations.position))
        .for("update", { of: evaluations });
      const reason = `Justification refusée : ${note}`;
      for (const { ev } of evs) {
        const scores = await tx.select().from(evaluationScores).where(eq(evaluationScores.evaluationId, ev.id));
        await tx.insert(evaluationRevisions).values({
          evaluationId: ev.id,
          reason,
          reopenedBy: actor.id,
          snapshot: {
            status: ev.status,
            totalScore: ev.totalScore,
            submittedAt: ev.submittedAt,
            comment: ev.comment,
            scores: scores.map((s) => ({ code: s.criterionCode, score: s.score, weighted: s.weightedScore })),
          },
        });
        await tx.update(evaluations).set({ status: "reopened", totalScore: null, submittedAt: null }).where(eq(evaluations.id, ev.id));
      }
      reopened = evs.length;
      firstNomination = evs[0]?.ev.nominationId ?? null;
    }

    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: input.decision === "approved" ? "justification.approved" : "justification.rejected",
      entityType: "score_justification",
      entityId: j.id,
      metadata: { jurorId: j.jurorId, categoryId: j.categoryId, reopened, note },
      ip: meta.ip,
    });
    const num = String(category?.number ?? 0).padStart(2, "0");
    await tx.insert(notifications).values({
      userId: j.jurorId,
      type: input.decision === "approved" ? "justification.approved" : "justification.rejected",
      title:
        input.decision === "approved"
          ? `Votre justification pour la catégorie ${num} est acceptée : vos votes comptent.`
          : `Votre justification pour la catégorie ${num} n'est pas acceptée : vos notes sont à revoir.`,
      body: note,
      href: input.decision === "rejected" && firstNomination ? `/categories/${category!.number}/${firstNomination}` : `/categories/${category?.number ?? ""}`,
    });
    return { reopened };
  });
}

/** Justifications en attente du membre (pour lui signaler que ses votes ne comptent pas encore). */
export async function ownPendingJustification(db: AnyDb, userId: string, categoryId: string) {
  const [row] = await db
    .select({ id: scoreJustifications.id, createdAt: scoreJustifications.createdAt })
    .from(scoreJustifications)
    .where(and(eq(scoreJustifications.jurorId, userId), eq(scoreJustifications.categoryId, categoryId), eq(scoreJustifications.status, "pending")));
  return row ?? null;
}

/**
 * Réinitialisation de tous les votes (phase de test) — Super Admin uniquement. Sans dépendance à Next.js.
 *
 * Efface : évaluations (notes, brouillons, versions corrigées), résultats figés, notifications liées aux votes.
 * Conserve : comptes, affectations, récusations, dossiers, consultations, critères, et le journal d'activité
 * (en ajout seul : la réinitialisation y est elle-même tracée avec son motif et les volumes effacés).
 */
import { matchesConfirmWord } from "./confirm-word";
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { can } from "./auth/permissions";
import { auditLogs, campaignResults, campaigns, evaluations, notifications, scoreJustifications, users } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor, RequestMeta } from "./evaluation-service";

export class ResetError extends Error {}

export const RESET_CONFIRM_WORD = "REINITIALISER";

/** Notifications qui ne décrivent que des votes effacés. */
const VOTE_NOTIFICATION_TYPES = [
  "evaluation.submitted",
  "evaluation.cast",
  "evaluation.reopened",
  "category.completed",
  "results.published",
  "justification.submitted",
  "justification.approved",
  "justification.rejected",
];

export async function votesSummary(db: AnyDb, actor: Actor) {
  if (!can(actor.role, "votes.reset")) throw new ResetError("Accès refusé.");
  const [campaign] = await db.select().from(campaigns).orderBy(desc(campaigns.year)).limit(1);
  if (!campaign) return null;
  const rows = await db
    .select({ status: evaluations.status, n: count() })
    .from(evaluations)
    .where(eq(evaluations.campaignId, campaign.id))
    .groupBy(evaluations.status);
  const by = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  return {
    campaignStatus: campaign.status,
    submitted: (by.submitted ?? 0) + (by.resubmitted ?? 0),
    drafts: (by.draft ?? 0) + (by.reopened ?? 0),
    total: rows.reduce((s, r) => s + r.n, 0),
  };
}

export async function resetAllVotes(
  db: AnyDb,
  actor: Actor,
  input: { reason: string; confirmation: string },
  meta: RequestMeta,
) {
  if (!can(actor.role, "votes.reset")) throw new ResetError("Seul un Super Admin peut réinitialiser les votes.");
  const reason = input.reason.trim();
  if (reason.length < 10) throw new ResetError("Le motif doit être explicite (10 caractères minimum).");
  if (!matchesConfirmWord(input.confirmation, RESET_CONFIRM_WORD)) {
    throw new ResetError(`Saisissez ${RESET_CONFIRM_WORD} pour confirmer.`);
  }

  return db.transaction(async (tx) => {
    const [campaign] = await tx.select().from(campaigns).orderBy(desc(campaigns.year)).limit(1).for("update");
    if (!campaign) throw new ResetError("Campagne introuvable.");

    const deletedResults = await tx
      .delete(campaignResults)
      .where(eq(campaignResults.campaignId, campaign.id))
      .returning({ id: campaignResults.nominationId });
    await tx.delete(scoreJustifications).where(eq(scoreJustifications.campaignId, campaign.id));
    // Les notes, versions corrigées et brouillons partent avec les évaluations (suppression en cascade).
    const deleted = await tx
      .delete(evaluations)
      .where(eq(evaluations.campaignId, campaign.id))
      .returning({ status: evaluations.status });
    const deletedNotifications = await tx
      .delete(notifications)
      .where(inArray(notifications.type, VOTE_NOTIFICATION_TYPES))
      .returning({ id: notifications.id });

    // Une campagne déjà clôturée ou dépouillée repart « en préparation » ; ouverte, elle le reste.
    const restart = !["preparation", "open"].includes(campaign.status);
    if (restart) {
      await tx
        .update(campaigns)
        .set({
          status: "preparation",
          resultsFingerprint: null,
          resultsValidatedAt: null,
          resultsValidatedBy: null,
          resultsPublishedAt: null,
        })
        .where(eq(campaigns.id, campaign.id));
    }

    const summary = {
      evaluations: deleted.length,
      submitted: deleted.filter((e) => e.status === "submitted" || e.status === "resubmitted").length,
      results: deletedResults.length,
      notifications: deletedNotifications.length,
      previousStatus: campaign.status,
      newStatus: restart ? "preparation" : campaign.status,
    };
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "votes.reset",
      entityType: "campaign",
      entityId: campaign.id,
      metadata: { reason, ...summary },
      ip: meta.ip,
    });

    const everyone = await tx.select({ id: users.id }).from(users).where(and(eq(users.status, "active")));
    if (everyone.length > 0) {
      await tx.insert(notifications).values(
        everyone.map((u) => ({
          userId: u.id,
          type: "votes.reset",
          title: "L'organisation a remis les votes à zéro.",
          body: `Motif : ${reason}`,
          href: "/tableau-de-bord",
        })),
      );
    }
    return summary;
  });
}

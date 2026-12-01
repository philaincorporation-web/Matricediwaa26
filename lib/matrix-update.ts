/**
 * Passage à la grille par famille (DIWA-2026-v2) : les notes de 1 à 5 de chaque évaluation sont conservées,
 * seuls les points pondérés et le total sont recalculés avec la pondération de la famille de la catégorie.
 * Sans effet si les résultats sont déjà validés. Sans dépendance à Next.js.
 */
import { and, eq, inArray } from "drizzle-orm";
import { auditLogs, campaigns, categories, evaluationScores, evaluations, nominations } from "./db/schema";
import type { AnyDb } from "./db/types";
import { FROZEN_STATUSES } from "./results-freeze";
import { computeEvaluation, type Scores } from "./scoring/compute";
import { CRITERION_CODES, criteriaForGroup, groupOf, MATRIX_VERSION } from "./scoring/matrix";

export type MatrixUpdateReport = { evaluations: number; changed: number; dryRun: boolean };

export async function applyFamilyMatrix(db: AnyDb, campaignId: string, opts: { dryRun?: boolean } = {}): Promise<MatrixUpdateReport> {
  return db.transaction(async (tx) => {
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.id, campaignId)).for("update");
    if (!campaign) throw new Error("Campagne introuvable.");
    if (FROZEN_STATUSES.includes(campaign.status)) throw new Error("Résultats validés : la grille ne peut plus changer.");

    const evs = await tx
      .select({ id: evaluations.id, total: evaluations.totalScore, status: evaluations.status, category: categories })
      .from(evaluations)
      .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
      .innerJoin(categories, eq(categories.id, nominations.categoryId))
      .where(eq(evaluations.campaignId, campaignId));
    const scores = evs.length
      ? await tx.select().from(evaluationScores).where(inArray(evaluationScores.evaluationId, evs.map((e) => e.id)))
      : [];

    let changed = 0;
    for (const ev of evs) {
      const criteria = criteriaForGroup(groupOf(ev.category));
      const mine = scores.filter((s) => s.evaluationId === ev.id && (CRITERION_CODES as readonly string[]).includes(s.criterionCode));
      const input: Scores = Object.fromEntries(mine.map((s) => [s.criterionCode, s.score]));
      const result = computeEvaluation(input, criteria);
      const round4 = (n: number) => Math.round(n * 10_000) / 10_000;
      let touched = false;
      for (const line of result.lines) {
        const before = mine.find((s) => s.criterionCode === line.code)!;
        if (Math.abs(Number(before.weightedScore) - line.weighted) > 0.00005) {
          touched = true;
          if (!opts.dryRun) {
            await tx
              .update(evaluationScores)
              .set({ weightedScore: round4(line.weighted) })
              .where(and(eq(evaluationScores.evaluationId, ev.id), eq(evaluationScores.criterionCode, line.code)));
          }
        }
      }
      // Le total officiel n'existe que pour une évaluation complète et soumise (sinon il reste vide).
      const newTotal = ev.total === null ? null : round4(result.total);
      if (newTotal !== null && Math.abs(Number(ev.total) - newTotal) > 0.00005) {
        touched = true;
        if (!opts.dryRun) await tx.update(evaluations).set({ totalScore: newTotal }).where(eq(evaluations.id, ev.id));
      }
      if (touched) changed++;
    }

    if (!opts.dryRun) {
      await tx.update(campaigns).set({ matrixVersion: MATRIX_VERSION }).where(eq(campaigns.id, campaignId));
      await tx.insert(auditLogs).values({
        actorId: null,
        action: "matrix.updated",
        entityType: "campaign",
        entityId: campaignId,
        metadata: { version: MATRIX_VERSION, evaluations: evs.length, changed },
        ip: null,
      });
    }
    return { evaluations: evs.length, changed, dryRun: Boolean(opts.dryRun) };
  });
}

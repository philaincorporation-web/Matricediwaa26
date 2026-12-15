"use server";

import { schedulePushDispatch } from "@/lib/push";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { EvaluationError, JustificationRequiredError, saveEvaluation } from "@/lib/evaluation-service";
import { declareRecusal, RecusalError } from "@/lib/recusal-service";
import { getRequestMeta } from "@/lib/request-meta";
import { CRITERION_CODES } from "@/lib/scoring/matrix";

export type EvaluationFormState =
  | {
      error?: string;
      saved?: "draft" | "submitted";
      alreadySubmitted?: boolean;
      categoryCompleted?: boolean;
      /** Mêmes notes à toutes les nominées : la soumission attend une justification. */
      needsJustification?: { scores: Record<string, number>; count: number };
      justificationPending?: boolean;
      at?: number;
    }
  | undefined;

export async function saveEvaluationAction(_prev: EvaluationFormState, formData: FormData): Promise<EvaluationFormState> {
  // L'utilisateur est relu depuis la session : rien de ce qu'envoie le navigateur ne désigne le juré.
  const user = await requireUser();
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  if (!nominationId.success) return { error: "Nomination invalide." };

  const mode = formData.get("intent") === "submit" ? "submit" : "draft";
  const scores = Object.fromEntries(CRITERION_CODES.map((code) => [code, formData.get(`score_${code}`)]));
  const comment = formData.get("comment");
  const justification = formData.get("justification");

  try {
    const result = await saveEvaluation(
      db,
      user,
      {
        nominationId: nominationId.data,
        scores,
        comment: typeof comment === "string" ? comment : null,
        mode,
        justification: typeof justification === "string" ? justification : null,
      },
      await getRequestMeta(),
    );
    refresh();
    return {
      saved: mode === "submit" ? "submitted" : "draft",
      alreadySubmitted: result.alreadySubmitted,
      categoryCompleted: result.categoryCompleted,
      justificationPending: result.justificationPending,
      at: Date.now(),
    };
  } catch (e) {
    if (e instanceof JustificationRequiredError) {
      return { error: e.message, needsJustification: { scores: e.scores as Record<string, number>, count: e.count }, at: Date.now() };
    }
    if (e instanceof EvaluationError) return { error: e.message, at: Date.now() };
    throw e;
  }
}

export type RecusalFormState = { error?: string; ok?: boolean; draftDiscarded?: boolean; at?: number } | undefined;

/** Déclaration d'un conflit d'intérêts par le juré lui-même (le juré est lu depuis la session). */
export async function declareRecusalAction(_prev: RecusalFormState, formData: FormData): Promise<RecusalFormState> {
  const user = await requireUser();
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  if (!nominationId.success) return { error: "Nomination invalide.", at: Date.now() };
  try {
    const r = await declareRecusal(
      db,
      user,
      { nominationId: nominationId.data, reason: String(formData.get("reason") ?? "") },
      await getRequestMeta(),
    );
    refresh();
    return { ok: true, draftDiscarded: r.draftDiscarded, at: Date.now() };
  } catch (e) {
    if (e instanceof RecusalError) return { error: e.message, at: Date.now() };
    throw e;
  }
}

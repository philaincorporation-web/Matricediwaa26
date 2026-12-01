"use server";

import { schedulePushDispatch } from "@/lib/push";
import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { EvaluationError, reopenEvaluation } from "@/lib/evaluation-service";
import { AssignmentError, setCategoryAssignments } from "@/lib/tracking-service";
import { declareRecusal, liftRecusal, RecusalError } from "@/lib/recusal-service";
import { getRequestMeta } from "@/lib/request-meta";

export type ReopenState = { error?: string; ok?: boolean; at?: number } | undefined;

export async function reopenAction(_prev: ReopenState, formData: FormData): Promise<ReopenState> {
  // Le rôle Super Admin est revérifié dans reopenEvaluation, depuis la session.
  const user = await requireUser();
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  const evaluationId = z.uuid().safeParse(formData.get("evaluationId"));
  if (!evaluationId.success) return { error: "Évaluation invalide.", at: Date.now() };
  try {
    await reopenEvaluation(db, user, evaluationId.data, String(formData.get("reason") ?? ""), await getRequestMeta());
  } catch (e) {
    if (e instanceof EvaluationError) return { error: e.message, at: Date.now() };
    throw e;
  }
  refresh();
  return { ok: true, at: Date.now() };
}

export type AssignState = { error?: string; ok?: string; at?: number } | undefined;

export async function assignAction(_prev: AssignState, formData: FormData): Promise<AssignState> {
  const user = await requireUser();
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  const categoryId = z.uuid().safeParse(formData.get("categoryId"));
  const jurorIds = z.array(z.uuid()).safeParse(formData.getAll("jurorIds"));
  if (!categoryId.success || !jurorIds.success) return { error: "Demande invalide.", at: Date.now() };
  try {
    const r = await setCategoryAssignments(db, user, categoryId.data, jurorIds.data, await getRequestMeta());
    refresh();
    return {
      ok: r.added + r.removed === 0 ? "Aucun changement." : `Affectations mises à jour (${r.added} ajout(s), ${r.removed} retrait(s)).`,
      at: Date.now(),
    };
  } catch (e) {
    if (e instanceof AssignmentError) return { error: e.message, at: Date.now() };
    throw e;
  }
}

export type RecusalAdminState = { error?: string; ok?: string; at?: number } | undefined;

/** Déclaration (pour un juré) ou levée d'une récusation par un Super Admin ; le rôle est revérifié dans le service. */
export async function manageRecusalAction(_prev: RecusalAdminState, formData: FormData): Promise<RecusalAdminState> {
  const user = await requireUser();
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  const jurorId = z.uuid().safeParse(formData.get("jurorId"));
  if (!nominationId.success || !jurorId.success) return { error: "Demande invalide.", at: Date.now() };
  const meta = await getRequestMeta();
  try {
    if (formData.get("intent") === "lift") {
      await liftRecusal(db, user, { nominationId: nominationId.data, jurorId: jurorId.data }, meta);
      refresh();
      return { ok: "Récusation levée. Le juré a été notifié.", at: Date.now() };
    }
    const r = await declareRecusal(
      db,
      user,
      { nominationId: nominationId.data, jurorId: jurorId.data, reason: String(formData.get("reason") ?? "") },
      meta,
    );
    refresh();
    return {
      ok: `Récusation enregistrée${r.draftDiscarded ? " (le brouillon du juré a été supprimé)" : ""}. Le juré a été notifié.`,
      at: Date.now(),
    };
  } catch (e) {
    if (e instanceof RecusalError) return { error: e.message, at: Date.now() };
    throw e;
  }
}

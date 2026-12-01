"use server";

import { schedulePushDispatch } from "@/lib/push";
import { refresh } from "next/cache";
import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/auth/session";
import { resetAllVotes, ResetError } from "@/lib/reset-service";
import { db } from "@/lib/db";
import { campaignStatus } from "@/lib/db/schema";
import { EvaluationError, setCampaignStatus, setSpecificCriterion } from "@/lib/evaluation-service";
import { getRequestMeta } from "@/lib/request-meta";

export type CampaignFormState = { error?: string; ok?: boolean; at?: number } | undefined;

export async function changeCampaignStatus(_prev: CampaignFormState, formData: FormData): Promise<CampaignFormState> {
  const actor = await requirePermission("campaign.manage");
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  const campaignId = z.uuid().safeParse(formData.get("campaignId"));
  const to = z.enum(campaignStatus.enumValues).safeParse(formData.get("to"));
  if (!campaignId.success || !to.success) return { error: "Demande invalide." };
  try {
    await setCampaignStatus(db, actor, campaignId.data, to.data, await getRequestMeta());
  } catch (e) {
    if (e instanceof EvaluationError) return { error: e.message, at: Date.now() };
    throw e;
  }
  refresh();
  return { ok: true, at: Date.now() };
}

export async function saveSpecificCriterion(_prev: CampaignFormState, formData: FormData): Promise<CampaignFormState> {
  const actor = await requirePermission("campaign.manage");
  const categoryId = z.uuid().safeParse(formData.get("categoryId"));
  if (!categoryId.success) return { error: "Catégorie invalide." };
  const label = String(formData.get("label") ?? "");
  const description = String(formData.get("description") ?? "");
  try {
    await setSpecificCriterion(db, actor, categoryId.data, { label, description }, await getRequestMeta());
  } catch (e) {
    if (e instanceof EvaluationError) return { error: e.message, at: Date.now() };
    throw e;
  }
  refresh();
  return { ok: true, at: Date.now() };
}

export type ResetState = { error?: string; ok?: string; at?: number } | undefined;

/** Réinitialisation de tous les votes : le droit (Super Admin) est revérifié dans le service. */
export async function resetVotesAction(_prev: ResetState, formData: FormData): Promise<ResetState> {
  const actor = await requireUser();
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  try {
    const r = await resetAllVotes(
      db,
      actor,
      { reason: String(formData.get("reason") ?? ""), confirmation: String(formData.get("confirmation") ?? "") },
      await getRequestMeta(),
    );
    refresh();
    return {
      ok: `${r.evaluations} évaluation(s) effacée(s), dont ${r.submitted} soumise(s).${
        r.previousStatus !== r.newStatus ? " La campagne est repassée « en préparation »." : ""
      } Tous les membres ont été notifiés.`,
      at: Date.now(),
    };
  } catch (e) {
    if (e instanceof ResetError) return { error: e.message, at: Date.now() };
    throw e;
  }
}

"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { campaignStatus } from "@/lib/db/schema";
import { EvaluationError, setCampaignStatus, setSpecificCriterion } from "@/lib/evaluation-service";
import { getRequestMeta } from "@/lib/request-meta";

export type CampaignFormState = { error?: string; ok?: boolean; at?: number } | undefined;

export async function changeCampaignStatus(_prev: CampaignFormState, formData: FormData): Promise<CampaignFormState> {
  const actor = await requirePermission("campaign.manage");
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

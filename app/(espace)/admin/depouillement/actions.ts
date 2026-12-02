"use server";

import { schedulePushDispatch } from "@/lib/push";
import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { EvaluationError, setCampaignStatus } from "@/lib/evaluation-service";
import { getRequestMeta } from "@/lib/request-meta";
import { publishResults, ResultsError, revokeValidation, setQuorum, validateResults } from "@/lib/results-service";
import { matchesConfirmWord } from "@/lib/confirm-word";
import { CONFIRM_WORDS } from "./confirm-words";

export type CountingState = { error?: string; ok?: string; at?: number } | undefined;

function typed(formData: FormData, word: string) {
  return matchesConfirmWord(formData.get("confirmation"), word);
}

async function run(fn: () => Promise<unknown>, ok: string): Promise<CountingState> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ResultsError || e instanceof EvaluationError) return { error: e.message, at: Date.now() };
    throw e;
  }
  refresh();
  return { ok, at: Date.now() };
}

export async function countingAction(_prev: CountingState, formData: FormData): Promise<CountingState> {
  // Le rôle est revérifié dans chaque fonction du service, à partir de la session.
  const user = await requireUser();
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  const meta = await getRequestMeta();
  const intent = formData.get("intent");

  switch (intent) {
    case "authorize": {
      if (!typed(formData, CONFIRM_WORDS.authorize)) return { error: `Saisissez ${CONFIRM_WORDS.authorize} pour confirmer.`, at: Date.now() };
      const campaignId = String(formData.get("campaignId") ?? "");
      return run(() => setCampaignStatus(db, user, campaignId, "counting_authorized", meta), "Dépouillement autorisé.");
    }
    case "quorum": {
      const raw = String(formData.get("quorum") ?? "").trim();
      const value = raw === "" ? null : Number(raw);
      if (value !== null && !Number.isInteger(value)) return { error: "Le quorum doit être un nombre entier.", at: Date.now() };
      return run(() => setQuorum(db, user, value, meta), "Quorum enregistré.");
    }
    case "validate":
      if (!typed(formData, CONFIRM_WORDS.validate)) return { error: `Saisissez ${CONFIRM_WORDS.validate} pour confirmer.`, at: Date.now() };
      return run(() => validateResults(db, user, meta), "Résultats validés et figés.");
    case "revoke":
      return run(() => revokeValidation(db, user, String(formData.get("reason") ?? ""), meta), "Validation annulée.");
    case "publish":
      if (!typed(formData, CONFIRM_WORDS.publish)) return { error: `Saisissez ${CONFIRM_WORDS.publish} pour confirmer.`, at: Date.now() };
      return run(() => publishResults(db, user, meta), "Résultats publiés. Tous les membres ont été notifiés.");
    default:
      return { error: "Action inconnue.", at: Date.now() };
  }
}

"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { JustificationError, reviewJustification } from "@/lib/justification-service";
import { schedulePushDispatch } from "@/lib/push";
import { getRequestMeta } from "@/lib/request-meta";

export type ReviewState = { error?: string; ok?: "approved" | "rejected"; at?: number } | undefined;

export async function reviewAction(_prev: ReviewState, formData: FormData): Promise<ReviewState> {
  // Le rôle (Super Admin ou présidente) est revérifié dans reviewJustification, depuis la session.
  const user = await requireUser();
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  const id = z.uuid().safeParse(formData.get("id"));
  const decision = z.enum(["approved", "rejected"]).safeParse(formData.get("decision"));
  if (!id.success || !decision.success) return { error: "Demande invalide.", at: Date.now() };
  const note = formData.get("note");
  try {
    await reviewJustification(
      db,
      user,
      { id: id.data, decision: decision.data, note: typeof note === "string" ? note : null },
      await getRequestMeta(),
    );
  } catch (e) {
    if (e instanceof JustificationError) return { error: e.message, at: Date.now() };
    throw e;
  }
  refresh();
  return { ok: decision.data, at: Date.now() };
}

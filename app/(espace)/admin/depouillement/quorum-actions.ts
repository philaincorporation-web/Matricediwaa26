"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { reminderMail } from "@/lib/account-emails";
import { requireUser } from "@/lib/auth/session";
import { appOrigin } from "@/lib/app-origin";
import { db } from "@/lib/db";
import { mailConfigured, sendMail } from "@/lib/mailer";
import { schedulePushDispatch } from "@/lib/push";
import { QuorumError, remindJurors } from "@/lib/quorum-service";
import { getRequestMeta } from "@/lib/request-meta";

export type RemindState = { error?: string; ok?: string; at?: number } | undefined;

/** Relance un juré (userId) ou tous les jurés en retard (sans userId). */
export async function remindAction(_prev: RemindState, formData: FormData): Promise<RemindState> {
  const user = await requireUser();
  const raw = formData.get("userId");
  const userId = raw ? z.uuid().safeParse(raw) : null;
  if (userId && !userId.success) return { error: "Demande invalide.", at: Date.now() };
  try {
    const { sent, skipped } = await remindJurors(db, user, userId ? { userIds: [userId.data!] } : "all", await getRequestMeta());
    schedulePushDispatch();
    // E-mail en plus de la notification, si l'envoi d'e-mails est en place ; un échec n'annule pas la relance.
    let mailed = 0;
    if (mailConfigured() && sent.length > 0) {
      const origin = await appOrigin();
      for (const s of sent) {
        if (!s.email) continue;
        try {
          await sendMail(reminderMail(s.email, s.name, s.missing, `${origin}${s.href}`, s.closesAt));
          mailed++;
        } catch (e) {
          console.error("[relance] e-mail impossible", e instanceof Error ? e.message : e);
        }
      }
    }
    refresh();
    if (sent.length === 0) return { error: "Déjà relancé dans l'heure : réessayez plus tard.", at: Date.now() };
    const who = sent.length === 1 ? sent[0].name : `${sent.length} membres du jury`;
    const extra = [mailed > 0 ? `e-mail envoyé${mailed > 1 ? "s" : ""} (${mailed})` : null, skipped > 0 ? `${skipped} déjà relancé${skipped > 1 ? "s" : ""} dans l'heure` : null]
      .filter(Boolean)
      .join(" · ");
    return { ok: `Relance envoyée à ${who}${extra ? ` · ${extra}` : ""}.`, at: Date.now() };
  } catch (e) {
    if (e instanceof QuorumError) return { error: e.message, at: Date.now() };
    throw e;
  }
}

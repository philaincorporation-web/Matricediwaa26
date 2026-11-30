"use server";

import { headers } from "next/headers";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { notifications } from "@/lib/db/schema";
import { schedulePushDispatch } from "@/lib/push";
import { PushError, removePushSubscription, savePushSubscription } from "@/lib/push-service";

export type PushActionResult = { ok: true } | { ok: false; error: string };

/** Abonne l'appareil courant aux notifications du membre connecté. */
export async function subscribePushAction(subscription: unknown): Promise<PushActionResult> {
  const user = await requireUser();
  try {
    await savePushSubscription(db, user, subscription, (await headers()).get("user-agent"));
    return { ok: true };
  } catch (e) {
    if (e instanceof PushError) return { ok: false, error: e.message };
    throw e;
  }
}

export async function unsubscribePushAction(endpoint: unknown): Promise<PushActionResult> {
  const user = await requireUser();
  if (typeof endpoint !== "string") return { ok: false, error: "Appareil inconnu." };
  await removePushSubscription(db, user, endpoint);
  return { ok: true };
}

/** Notification d'essai, envoyée à tous les appareils du membre connecté. */
export async function testPushAction(): Promise<PushActionResult> {
  const user = await requireUser();
  await db.insert(notifications).values({
    userId: user.id,
    type: "push.test",
    title: "Notifications activées",
    body: "Les nouvelles du jury DIWAA 2026 arriveront désormais ici.",
    href: "/notifications",
  });
  schedulePushDispatch();
  return { ok: true };
}

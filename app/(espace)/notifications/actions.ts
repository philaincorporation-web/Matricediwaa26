"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listNotifications, markRead } from "@/lib/notification-service";

export async function markAllReadAction() {
  const user = await requireUser();
  await markRead(db, user, "all");
  refresh();
}

/** Marque la notification comme lue puis ouvre son lien (interne uniquement). */
export async function openNotificationAction(formData: FormData) {
  const user = await requireUser();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return;
  await markRead(db, user, [id.data]);
  // Le lien est relu en base parmi les notifications de l'utilisateur, jamais pris du formulaire.
  const target = (await listNotifications(db, user, 200)).find((n) => n.id === id.data)?.href;
  if (target) redirect(target);
  refresh();
}

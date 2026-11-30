"use server";

import { requireUser } from "@/lib/auth/session";
import { ChatError, clearChat } from "@/lib/chat-service";
import { db } from "@/lib/db";
import { getRequestMeta } from "@/lib/request-meta";

export type ClearChatResult = { ok: true; deleted: number } | { ok: false; error: string };

export async function clearChatAction(): Promise<ClearChatResult> {
  const user = await requireUser();
  try {
    const { deleted } = await clearChat(db, user, await getRequestMeta());
    return { ok: true, deleted };
  } catch (e) {
    if (e instanceof ChatError) return { ok: false, error: e.message };
    throw e;
  }
}

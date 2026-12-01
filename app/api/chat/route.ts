import { z } from "zod";
import { apiError, apiUser, isFromOwnSite, isSameOrigin, json } from "@/lib/api";
import { ChatError, listMessages, markChatRead, MESSAGE_MAX, oldestMessageSeq, postMessage } from "@/lib/chat-service";
import { db } from "@/lib/db";

/** Messages après le curseur `after` (ou les derniers). `read=1` avance le curseur de lecture. */
export async function GET(request: Request) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const params = new URL(request.url).searchParams;
  const after = z.coerce.number().int().nonnegative().optional().safeParse(params.get("after") ?? undefined);
  if (!after.success) return apiError(400, "Curseur invalide.");
  try {
    const messages = await listMessages(db, user, { afterSeq: after.data || undefined });
    if (params.get("read") === "1" && messages.length > 0 && isFromOwnSite(request)) {
      await markChatRead(db, user, messages[messages.length - 1].seq);
    }
    // oldestSeq : les écrans retirent les messages plus anciens (chat vidé par un Super Admin).
    return json({ messages, oldestSeq: await oldestMessageSeq(db) });
  } catch (e) {
    if (e instanceof ChatError) return apiError(403, e.message);
    throw e;
  }
}

const postSchema = z.object({ body: z.string().max(MESSAGE_MAX * 2) });

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return apiError(403, "Origine refusée.");
  const user = await apiUser();
  if (user instanceof Response) return user;
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError(400, "Message invalide.");
  try {
    const message = await postMessage(db, user, parsed.data.body);
    return json({ seq: message.seq }, { status: 201 });
  } catch (e) {
    if (e instanceof ChatError) return apiError(e.message.startsWith("Accès") ? 403 : 422, e.message);
    throw e;
  }
}

import { apiError, apiUser, isSameOrigin, json } from "@/lib/api";
import { db } from "@/lib/db";
import { unreadChatCount } from "@/lib/chat-service";
import { unreadCount } from "@/lib/notification-service";
import { heartbeat, listOnline } from "@/lib/presence-service";
import { schedulePushCatchUp } from "@/lib/push";

/** Signal de présence (onglet visible) + liste des membres en ligne. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return apiError(403, "Origine refusée.");
  const user = await apiUser();
  if (user instanceof Response) return user;
  await heartbeat(db, user);
  // Rattrapage : envoie ce qui serait resté en attente (envoi interrompu, etc.), sans le refaire à chaque signal.
  schedulePushCatchUp();
  const [online, notifications, chat] = await Promise.all([listOnline(db, user), unreadCount(db, user), unreadChatCount(db, user)]);
  return json({ online, unread: { notifications, chat } });
}

/** Liste seule, sans signal (onglet en arrière-plan). */
export async function GET() {
  const user = await apiUser();
  if (user instanceof Response) return user;
  return json({ online: await listOnline(db, user) });
}

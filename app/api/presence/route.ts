import { apiError, apiUser, isSameOrigin, json } from "@/lib/api";
import { db } from "@/lib/db";
import { heartbeat, listOnline } from "@/lib/presence-service";

/** Signal de présence (onglet visible) + liste des membres en ligne. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return apiError(403, "Origine refusée.");
  const user = await apiUser();
  if (user instanceof Response) return user;
  await heartbeat(db, user);
  return json({ online: await listOnline(db, user) });
}

/** Liste seule, sans signal (onglet en arrière-plan). */
export async function GET() {
  const user = await apiUser();
  if (user instanceof Response) return user;
  return json({ online: await listOnline(db, user) });
}

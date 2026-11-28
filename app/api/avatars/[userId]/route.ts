import { apiError, apiUser } from "@/lib/api";
import { getAvatar } from "@/lib/avatar-service";
import { db } from "@/lib/db";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Photo de profil, réservée aux utilisateurs connectés. L'URL est versionnée (?v=…), donc mise en cache longue. */
export async function GET(_request: Request, { params }: RouteContext<"/api/avatars/[userId]">) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const { userId } = await params;
  if (!UUID.test(userId)) return apiError(404, "Introuvable.");

  const avatar = await getAvatar(db, userId);
  if (!avatar) return apiError(404, "Introuvable.");

  return new Response(Buffer.from(avatar.data), {
    headers: {
      "Content-Type": avatar.mime,
      "Content-Length": String(avatar.data.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      // Le fichier est servi comme image, jamais interprété comme document.
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": "inline",
    },
  });
}

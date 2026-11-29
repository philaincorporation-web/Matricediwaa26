import { apiError, apiUser } from "@/lib/api";
import { db } from "@/lib/db";
import { getPoster } from "@/lib/poster-service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Affiche officielle d'une nomination (ou sa vignette), réservée aux utilisateurs connectés. */
export async function GET(request: Request, { params }: RouteContext<"/api/posters/[nominationId]">) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const { nominationId } = await params;
  if (!UUID.test(nominationId)) return apiError(404, "Introuvable.");
  const size = new URL(request.url).searchParams.get("taille") === "affiche" ? "full" : "thumb";

  const poster = await getPoster(db, nominationId, size);
  if (!poster) return apiError(404, "Introuvable.");

  return new Response(Buffer.from(poster.data), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(poster.data.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": "inline",
    },
  });
}

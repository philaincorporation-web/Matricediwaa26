/**
 * Lecture des affiches officielles (sans traitement d'image : l'import se fait hors de l'application).
 */
import { eq } from "drizzle-orm";
import { nominationPosters } from "./db/schema";
import type { AnyDb } from "./db/types";

export type PosterSize = "thumb" | "full";

export async function getPoster(db: AnyDb, nominationId: string, size: PosterSize) {
  const [row] = await db
    .select({ data: size === "thumb" ? nominationPosters.thumb : nominationPosters.poster, hash: nominationPosters.sourceHash })
    .from(nominationPosters)
    .where(eq(nominationPosters.nominationId, nominationId));
  return row ?? null;
}

/** URL versionnée (l'empreinte change quand l'affiche change) : mise en cache longue côté navigateur. */
export function posterUrls(nominationId: string, hash: string | null) {
  if (!hash) return null;
  const v = hash.slice(0, 12);
  return {
    thumb: `/api/posters/${nominationId}?taille=vignette&v=${v}`,
    full: `/api/posters/${nominationId}?taille=affiche&v=${v}`,
  };
}

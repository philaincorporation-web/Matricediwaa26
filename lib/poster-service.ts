/**
 * Affiches officielles : lecture, et envoi manuel par la direction du jury. Aucun traitement d'image ici :
 * l'import réduit les images hors de l'application, l'envoi manuel les réduit dans le navigateur.
 */
import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { can } from "./auth/permissions";
import { auditLogs, nominationPosters, nominations, nominees } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor, RequestMeta } from "./evaluation-service";
import { mergeCode, officialCode } from "./nomination-code";
import { resultsFrozen } from "./results-freeze";

const FROZEN_POSTERS = "Les résultats sont validés : les affiches ne peuvent plus changer.";
import { MANUAL_POSTER_SOURCE, POSTER_MAX_BYTES, THUMB_MAX_BYTES } from "./poster-frame";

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

/* ───────────── Envoi manuel (direction du jury) ───────────── */

export class PosterError extends Error {}

const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/**
 * Enregistre l'affiche envoyée à la main pour une nomination (déjà réduite par le navigateur, en JPEG).
 * Elle remplace l'éventuelle affiche importée et ne sera pas écrasée par un import ultérieur.
 */
export async function saveUploadedPoster(
  db: AnyDb,
  actor: Actor,
  nominationId: string,
  files: { thumb: Uint8Array; poster: Uint8Array },
  meta: RequestMeta,
  /** Code de nomination lu sur l'affiche (QR code) ou saisi : enregistré avec elle. */
  rawCode?: string | null,
) {
  if (!can(actor.role, "nominations.manage")) throw new PosterError("Seule la direction du jury peut changer une affiche.");
  const { thumb, poster } = files;
  if (!isJpeg(thumb) || !isJpeg(poster)) throw new PosterError("Image invalide : elle doit être au format JPEG.");
  if (poster.length > POSTER_MAX_BYTES || thumb.length > THUMB_MAX_BYTES) throw new PosterError("Image trop lourde.");

  const code = rawCode?.trim() ? officialCode(rawCode) : null;
  if (rawCode?.trim() && !code) throw new PosterError("Code de nomination invalide (exemple : FACMA01).");

  const [nomination] = await db
    .select({ id: nominations.id, code: nominations.externalCode, name: nominees.displayName })
    .from(nominations)
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .where(eq(nominations.id, nominationId));
  if (!nomination) throw new PosterError("Nomination introuvable.");
  if (await resultsFrozen(db)) throw new PosterError(FROZEN_POSTERS);

  const values = {
    thumb,
    poster,
    sourceHash: createHash("sha256").update(poster).digest("hex"),
    sourceUrl: MANUAL_POSTER_SOURCE,
    sourceCode: code ?? nomination.code ?? MANUAL_POSTER_SOURCE,
    syncedAt: new Date(),
  };
  await db.transaction(async (tx) => {
    await tx.insert(nominationPosters).values({ nominationId, ...values }).onConflictDoUpdate({ target: nominationPosters.nominationId, set: values });
    const finalCode = code ? mergeCode(nomination.code, code) : null;
    if (finalCode && finalCode !== nomination.code) await tx.update(nominations).set({ externalCode: finalCode }).where(eq(nominations.id, nominationId));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "poster.uploaded",
      entityType: "nomination",
      entityId: nominationId,
      metadata: { nominee: nomination.name, bytes: poster.length, ...(code && { code }) },
      ip: meta.ip,
    });
  });
}

/** Retire l'affiche d'une nomination (la pastille revient aux initiales). */
export async function removePoster(db: AnyDb, actor: Actor, nominationId: string, meta: RequestMeta) {
  if (!can(actor.role, "nominations.manage")) throw new PosterError("Seule la direction du jury peut changer une affiche.");
  await db.transaction(async (tx) => {
    if (await resultsFrozen(tx)) throw new PosterError(FROZEN_POSTERS);
    const removed = await tx.delete(nominationPosters).where(eq(nominationPosters.nominationId, nominationId)).returning({ id: nominationPosters.nominationId });
    if (removed.length === 0) throw new PosterError("Cette nomination n'a pas d'affiche.");
    await tx.insert(auditLogs).values({ actorId: actor.id, action: "poster.removed", entityType: "nomination", entityId: nominationId, ip: meta.ip });
  });
}

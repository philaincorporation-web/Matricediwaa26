/**
 * Photos de profil — sans dépendance à Next.js (testé sur PGlite).
 * L'image est redimensionnée dans le navigateur ; le serveur revérifie le type réel (signature)
 * et la taille, sans jamais se fier au nom ou au type annoncés par le navigateur.
 */
import { eq } from "drizzle-orm";
import { auditLogs, userAvatars, users } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor, RequestMeta } from "./evaluation-service";

export class AvatarError extends Error {}

export const AVATAR_MAX_BYTES = 300_000;
export const AVATAR_ACCEPT = ["image/jpeg", "image/png", "image/webp"] as const;
export type AvatarMime = (typeof AVATAR_ACCEPT)[number];

/** Type réel d'après les premiers octets du fichier. */
export function sniffImage(bytes: Uint8Array): AvatarMime | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

export function avatarUrl(userId: string, version: Date) {
  return `/api/avatars/${userId}?v=${version.getTime()}`;
}

export async function saveAvatar(db: AnyDb, actor: Actor, bytes: Uint8Array, meta: RequestMeta) {
  if (bytes.length === 0) throw new AvatarError("Fichier vide.");
  if (bytes.length > AVATAR_MAX_BYTES) throw new AvatarError("Image trop lourde après redimensionnement (300 Ko maximum).");
  const mime = sniffImage(bytes);
  if (!mime) throw new AvatarError("Format non reconnu : utilisez une image JPEG, PNG ou WebP.");

  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .insert(userAvatars)
      .values({ userId: actor.id, mime, data: bytes, updatedAt: now })
      .onConflictDoUpdate({ target: userAvatars.userId, set: { mime, data: bytes, updatedAt: now } });
    await tx.update(users).set({ avatarUrl: avatarUrl(actor.id, now) }).where(eq(users.id, actor.id));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "profile.avatar_updated",
      entityType: "user",
      entityId: actor.id,
      metadata: { mime, bytes: bytes.length },
      ip: meta.ip,
    });
  });
  return avatarUrl(actor.id, now);
}

export async function deleteAvatar(db: AnyDb, actor: Actor, meta: RequestMeta) {
  await db.transaction(async (tx) => {
    await tx.delete(userAvatars).where(eq(userAvatars.userId, actor.id));
    await tx.update(users).set({ avatarUrl: null }).where(eq(users.id, actor.id));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "profile.avatar_deleted",
      entityType: "user",
      entityId: actor.id,
      ip: meta.ip,
    });
  });
}

export async function getAvatar(db: AnyDb, userId: string) {
  const [row] = await db.select().from(userAvatars).where(eq(userAvatars.userId, userId));
  return row ?? null;
}

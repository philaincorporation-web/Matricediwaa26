"use server";

import { refresh } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { AVATAR_MAX_BYTES, AvatarError, deleteAvatar, saveAvatar } from "@/lib/avatar-service";
import { db } from "@/lib/db";
import { getRequestMeta } from "@/lib/request-meta";

export type AvatarState = { error?: string; ok?: string; at?: number } | undefined;

export async function avatarAction(_prev: AvatarState, formData: FormData): Promise<AvatarState> {
  // Toujours la photo de l'utilisateur connecté : aucun identifiant n'est lu dans le formulaire.
  const user = await requireUser();
  const meta = await getRequestMeta();
  try {
    if (formData.get("intent") === "delete") {
      await deleteAvatar(db, user, meta);
      refresh();
      return { ok: "Photo supprimée.", at: Date.now() };
    }
    const file = formData.get("avatar");
    if (!(file instanceof Blob)) return { error: "Aucune image reçue.", at: Date.now() };
    if (file.size > AVATAR_MAX_BYTES) return { error: "Image trop lourde (300 Ko maximum après redimensionnement).", at: Date.now() };
    await saveAvatar(db, user, new Uint8Array(await file.arrayBuffer()), meta);
    refresh();
    return { ok: "Photo mise à jour.", at: Date.now() };
  } catch (e) {
    if (e instanceof AvatarError) return { error: e.message, at: Date.now() };
    throw e;
  }
}

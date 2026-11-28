"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { avatarAction } from "./actions";

const SIZE = 256;
const RAW_MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = "image/jpeg,image/png,image/webp";

/** Recadre au centre en carré et redimensionne à 256 px, en JPEG : le serveur ne reçoit qu'une petite image. */
async function resize(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encodage"))), "image/jpeg", 0.85),
  );
}

export function AvatarUploader({ name, avatarUrl }: { name: string; avatarUrl: string | null }) {
  const [state, action, pending] = useActionState(avatarAction, undefined);
  const [localError, setLocalError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = pending || preparing;

  async function onFile(file: File | undefined) {
    setLocalError(null);
    if (!file) return;
    if (!ACCEPT.split(",").includes(file.type)) return setLocalError("Formats acceptés : JPEG, PNG ou WebP.");
    if (file.size > RAW_MAX_BYTES) return setLocalError("Image trop lourde (10 Mo maximum).");
    setPreparing(true);
    try {
      const blob = await resize(file);
      const data = new FormData();
      data.set("avatar", blob, "avatar.jpg");
      startTransition(() => action(data));
    } catch {
      setLocalError("Cette image n'a pas pu être lue.");
    } finally {
      setPreparing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const message = localError ?? state?.error;

  return (
    <div className="flex flex-wrap items-center gap-5">
      <Avatar name={name} src={avatarUrl} size={88} />
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <label className={`btn btn-primary !py-2 text-xs ${busy ? "pointer-events-none opacity-50" : "cursor-pointer"}`}>
            {busy ? "Envoi…" : avatarUrl ? "Remplacer la photo" : "Ajouter une photo"}
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              disabled={busy}
              onChange={(e) => void onFile(e.target.files?.[0])}
            />
          </label>
          {avatarUrl && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (!window.confirm("Supprimer votre photo de profil ?")) return;
                const data = new FormData();
                data.set("intent", "delete");
                startTransition(() => action(data));
              }}
              className="btn btn-ghost !py-2 text-xs"
            >
              Supprimer
            </button>
          )}
        </div>
        <p className="text-xs text-muted">JPEG, PNG ou WebP · recadrée en carré et réduite à 256 px avant l&apos;envoi.</p>
        {message && <p className="text-xs font-medium text-danger">{message}</p>}
        {!message && state?.ok && <p className="text-xs font-medium text-success">{state.ok}</p>}
      </div>
    </div>
  );
}

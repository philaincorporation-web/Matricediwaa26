"use client";

import { useRef, useState, useTransition } from "react";
import { clearChatAction } from "./actions";

/** Événement écouté par le salon pour se vider tout de suite chez la personne qui a vidé le chat. */
export const CHAT_CLEARED_EVENT = "diwaa:chat-cleared";

export function ClearChat() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const confirm = () =>
    startTransition(async () => {
      setError(null);
      const r = await clearChatAction();
      if (!r.ok) return setError(r.error);
      window.dispatchEvent(new Event(CHAT_CLEARED_EVENT));
      dialogRef.current?.close();
    });

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} className="btn btn-ghost text-danger hover:bg-danger/10">
        Vider le chat
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="clear-chat-title"
        className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        <div className="p-6">
          <h2 id="clear-chat-title" className="text-lg font-bold">
            Vider le chat ?
          </h2>
          <p className="mt-2 text-sm text-muted">
            Tous les messages seront supprimés, pour tout le monde. Ils ne pourront pas être récupérés.
          </p>
          {error && <p className="mt-3 text-sm font-medium text-danger">{error}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-ghost" disabled={pending}>
              Annuler
            </button>
            <button type="button" onClick={confirm} className="btn bg-danger text-white hover:bg-danger/90" disabled={pending}>
              {pending ? "Suppression…" : "Tout supprimer"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

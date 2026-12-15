"use client";

import { useActionState, useState } from "react";
import { reviewAction } from "./actions";

/** Accepter ou refuser une justification ; un refus exige un message pour le membre du jury. */
export function ReviewForm({ id, jurorName, noteMin, noteMax }: { id: string; jurorName: string; noteMin: number; noteMax: number }) {
  const [state, action, pending] = useActionState(reviewAction, undefined);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      {state?.error && (
        <p role="alert" className="rounded-xl bg-danger/10 px-4 py-2 text-sm font-medium text-danger">
          {state.error}
        </p>
      )}
      {rejecting && (
        <div>
          <label htmlFor={`note-${id}`} className="text-sm font-semibold">
            Message pour {jurorName}
          </label>
          <textarea
            id={`note-${id}`}
            name="note"
            rows={3}
            minLength={noteMin}
            maxLength={noteMax}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="field mt-1 resize-y"
            placeholder="Pourquoi la justification n'est-elle pas suffisante ?"
          />
          <p className="mt-1 text-xs text-muted">
            Ses évaluations de la catégorie seront rouvertes : il ou elle devra les revoir et les soumettre de nouveau.
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {!rejecting ? (
          <>
            <button type="submit" name="decision" value="approved" disabled={pending} className="btn btn-primary">
              {pending ? "Enregistrement…" : "Accepter"}
            </button>
            <button type="button" onClick={() => setRejecting(true)} disabled={pending} className="btn btn-ghost">
              Refuser…
            </button>
          </>
        ) : (
          <>
            <button
              type="submit"
              name="decision"
              value="rejected"
              disabled={pending || note.trim().length < noteMin}
              className="btn bg-danger text-white hover:bg-danger/90"
            >
              {pending ? "Enregistrement…" : "Refuser et rouvrir les notes"}
            </button>
            <button type="button" onClick={() => setRejecting(false)} disabled={pending} className="btn btn-ghost">
              Annuler
            </button>
          </>
        )}
      </div>
    </form>
  );
}

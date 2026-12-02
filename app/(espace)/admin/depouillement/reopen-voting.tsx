"use client";

import { useActionState, useRef, useState } from "react";
import { ConfirmWordField, matchesConfirmWord } from "@/components/confirm-word-field";
import { REOPEN_CONFIRM_WORD } from "./confirm-words";
import { reopenVotingAction } from "./quorum-actions";

/** Annuler le dépouillement et rouvrir la notation, pour laisser les retardataires voter. */
export function ReopenVoting({ lateJurors, missing }: { lateJurors: number; missing: number }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(reopenVotingAction, undefined);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const ready = matchesConfirmWord(typed, REOPEN_CONFIRM_WORD) && reason.trim().length >= 10;

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} className="btn btn-ghost">
        Rouvrir la notation
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="dlg-reopen"
        className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        {state?.ok ? (
          <div className="p-6">
            <p className="font-semibold text-success">{state.ok}</p>
            <p className="mt-2 text-sm text-muted">Pensez à clôturer de nouveau la notation, puis à autoriser le dépouillement.</p>
            <div className="mt-6 flex justify-end">
              <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-primary">
                Fermer
              </button>
            </div>
          </div>
        ) : (
          <form action={action} className="max-h-[85vh] overflow-y-auto p-6">
            <p className="eyebrow">Confirmation renforcée</p>
            <h3 id="dlg-reopen" className="mt-1 text-lg font-bold">
              Annuler le dépouillement et rouvrir la notation ?
            </h3>
            <ul className="mt-4 space-y-2 text-sm">
              {[
                lateJurors > 0
                  ? `${lateJurors} membre${lateJurors > 1 ? "s" : ""} du jury pourr${lateJurors > 1 ? "ont" : "a"} soumettre ${missing} évaluation${missing > 1 ? "s" : ""} en attente, et ser${lateJurors > 1 ? "ont" : "a"} prévenu${lateJurors > 1 ? "s" : ""}.`
                  : "Aucune évaluation n'est en attente : rouvrir n'apportera pas de nouveaux votes.",
                "Les évaluations déjà soumises ne changent pas. Le classement sera recalculé au prochain dépouillement.",
                "Les notes déjà vues pendant le dépouillement restent connues de ceux qui les ont consultées.",
                "L'opération et son motif sont inscrits au journal.",
              ].map((p) => (
                <li key={p} className="flex gap-2">
                  <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-gold" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>

            <label htmlFor="reopen-reason" className="mt-5 block text-sm font-semibold">
              Motif (obligatoire)
            </label>
            <textarea
              id="reopen-reason"
              name="reason"
              required
              minLength={10}
              maxLength={500}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex. : laisser deux jurés terminer leurs évaluations"
              className="field mt-1.5"
            />

            <label htmlFor="reopen-closes" className="mt-4 block text-sm font-semibold">
              Nouvelle date de clôture <span className="font-normal text-muted">(facultatif, heure de Libreville)</span>
            </label>
            <input id="reopen-closes" name="closesAt" type="datetime-local" className="field mt-1.5" />
            <p className="mt-1 text-xs text-muted">Sans date, la notation reste ouverte jusqu&apos;à ce que vous la clôturiez.</p>

            <ConfirmWordField id="reopen-confirm" word={REOPEN_CONFIRM_WORD} value={typed} onChange={setTyped} />
            {state?.error && <p className="mt-3 text-sm font-medium text-danger">{state.error}</p>}
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-ghost">
                Annuler
              </button>
              <button type="submit" disabled={pending || !ready} className="btn btn-primary">
                {pending ? "Réouverture…" : "Rouvrir la notation"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

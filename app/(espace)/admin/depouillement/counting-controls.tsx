"use client";

import { useActionState, useRef } from "react";
import { countingAction } from "./actions";

type Intent = "authorize" | "validate" | "revoke" | "publish";

/**
 * Bouton + boîte de confirmation renforcée : mot à saisir (autoriser, valider, publier)
 * ou motif obligatoire (annuler une validation).
 */
export function CountingButton({
  intent,
  label,
  title,
  points,
  confirmWord,
  campaignId,
  variant = "primary",
}: {
  intent: Intent;
  label: string;
  title: string;
  points: string[];
  confirmWord?: string;
  campaignId?: string;
  variant?: "primary" | "gold" | "ghost";
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(countingAction, undefined);

  return (
    <>
      <button type="button" onClick={() => dialogRef.current?.showModal()} className={`btn btn-${variant}`}>
        {label}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={`dlg-${intent}`}
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        {state?.ok ? (
          <div className="p-6">
            <p className="font-semibold text-success">{state.ok}</p>
            <div className="mt-6 flex justify-end">
              <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-primary">
                Fermer
              </button>
            </div>
          </div>
        ) : (
          <form action={action} className="p-6">
            <input type="hidden" name="intent" value={intent} />
            {campaignId && <input type="hidden" name="campaignId" value={campaignId} />}
            <p className="eyebrow">Confirmation renforcée</p>
            <h3 id={`dlg-${intent}`} className="mt-1 text-lg font-bold">
              {title}
            </h3>
            <ul className="mt-4 space-y-2 text-sm">
              {points.map((p) => (
                <li key={p} className="flex gap-2">
                  <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-gold" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
            {confirmWord ? (
              <>
                <label htmlFor={`confirm-${intent}`} className="mt-5 block text-sm font-semibold">
                  Saisissez <span className="font-mono">{confirmWord}</span> pour confirmer
                </label>
                <input
                  id={`confirm-${intent}`}
                  name="confirmation"
                  required
                  autoComplete="off"
                  pattern={confirmWord}
                  className="field mt-1.5 font-mono uppercase"
                />
              </>
            ) : (
              <>
                <label htmlFor={`reason-${intent}`} className="mt-5 block text-sm font-semibold">
                  Motif (obligatoire)
                </label>
                <textarea id={`reason-${intent}`} name="reason" required minLength={10} maxLength={500} rows={3} className="field mt-1.5" />
              </>
            )}
            {state?.error && <p className="mt-3 text-sm font-medium text-danger">{state.error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-ghost">
                Annuler
              </button>
              <button type="submit" disabled={pending} className="btn btn-primary">
                {pending ? "Enregistrement…" : label}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

export function QuorumForm({ quorum }: { quorum: number | null }) {
  const [state, action, pending] = useActionState(countingAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="intent" value="quorum" />
      <div>
        <label htmlFor="quorum" className="mb-1 block text-xs font-semibold text-muted">
          Évaluations minimales par nomination
        </label>
        <input
          id="quorum"
          name="quorum"
          type="number"
          min={1}
          max={100}
          defaultValue={quorum ?? ""}
          placeholder="Toutes"
          className="field w-40 !py-2"
        />
      </div>
      <button type="submit" disabled={pending} className="btn btn-ghost !py-2.5">
        Appliquer
      </button>
      <p className="w-full text-xs text-muted">Laissez vide pour exiger toutes les évaluations attendues (récusations exclues).</p>
      {state?.error && <p className="w-full text-xs font-medium text-danger">{state.error}</p>}
      {state?.ok && <p className="w-full text-xs font-medium text-success">{state.ok}</p>}
    </form>
  );
}

"use client";

import { useActionState, useRef } from "react";
import { resetVotesAction } from "./actions";

/** Zone sensible : effacement de tous les votes (phase de test), avec motif et mot de confirmation. */
export function ResetVotes({
  submitted,
  drafts,
  campaignStatus,
  confirmWord,
}: {
  submitted: number;
  drafts: number;
  campaignStatus: string;
  confirmWord: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(resetVotesAction, undefined);
  const total = submitted + drafts;
  const restart = !["preparation", "open"].includes(campaignStatus);

  return (
    <section className="card mt-6 border-2 border-dashed border-danger/40 p-6">
      <p className="eyebrow !text-danger">Zone sensible · Super Admin</p>
      <h2 className="mt-1 font-bold">Réinitialiser tous les votes</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted">
        Pour une phase de test : efface toutes les évaluations (notes, brouillons, corrections) et les résultats. Les comptes,
        affectations, récusations, dossiers et critères sont conservés. L&apos;opération et son motif restent inscrits au journal
        d&apos;activité.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <p className="text-sm">
          <strong className="tabular-nums">{submitted}</strong> évaluation(s) soumise(s) ·{" "}
          <strong className="tabular-nums">{drafts}</strong> brouillon(s)
        </p>
        <button
          type="button"
          disabled={total === 0}
          onClick={() => dialogRef.current?.showModal()}
          className="btn bg-danger text-white hover:bg-danger/90"
        >
          Réinitialiser les votes…
        </button>
        {total === 0 && <span className="text-xs text-muted">Aucun vote à effacer.</span>}
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="reset-title"
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        {state?.ok ? (
          <div className="p-6">
            <p className="font-semibold text-success">Votes réinitialisés.</p>
            <p className="mt-1 text-sm text-muted">{state.ok}</p>
            <div className="mt-6 flex justify-end">
              <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-primary">
                Fermer
              </button>
            </div>
          </div>
        ) : (
          <form action={action} className="p-6">
            <p className="eyebrow !text-danger">Action irréversible</p>
            <h3 id="reset-title" className="mt-1 text-lg font-bold">
              Effacer {total} évaluation(s) ?
            </h3>
            <ul className="mt-4 space-y-2 text-sm">
              <li>· {submitted} évaluation(s) soumise(s) et {drafts} brouillon(s) seront définitivement effacés.</li>
              <li>· Les résultats validés ou publiés éventuels sont effacés aussi.</li>
              {restart && <li>· La campagne repassera « en préparation » : il faudra rouvrir la notation.</li>}
              <li>· Tous les membres seront notifiés, avec le motif.</li>
            </ul>
            <label htmlFor="reset-reason" className="mt-5 block text-sm font-semibold">
              Motif (obligatoire)
            </label>
            <textarea
              id="reset-reason"
              name="reason"
              required
              minLength={10}
              maxLength={500}
              rows={2}
              placeholder="Ex. : fin de la phase de test du 30/11"
              className="field mt-1.5"
            />
            <label htmlFor="reset-confirm" className="mt-4 block text-sm font-semibold">
              Saisissez <span className="font-mono">{confirmWord}</span> pour confirmer
            </label>
            <input
              id="reset-confirm"
              name="confirmation"
              required
              autoComplete="off"
              pattern={confirmWord}
              className="field mt-1.5 font-mono uppercase"
            />
            {state?.error && <p className="mt-3 text-sm font-medium text-danger">{state.error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-ghost">
                Annuler
              </button>
              <button type="submit" disabled={pending} className="btn bg-danger text-white hover:bg-danger/90">
                {pending ? "Réinitialisation…" : "Effacer tous les votes"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}

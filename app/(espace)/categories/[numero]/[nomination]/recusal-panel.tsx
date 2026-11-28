"use client";

import { useActionState, useRef } from "react";
import { declareRecusalAction } from "./actions";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Africa/Libreville" });

export function RecusalPanel({
  nominationId,
  nomineeName,
  recusal,
  canDeclare,
  hasDraft,
  reasonMin,
  reasonMax,
}: {
  nominationId: string;
  nomineeName: string;
  recusal: { reason: string; createdAt: string } | null;
  canDeclare: boolean;
  hasDraft: boolean;
  reasonMin: number;
  reasonMax: number;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, action, pending] = useActionState(declareRecusalAction, undefined);

  if (recusal) {
    return (
      <section className="card p-5 text-sm">
        <p className="font-semibold">Récusation enregistrée</p>
        <p className="mt-1 text-muted">
          Le {dateFormat.format(new Date(recusal.createdAt))} — « {recusal.reason} »
        </p>
        <p className="mt-2 text-xs text-muted">Seule l&apos;organisation peut lever une récusation.</p>
      </section>
    );
  }
  if (!canDeclare) return null;

  return (
    <section className="card p-5 text-sm">
      <p className="font-semibold">Conflit d&apos;intérêts ?</p>
      <p className="mt-1 text-muted">
        Si vous avez un lien personnel ou professionnel avec cette candidature, récusez-vous : elle ne vous sera plus
        attribuée.
      </p>
      <button type="button" onClick={() => dialogRef.current?.showModal()} className="btn btn-ghost mt-3 !px-4 !py-2 text-xs">
        Déclarer un conflit d&apos;intérêts
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="recusal-title"
        className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        <form action={action} className="p-6">
          <input type="hidden" name="nominationId" value={nominationId} />
          <p className="eyebrow">Récusation</p>
          <h3 id="recusal-title" className="mt-1 text-lg font-bold">
            Vous récuser pour {nomineeName} ?
          </h3>
          <label htmlFor="recusal-reason" className="mt-4 block text-sm font-semibold">
            Motif (obligatoire)
          </label>
          <textarea
            id="recusal-reason"
            name="reason"
            required
            minLength={reasonMin}
            maxLength={reasonMax}
            rows={3}
            placeholder="Ex. : lien familial, collaboration professionnelle…"
            className="field mt-1.5"
          />
          <ul className="mt-3 space-y-1 text-xs text-muted">
            <li>· L&apos;organisation est informée de votre déclaration et de son motif.</li>
            {hasDraft && <li className="font-semibold text-danger">· Votre brouillon pour cette nomination sera supprimé.</li>}
            <li>· Vous ne pourrez pas lever vous-même la récusation.</li>
          </ul>
          {state?.error && <p className="mt-3 text-sm font-medium text-danger">{state.error}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-ghost">
              Annuler
            </button>
            <button type="submit" disabled={pending} className="btn btn-primary">
              {pending ? "Enregistrement…" : "Confirmer la récusation"}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}

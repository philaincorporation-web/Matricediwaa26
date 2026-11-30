"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { addNominationAction } from "./actions";

/** Ajout d'une nominée dans la catégorie (Super Admins et présidentes du jury). */
export function AddNomination({
  categoryId,
  categoryLabel,
  knownNames,
  limits,
}: {
  categoryId: string;
  categoryLabel: string;
  knownNames: string[];
  limits: { displayName: number; headline: number; organization: number; bio: number };
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(addNominationAction, undefined);
  // Confirmation déjà vue : à la réouverture, on repart d'un formulaire vide.
  const [dismissedAt, setDismissedAt] = useState<number | undefined>(undefined);
  const showSuccess = Boolean(state?.ok) && !pending && state?.at !== dismissedAt;

  const open = () => {
    setDismissedAt(state?.at);
    formRef.current?.reset();
    dialogRef.current?.showModal();
  };

  return (
    <>
      <button type="button" onClick={open} className="btn btn-primary">
        Ajouter une nominée
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="add-nomination-title"
        className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        {showSuccess && state?.ok ? (
          <div className="p-6">
            <p className="font-semibold text-success">{state.ok.name} a été ajoutée.</p>
            <p className="mt-1 text-sm text-muted">
              {state.ok.reused ? "Sa fiche existait déjà dans une autre catégorie : elle a été réutilisée. " : ""}
              Les jurés de la catégorie ont été prévenus.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={open} className="btn btn-ghost">
                En ajouter une autre
              </button>
              <Link href={state.ok.href} className="btn btn-primary">
                Ouvrir sa fiche
              </Link>
            </div>
          </div>
        ) : (
          <form key={dismissedAt ?? 0} ref={formRef} action={action} className="max-h-[85dvh] overflow-y-auto p-6">
            <input type="hidden" name="categoryId" value={categoryId} />
            <h2 id="add-nomination-title" className="text-lg font-bold">
              Ajouter une nominée
            </h2>
            <p className="mt-1 text-sm text-muted">{categoryLabel}</p>
            <label className="mt-4 block text-sm font-semibold">
              Nom
              <input
                name="displayName"
                required
                minLength={2}
                maxLength={limits.displayName}
                list="known-nominees"
                autoComplete="off"
                className="field mt-1.5 font-normal"
              />
            </label>
            <datalist id="known-nominees">
              {knownNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <p className="mt-1 text-xs text-muted">Si elle est déjà nommée ailleurs, choisissez son nom dans la liste : sa fiche sera réutilisée.</p>
            <label className="mt-4 block text-sm font-semibold">
              Profession ou spécialité
              <input name="headline" maxLength={limits.headline} className="field mt-1.5 font-normal" />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              Structure
              <input name="organization" maxLength={limits.organization} className="field mt-1.5 font-normal" />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              Code de nomination <span className="font-normal text-muted">(facultatif)</span>
              <input name="externalCode" maxLength={40} placeholder="Ex. : FACMA05-3" className="field mt-1.5 font-mono font-normal uppercase" />
            </label>
            <label className="mt-4 block text-sm font-semibold">
              Présentation <span className="font-normal text-muted">(facultatif)</span>
              <textarea name="bio" maxLength={limits.bio} rows={4} className="field mt-1.5 font-normal" />
            </label>
            {state?.error && <p className="mt-3 text-sm font-medium text-danger">{state.error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-ghost">
                Annuler
              </button>
              <button type="submit" disabled={pending} className="btn btn-primary">
                {pending ? "Ajout…" : "Ajouter"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

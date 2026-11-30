"use client";

import { useActionState, useEffect, useRef } from "react";
import { restoreNominationAction, updateNomineeAction, withdrawNominationAction } from "./admin-actions";
import { PosterUploader } from "./poster-uploader";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Africa/Libreville" });

type Nominee = { id: string; displayName: string; headline: string | null; organization: string | null; bio: string | null };

/** Gestion de la nomination, réservée aux Super Admins et aux présidentes du jury. */
export function NomineeAdminPanel({
  nominationId,
  nominee,
  otherCategories,
  withdrawn,
  limits,
  posterThumb,
}: {
  nominationId: string;
  nominee: Nominee;
  otherCategories: number;
  withdrawn: { at: string; reason: string | null } | null;
  limits: { displayName: number; headline: number; organization: number; bio: number };
  posterThumb: string | null;
}) {
  const editRef = useRef<HTMLDialogElement>(null);
  const withdrawRef = useRef<HTMLDialogElement>(null);
  const [editState, editAction, editing] = useActionState(updateNomineeAction, undefined);
  const [withdrawState, withdrawAction, withdrawing] = useActionState(withdrawNominationAction, undefined);
  const [restoreState, restoreAction, restoring] = useActionState(restoreNominationAction, undefined);

  // Fenêtre refermée dès que l'opération a réussi.
  useEffect(() => {
    if (editState?.ok) editRef.current?.close();
  }, [editState]);
  useEffect(() => {
    if (withdrawState?.ok) withdrawRef.current?.close();
  }, [withdrawState]);

  if (withdrawn) {
    return (
      <section className="card border-2 border-dashed border-danger/40 p-5 text-sm">
        <p className="font-semibold text-danger">Nomination retirée</p>
        <p className="mt-1 text-muted">
          Le {dateFormat.format(new Date(withdrawn.at))}
          {withdrawn.reason ? ` : « ${withdrawn.reason} »` : ""}
        </p>
        <p className="mt-2 text-xs text-muted">Le jury ne la voit plus et elle ne compte pas dans les résultats.</p>
        <form action={restoreAction} className="mt-3">
          <input type="hidden" name="nominationId" value={nominationId} />
          <button type="submit" disabled={restoring} className="btn btn-primary !px-4 !py-2 text-xs">
            {restoring ? "Rétablissement…" : "Rétablir la nomination"}
          </button>
        </form>
        {restoreState?.error && <p className="mt-2 text-sm font-medium text-danger">{restoreState.error}</p>}
      </section>
    );
  }

  return (
    <section className="card p-5 text-sm">
      <p className="eyebrow">Direction du jury</p>
      <p className="mt-1 font-semibold">Gérer cette nomination</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => editRef.current?.showModal()} className="btn btn-ghost !px-4 !py-2 text-xs">
          Modifier les informations
        </button>
        <button
          type="button"
          onClick={() => withdrawRef.current?.showModal()}
          className="btn !px-4 !py-2 text-xs text-danger hover:bg-danger/10"
        >
          Retirer cette nomination
        </button>
      </div>
      {editState?.ok && <p className="mt-2 text-sm font-medium text-success">{editState.ok}</p>}
      <PosterUploader nominationId={nominationId} currentThumb={posterThumb} />

      <dialog
        ref={editRef}
        aria-labelledby="edit-nominee-title"
        className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        <form action={editAction} className="max-h-[85dvh] overflow-y-auto p-6">
          <input type="hidden" name="nomineeId" value={nominee.id} />
          <h3 id="edit-nominee-title" className="text-lg font-bold">
            Modifier les informations
          </h3>
          {otherCategories > 0 && (
            <p className="mt-1 text-xs text-muted">
              Cette fiche est aussi utilisée dans {otherCategories} autre{otherCategories > 1 ? "s" : ""} catégorie
              {otherCategories > 1 ? "s" : ""} : les changements s&apos;y appliquent aussi.
            </p>
          )}
          <Field label="Nom affiché" name="displayName" defaultValue={nominee.displayName} max={limits.displayName} required />
          <Field label="Profession ou spécialité" name="headline" defaultValue={nominee.headline} max={limits.headline} />
          <Field label="Structure" name="organization" defaultValue={nominee.organization} max={limits.organization} />
          <label className="mt-4 block text-sm font-semibold">
            Présentation
            <textarea name="bio" defaultValue={nominee.bio ?? ""} maxLength={limits.bio} rows={5} className="field mt-1.5 font-normal" />
          </label>
          {editState?.error && <p className="mt-3 text-sm font-medium text-danger">{editState.error}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => editRef.current?.close()} className="btn btn-ghost">
              Annuler
            </button>
            <button type="submit" disabled={editing} className="btn btn-primary">
              {editing ? "Enregistrement…" : "Enregistrer"}
            </button>
          </div>
        </form>
      </dialog>

      <dialog
        ref={withdrawRef}
        aria-labelledby="withdraw-title"
        className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        <form action={withdrawAction} className="p-6">
          <input type="hidden" name="nominationId" value={nominationId} />
          <h3 id="withdraw-title" className="text-lg font-bold">
            Retirer {nominee.displayName} de cette catégorie ?
          </h3>
          <p className="mt-2 text-sm text-muted">
            Le jury ne verra plus cette nomination et elle ne comptera pas dans les résultats. Les évaluations déjà faites sont
            gardées : vous pourrez la rétablir à tout moment, tant que les résultats ne sont pas validés.
          </p>
          <label htmlFor="withdraw-reason" className="mt-4 block text-sm font-semibold">
            Motif
          </label>
          <textarea
            id="withdraw-reason"
            name="reason"
            required
            minLength={5}
            maxLength={500}
            rows={3}
            placeholder="Ex. : candidature retirée par la nominée"
            className="field mt-1.5"
          />
          {withdrawState?.error && <p className="mt-3 text-sm font-medium text-danger">{withdrawState.error}</p>}
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => withdrawRef.current?.close()} className="btn btn-ghost">
              Annuler
            </button>
            <button type="submit" disabled={withdrawing} className="btn bg-danger text-white hover:bg-danger/90">
              {withdrawing ? "Retrait…" : "Retirer"}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}

function Field({ label, name, defaultValue, max, required }: { label: string; name: string; defaultValue: string | null; max: number; required?: boolean }) {
  return (
    <label className="mt-4 block text-sm font-semibold">
      {label}
      <input name={name} defaultValue={defaultValue ?? ""} maxLength={max} required={required} className="field mt-1.5 font-normal" />
    </label>
  );
}

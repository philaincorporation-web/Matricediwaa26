"use client";

import { useActionState, useEffect, useRef } from "react";
import { FICHE_FIELDS, FICHE_STATUSES, type FicheFieldKey } from "@/lib/fiche-fields";
import { restoreNominationAction, updateFicheAction, withdrawNominationAction } from "./admin-actions";
import { PosterUploader } from "./poster-uploader";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Africa/Libreville" });

/** Contenu actuel de la fiche technique, pour préremplir le formulaire (sans les mentions de travail). */
export type FicheDefaults = {
  displayName: string;
  code: string | null;
  country: string | null;
  structure: string | null;
  domain: string | null;
  presentation: string | null;
  status: string | null;
  fields: Partial<Record<FicheFieldKey, string>>;
  /** Fiche reliée à un dossier du Drive. */
  fromDrive: boolean;
};

const GROUPS: { title: string; keys: FicheFieldKey[] }[] = [
  { title: "Parcours et expertise", keys: ["profession", "competences", "experiences", "certifications"] },
  { title: "Présence en ligne", keys: ["site", "portfolio", "projets"] },
];

/** Gestion de la nomination, réservée aux Super Admins et aux présidentes du jury. */
export function NomineeAdminPanel({
  nominationId,
  fiche,
  otherCategories,
  withdrawn,
  nameMax,
  posterThumb,
}: {
  nominationId: string;
  fiche: FicheDefaults;
  otherCategories: number;
  withdrawn: { at: string; reason: string | null } | null;
  nameMax: number;
  posterThumb: string | null;
}) {
  const editRef = useRef<HTMLDialogElement>(null);
  const withdrawRef = useRef<HTMLDialogElement>(null);
  const [editState, editAction, editing] = useActionState(updateFicheAction, undefined);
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
          Compléter la fiche technique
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
      <PosterUploader nominationId={nominationId} currentThumb={posterThumb} currentCode={fiche.code} />

      <dialog
        ref={editRef}
        aria-labelledby="edit-fiche-title"
        className="m-auto w-[min(44rem,calc(100vw-1.5rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        <form action={editAction} className="max-h-[88dvh] overflow-y-auto p-5 sm:p-7">
          <input type="hidden" name="nominationId" value={nominationId} />
          <p className="eyebrow">Fiche technique DIWAA 2026</p>
          <h3 id="edit-fiche-title" className="mt-1 text-lg font-bold">
            {fiche.displayName}
          </h3>
          <p className="mt-1 text-xs text-muted">
            Ce que vous saisissez ici s&apos;affiche dans le dossier, pour les jurés de la catégorie.
            {fiche.fromDrive && " Une fois enregistrée, la fiche n'est plus remplacée par l'import du Drive (les pièces du Drive, elles, restent synchronisées)."}
          </p>

          <Group title="Identité">
            <Field label="Nom affiché" name="displayName" defaultValue={fiche.displayName} max={nameMax} required wide />
            {otherCategories > 0 && (
              <p className="-mt-1 text-xs text-muted sm:col-span-2">
                Le nom vaut aussi pour {otherCategories} autre{otherCategories > 1 ? "s" : ""} catégorie{otherCategories > 1 ? "s" : ""} ; le reste de la
                fiche est propre à cette catégorie.
              </p>
            )}
            <Field label="Code de nomination" name="code" defaultValue={fiche.code} max={40} placeholder="Ex. : FACMA01" mono />
            <Field label="Pays" name="country" defaultValue={fiche.country} max={120} placeholder="Ex. : Gabon" />
            <Field label="Structure ou marque" name="structure" defaultValue={fiche.structure} max={200} />
            <Field label="Domaine d'activité" name="domain" defaultValue={fiche.domain} max={300} />
          </Group>

          <Group title="Profil">
            <Area label="Présentation" name="presentation" defaultValue={fiche.presentation} max={4000} rows={5} />
          </Group>

          {GROUPS.map((g) => (
            <Group key={g.title} title={g.title}>
              {g.keys.map((key) => {
                const f = FICHE_FIELDS.find((x) => x.key === key)!;
                return f.max > 500 ? (
                  <Area key={key} label={f.title} name={key} defaultValue={fiche.fields[key] ?? null} max={f.max} rows={key === "experiences" ? 5 : 3} />
                ) : (
                  <Field key={key} label={f.title} name={key} defaultValue={fiche.fields[key] ?? null} max={f.max} wide={key !== "site"} />
                );
              })}
            </Group>
          ))}

          <Group title="Avancement">
            <fieldset className="flex flex-wrap gap-2 sm:col-span-2">
              <legend className="sr-only">Avancement de la fiche</legend>
              {FICHE_STATUSES.map((s) => (
                <label key={s} className="flex cursor-pointer items-center gap-2 rounded-full bg-ground px-4 py-2 font-semibold has-[:checked]:bg-ink has-[:checked]:text-white">
                  <input type="radio" name="status" value={s} defaultChecked={(fiche.status ?? "En cours") === s} className="sr-only" />
                  {s}
                </label>
              ))}
            </fieldset>
          </Group>

          {editState?.error && <p className="mt-4 text-sm font-medium text-danger">{editState.error}</p>}
          <div className="sticky bottom-0 -mx-5 mt-6 flex flex-col-reverse gap-2 bg-card px-5 pt-3 sm:-mx-7 sm:flex-row sm:justify-end sm:px-7">
            <button type="button" onClick={() => editRef.current?.close()} className="btn btn-ghost">
              Annuler
            </button>
            <button type="submit" disabled={editing} className="btn btn-primary">
              {editing ? "Enregistrement…" : "Enregistrer la fiche"}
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
            Retirer {fiche.displayName} de cette catégorie ?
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

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mt-6 border-t border-line pt-4">
      <legend className="pr-2 text-xs font-semibold uppercase tracking-wider text-gold-ink">{title}</legend>
      <div className="mt-2 grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Field({
  label,
  name,
  defaultValue,
  max,
  required,
  placeholder,
  wide,
  mono,
}: {
  label: string;
  name: string;
  defaultValue: string | null;
  max: number;
  required?: boolean;
  placeholder?: string;
  wide?: boolean;
  mono?: boolean;
}) {
  return (
    <label className={`block text-sm font-semibold ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      <input
        name={name}
        defaultValue={defaultValue ?? ""}
        maxLength={max}
        required={required}
        placeholder={placeholder}
        className={`field mt-1.5 font-normal ${mono ? "font-mono uppercase" : ""}`}
      />
    </label>
  );
}

function Area({ label, name, defaultValue, max, rows }: { label: string; name: string; defaultValue: string | null; max: number; rows: number }) {
  return (
    <label className="block text-sm font-semibold sm:col-span-2">
      {label}
      <textarea name={name} defaultValue={defaultValue ?? ""} maxLength={max} rows={rows} className="field mt-1.5 font-normal" />
    </label>
  );
}

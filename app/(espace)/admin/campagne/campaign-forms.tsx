"use client";

import { useActionState, useState } from "react";
import { changeCampaignStatus, saveSpecificCriterion } from "./actions";

const STATUS_LABELS: Record<string, string> = {
  preparation: "En préparation",
  open: "Notation ouverte",
  closed: "Clôturée",
  counting_authorized: "Dépouillement autorisé",
  results_validated: "Résultats validés",
  results_published: "Résultats publiés",
};

const TRANSITION_LABELS: Record<string, { label: string; confirm: string }> = {
  open: {
    label: "Ouvrir la notation",
    confirm: "Ouvrir la notation ? Les membres du jury pourront saisir et soumettre leurs évaluations.",
  },
  closed: {
    label: "Clôturer la notation",
    confirm: "Clôturer la notation ? Plus aucune évaluation ne pourra être saisie ni soumise.",
  },
};

export function CampaignStatusForm({
  campaignId,
  status,
  transitions,
  missingSpecific = 0,
  totalCategories = 0,
}: {
  campaignId: string;
  status: string;
  transitions: string[];
  /** Catégories sans critère spécifique : elles resteront fermées même notation ouverte. */
  missingSpecific?: number;
  totalCategories?: number;
}) {
  const [state, action, pending] = useActionState(changeCampaignStatus, undefined);
  return (
    <form action={action} className="mt-3 flex flex-wrap items-center gap-3">
      <input type="hidden" name="campaignId" value={campaignId} />
      <span className="text-sm text-muted">Statut actuel :</span>
      <span className={`pill ${status === "open" ? "bg-success/10 text-success" : "bg-champagne text-gold-ink"}`}>
        {STATUS_LABELS[status] ?? status}
      </span>
      <span className="flex-1" />
      {transitions.map((to) => {
        const base = TRANSITION_LABELS[to] ?? { label: STATUS_LABELS[to] ?? to, confirm: "Confirmer ?" };
        const t =
          to === "open" && missingSpecific > 0
            ? {
                ...base,
                confirm: `${base.confirm}

Attention : ${missingSpecific} catégorie(s) sur ${totalCategories} n'ont pas de critère spécifique et resteront fermées à la saisie.`,
              }
            : base;
        return (
          <button
            key={to}
            type="submit"
            name="to"
            value={to}
            disabled={pending}
            onClick={(e) => {
              if (!window.confirm(t.confirm)) e.preventDefault();
            }}
            className={to === "open" ? "btn btn-gold" : "btn btn-ghost"}
          >
            {(status === "closed" && to === "open") ? "Rouvrir la notation" : t.label}
          </button>
        );
      })}
      {(status === "preparation" || status === "open" || status === "closed") && missingSpecific > 0 && (
        <p className="w-full rounded-xl bg-danger/10 px-4 py-2.5 text-sm font-medium text-danger">
          {missingSpecific === totalCategories
            ? "Aucun critère spécifique n'est défini : même notation ouverte, les jurés ne peuvent noter aucune catégorie."
            : `${missingSpecific} catégorie(s) sans critère spécifique : elles restent fermées à la saisie.`}{" "}
          Renseignez-les ci-dessous.
        </p>
      )}
      {state?.error && <p className="w-full text-sm font-medium text-danger">{state.error}</p>}
    </form>
  );
}

export function SpecificCriterionForm({
  categoryId,
  number,
  name,
  label,
  description,
  labelMax,
  descriptionMax,
}: {
  categoryId: string;
  number: number;
  name: string;
  label: string | null;
  description: string | null;
  labelMax: number;
  descriptionMax: number;
}) {
  const [state, action, pending] = useActionState(saveSpecificCriterion, undefined);
  const [editing, setEditing] = useState(!label);
  const [lastOkAt, setLastOkAt] = useState<number | undefined>();
  if (state?.ok && state.at !== lastOkAt) {
    setLastOkAt(state.at);
    setEditing(false);
  }

  const num = String(number).padStart(2, "0");

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,20rem)_1fr]">
      <p className="text-sm">
        <span className="mr-2 font-extrabold text-gold-ink tabular-nums">{num}</span>
        <span className="font-semibold">{name}</span>
      </p>

      {!editing && label ? (
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{label}</p>
            {description && <p className="text-sm text-muted">{description}</p>}
          </div>
          <button type="button" onClick={() => setEditing(true)} className="btn btn-ghost !px-3 !py-1.5 text-xs">
            Modifier
          </button>
        </div>
      ) : (
        <form action={action} className="space-y-2">
          <input type="hidden" name="categoryId" value={categoryId} />
          <label className="sr-only" htmlFor={`label-${categoryId}`}>
            Intitulé du critère spécifique, catégorie {num}
          </label>
          <input
            id={`label-${categoryId}`}
            name="label"
            required
            minLength={3}
            maxLength={labelMax}
            defaultValue={label ?? ""}
            placeholder="Intitulé officiel du critère spécifique"
            className="field !py-2"
          />
          <label className="sr-only" htmlFor={`desc-${categoryId}`}>
            Description, catégorie {num}
          </label>
          <textarea
            id={`desc-${categoryId}`}
            name="description"
            rows={2}
            maxLength={descriptionMax}
            defaultValue={description ?? ""}
            placeholder="Description (facultative)"
            className="field !py-2"
          />
          <div className="flex items-center gap-2">
            <button type="submit" disabled={pending} className="btn btn-primary !px-4 !py-2 text-xs">
              {pending ? "Enregistrement…" : "Enregistrer"}
            </button>
            {label && (
              <button type="button" onClick={() => setEditing(false)} className="btn btn-ghost !px-4 !py-2 text-xs">
                Annuler
              </button>
            )}
            {state?.error && <p className="text-xs font-medium text-danger">{state.error}</p>}
          </div>
        </form>
      )}
    </div>
  );
}

"use client";

import { useActionState, useRef } from "react";
import type { CellStatus } from "@/lib/tracking-service";
import { manageRecusalAction, reopenAction } from "../actions";

const CELL: Record<CellStatus, { label: string; dot: string; legend: string }> = {
  todo: { label: "À évaluer", dot: "bg-sand", legend: "bg-sand" },
  draft: { label: "Brouillon", dot: "bg-gold-soft", legend: "bg-gold-soft" },
  reopened: { label: "Rouverte", dot: "bg-gold-soft ring-2 ring-gold ring-offset-2 ring-offset-card", legend: "bg-gold-soft ring-1 ring-gold" },
  submitted: { label: "Soumise", dot: "bg-gold", legend: "bg-gold" },
  resubmitted: { label: "Corrigée et resoumise", dot: "bg-success", legend: "bg-success" },
  recused: { label: "Récusation", dot: "border-2 border-dashed border-faint", legend: "border border-dashed border-faint" },
};

export function StatusDot({ status, label }: { status: CellStatus; label: string }) {
  const c = CELL[status];
  return (
    <span className="inline-grid size-7 place-items-center" title={`${label} : ${c.label}`}>
      <span aria-hidden className={`size-3.5 rounded-full ${c.dot}`} />
      <span className="sr-only">{c.label}</span>
    </span>
  );
}

export function CellLegend() {
  const order: CellStatus[] = ["todo", "draft", "submitted", "reopened", "resubmitted", "recused"];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {order.map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <span aria-hidden className={`size-2.5 rounded-full ${CELL[s].legend}`} />
          {CELL[s].label}
        </li>
      ))}
    </ul>
  );
}

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Libreville" });

export type Mode = "reopen" | "declare" | "lift";

const MODE_TEXT: Record<Mode, { eyebrow: string; title: string; hint: string }> = {
  reopen: {
    eyebrow: "Correction après soumission",
    title: "Rouvrir l'évaluation ?",
    hint: "L'ancienne version est conservée et la réouverture est journalisée. Les notes ne sont pas affichées.",
  },
  declare: {
    eyebrow: "Conflit d'intérêts",
    title: "Enregistrer une récusation ?",
    hint: "Le juré ne pourra plus évaluer cette nomination ; un éventuel brouillon sera supprimé. Le juré est notifié.",
  },
  lift: {
    eyebrow: "Conflit d'intérêts",
    title: "Lever la récusation ?",
    hint: "La nomination redevient à évaluer pour ce juré, qui en est notifié.",
  },
};

export function ManageCell({
  mode,
  status,
  nominationId,
  jurorId,
  evaluationId,
  nominee,
  juror,
  submittedAt,
  recusalReason,
}: {
  mode: Mode;
  status: CellStatus;
  nominationId: string;
  jurorId: string;
  evaluationId: string | null;
  nominee: string;
  juror: string;
  submittedAt: string | null;
  recusalReason: string | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [reopenState, reopen, reopening] = useActionState(reopenAction, undefined);
  const [recusalState, manage, managing] = useActionState(manageRecusalAction, undefined);
  const state = mode === "reopen" ? reopenState : recusalState;
  const pending = reopening || managing;
  const text = MODE_TEXT[mode];
  const success = mode === "reopen" ? (reopenState?.ok ? `${juror} a été notifié(e) et peut corriger puis resoumettre.` : null) : (recusalState?.ok ?? null);

  return (
    <>
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        className="inline-grid size-7 place-items-center rounded-full hover:bg-sand"
        title={`${nominee} — ${juror} : ${CELL[status].label}`}
      >
        <span aria-hidden className={`size-3.5 rounded-full ${CELL[status].dot}`} />
        <span className="sr-only">
          {CELL[status].label} — {text.title} ({juror}, {nominee})
        </span>
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={`cell-${nominationId}-${jurorId}`}
        className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-left text-ink backdrop:bg-night/60"
      >
        {success ? (
          <div className="p-6">
            <p className="font-semibold text-success">C&apos;est fait.</p>
            <p className="mt-1 text-sm text-muted">{success}</p>
            <div className="mt-6 flex justify-end">
              <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-primary">
                Fermer
              </button>
            </div>
          </div>
        ) : (
          <form action={mode === "reopen" ? reopen : manage} className="p-6">
            {mode === "reopen" ? (
              <input type="hidden" name="evaluationId" value={evaluationId ?? ""} />
            ) : (
              <>
                <input type="hidden" name="nominationId" value={nominationId} />
                <input type="hidden" name="jurorId" value={jurorId} />
                <input type="hidden" name="intent" value={mode} />
              </>
            )}
            <p className="eyebrow">{text.eyebrow}</p>
            <h3 id={`cell-${nominationId}-${jurorId}`} className="mt-1 text-lg font-bold">
              {text.title}
            </h3>
            <dl className="mt-4 space-y-1 rounded-xl bg-ground px-4 py-3 text-sm">
              <Row label="Nomination" value={nominee} />
              <Row label="Juré" value={juror} />
              <Row label="Statut" value={CELL[status].label} />
              {submittedAt && <Row label="Soumise le" value={dateFormat.format(new Date(submittedAt))} />}
              {recusalReason && <Row label="Motif" value={recusalReason} />}
            </dl>

            {mode !== "lift" && (
              <>
                <label htmlFor={`reason-${nominationId}-${jurorId}`} className="mt-4 block text-sm font-semibold">
                  Motif (obligatoire)
                </label>
                <textarea
                  id={`reason-${nominationId}-${jurorId}`}
                  name="reason"
                  required
                  minLength={mode === "reopen" ? 10 : 5}
                  maxLength={500}
                  rows={3}
                  placeholder={mode === "reopen" ? "Ex. : erreur de saisie signalée par le juré le…" : "Ex. : lien familial signalé…"}
                  className="field mt-1.5"
                />
              </>
            )}
            <p className="mt-2 text-xs text-muted">{text.hint}</p>
            {state?.error && <p className="mt-3 text-sm font-medium text-danger">{state.error}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-ghost">
                Annuler
              </button>
              <button type="submit" disabled={pending} className="btn btn-primary">
                {pending ? "Enregistrement…" : mode === "reopen" ? "Rouvrir pour correction" : mode === "declare" ? "Enregistrer la récusation" : "Lever la récusation"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="text-right font-semibold">{value}</dd>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { DotScale } from "@/components/dot-scale";
import { computeEvaluation, formatPoints, type Scores } from "@/lib/scoring/compute";
import { SCALE, type Criterion } from "@/lib/scoring/matrix";
import { saveEvaluationAction } from "./actions";

type Status = "todo" | "draft" | "submitted" | "resubmitted" | "reopened";

const STATUS_PILL: Record<Status, { label: string; className: string }> = {
  todo: { label: "À évaluer", className: "bg-ground text-muted" },
  draft: { label: "Brouillon", className: "bg-champagne text-gold-ink" },
  reopened: { label: "Rouverte pour correction", className: "bg-champagne text-gold-ink" },
  submitted: { label: "Soumise", className: "bg-success/10 text-success" },
  resubmitted: { label: "Corrigée et resoumise", className: "bg-success/10 text-success" },
};

export type Journey = {
  /** Famille de la catégorie en cours : Structure, Technique ou Influence. */
  group: string;
  category: number;
  /** Nominations soumises par le juré dans cette catégorie, sur celles qu'il doit noter. */
  done: number;
  total: number;
  next: { number: number; name: string; group: string; sameGroup: boolean } | null;
};

const pad = (n: number) => String(n).padStart(2, "0");

/** Message affiché après une soumission : où en est le juré, et ce qui l'attend. */
function journeyMessage(j: Journey): { title: string; text: string } {
  const remaining = Math.max(0, j.total - j.done);
  if (remaining > 0) {
    return {
      title: `Famille ${j.group} · Catégorie ${pad(j.category)}`,
      text: `Évaluation enregistrée. Il vous reste ${remaining} nomination${remaining > 1 ? "s" : ""} à noter dans cette catégorie.`,
    };
  }
  if (!j.next) {
    return { title: `Catégorie ${pad(j.category)} terminée`, text: "Toutes vos catégories sont notées. Merci pour votre travail !" };
  }
  if (j.next.sameGroup) {
    return {
      title: `Catégorie ${pad(j.category)} terminée`,
      text: `Vous restez dans la famille ${j.group}. Suite : catégorie ${pad(j.next.number)}, ${j.next.name}.`,
    };
  }
  return {
    title: `Catégorie ${pad(j.category)} terminée · nouvelle famille`,
    text: `Vous quittez la famille ${j.group} et passez à la famille ${j.next.group}, avec la catégorie ${pad(j.next.number)} : ${j.next.name}. Les pondérations changent.`,
  };
}

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Libreville" });

export function EvaluationForm({
  nominationId,
  nomineeName,
  criteria,
  initialScores,
  initialComment,
  status,
  submittedAt,
  officialTotal,
  blockedReason,
  readOnlyForStaff,
  nextHref,
  nextCategoryHref,
  journey,
  commentMax,
  consultation,
  missingItems,
  pendingJustification,
  justificationMin,
  justificationMax,
}: {
  nominationId: string;
  nomineeName: string;
  criteria: Criterion[];
  initialScores: Scores;
  initialComment: string;
  status: Status;
  submittedAt: string | null;
  officialTotal: number | null;
  blockedReason: string | null;
  readOnlyForStaff: boolean;
  nextHref: string;
  /** Première nomination à noter dans la catégorie suivante du juré ; null s'il n'y en a plus. */
  nextCategoryHref: string | null;
  journey: Journey;
  commentMax: number;
  consultation: { available: boolean; total: number; opened: number; ficheOpened: boolean; consulted: boolean };
  /** Éléments du dossier pas encore ouverts : rappelés au juré, sans bloquer la soumission. */
  missingItems: { target: string; label: string }[];
  /** Mêmes notes partout dans la catégorie : justification en attente de validation. */
  pendingJustification: boolean;
  justificationMin: number;
  justificationMax: number;
}) {
  const [scores, setScores] = useState<Scores>(initialScores);
  const [comment, setComment] = useState(initialComment);
  const [dirty, setDirty] = useState(false);
  const [state, action, pending] = useActionState(saveEvaluationAction, undefined);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [justification, setJustification] = useState("");

  const locked = status === "submitted" || status === "resubmitted";
  const editable = !locked && !blockedReason && !readOnlyForStaff;
  const preview = computeEvaluation(scores, criteria);

  // Après un enregistrement réussi, la page est rafraîchie par le serveur : on lève l'alerte de sortie.
  const [lastSavedAt, setLastSavedAt] = useState<number | undefined>();
  if (state?.saved && state.at !== lastSavedAt) {
    setLastSavedAt(state.at);
    setDirty(false);
  }

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Une pièce s'ouvre dans un autre onglet : au retour sur la page, la liste des éléments à ouvrir est relue.
  const waitingForDossier = editable && missingItems.length > 0;
  useEffect(() => {
    if (!waitingForDossier) return;
    const reload = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", reload);
    return () => {
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", reload);
    };
  }, [waitingForDossier, router]);

  const needsJustification = state?.needsJustification;
  const openHref = (target: string) => `/api/dossiers/${nominationId}/ouvrir?cible=${encodeURIComponent(target)}`;

  const pill = STATUS_PILL[status];
  const categoryDone = journey.total > 0 && journey.done >= journey.total;
  const changesGroup = categoryDone && Boolean(journey.next) && !journey.next!.sameGroup;
  const journeyInfo = journey.total > 0 ? journeyMessage(journey) : null;

  return (
    <form id="evaluation-form" action={action} className="min-w-0 space-y-4">
      <input type="hidden" name="nominationId" value={nominationId} />

      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Grille d&apos;évaluation · Famille {journey.group}</p>
          <h2 className="mt-1 text-2xl font-bold">Notez chaque critère de 1 à 5</h2>
          {!readOnlyForStaff && journey.total > 0 && (
            <p className="mt-1 text-sm text-muted">
              Catégorie {pad(journey.category)} : {journey.done} sur {journey.total} nomination{journey.total > 1 ? "s" : ""} notée
              {journey.done > 1 ? "s" : ""}. Pondérations de la famille {journey.group}.
            </p>
          )}
        </div>
        {!readOnlyForStaff && <span className={`pill ${pill.className}`}>{pill.label}</span>}
      </header>

      {readOnlyForStaff && (
        <Notice tone="info">
          Seuls les membres du jury notent. Les notes ne sont pas visibles depuis cette page.
        </Notice>
      )}
      {!readOnlyForStaff && blockedReason && !locked && <Notice tone="info">{blockedReason}</Notice>}
      {locked && submittedAt && (
        <Notice tone="success">
          Vous avez soumis cette évaluation le {dateFormat.format(new Date(submittedAt))}. Pour la corriger, demandez à
          l&apos;organisation de la rouvrir.
        </Notice>
      )}
      {status === "reopened" && (
        <Notice tone="info">
          L&apos;organisation a rouvert cette évaluation. Corrigez vos notes, puis soumettez-la de nouveau.
        </Notice>
      )}
      {waitingForDossier && (
        <div role="status" className="rounded-2xl bg-champagne px-5 py-3 text-sm">
          <p className="font-semibold">
            Pensez à ouvrir tout le dossier avant de noter : {missingItems.length === 1 ? "1 élément n'a pas encore été ouvert" : `${missingItems.length} éléments n'ont pas encore été ouverts`}.
          </p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {missingItems.map((m) => (
              <li key={m.target}>
                <a href={openHref(m.target)} target="_blank" rel="noopener noreferrer" className="pill bg-white font-semibold hover:bg-ground">
                  {m.label} <span aria-hidden>↗</span>
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">La liste se met à jour quand vous revenez sur cette page.</p>
        </div>
      )}
      {locked && pendingJustification && (
        <Notice tone="info">
          Vous avez donné les mêmes notes à toutes les nominées de cette catégorie. Votre justification attend la décision d&apos;une présidente
          ou d&apos;un Super Admin : ces votes ne comptent pas encore.
        </Notice>
      )}
      {state?.error && !needsJustification && <Notice tone="danger">{state.error}</Notice>}
      {needsJustification && editable && (
        <div className="card space-y-3 p-5 ring-2 ring-gold">
          <p className="font-semibold">Mêmes notes pour toutes les nominées</p>
          <p className="text-sm text-muted">{state?.error}</p>
          <p className="text-sm">
            Notes données aux {needsJustification.count} nominées :{" "}
            <strong className="tabular-nums">
              {criteria.map((c) => `${needsJustification.scores[c.code] ?? "—"}`).join(" · ")}
            </strong>{" "}
            <span className="text-xs text-muted">({criteria.map((c) => c.label).join(", ")})</span>
          </p>
          <label htmlFor="justification" className="block text-sm font-semibold">
            Votre justification
          </label>
          <textarea
            id="justification"
            name="justification"
            rows={4}
            minLength={justificationMin}
            maxLength={justificationMax}
            value={justification}
            onChange={(e) => setJustification(e.target.value)}
            className="field resize-y"
            placeholder="Pourquoi ces nominées méritent-elles exactement les mêmes notes ?"
          />
          <p className="text-xs text-muted">
            {justificationMin} caractères minimum. Si elle est refusée, vos notes de la catégorie seront rouvertes pour correction. Vous pouvez aussi
            changer une note ci-dessous au lieu de justifier.
          </p>
          <button
            type="submit"
            name="intent"
            value="submit"
            disabled={pending || justification.trim().length < justificationMin}
            className="btn btn-primary"
          >
            {pending ? "Soumission…" : "Soumettre avec cette justification"}
          </button>
        </div>
      )}
      {state?.saved === "submitted" && state.justificationPending && (
        <Notice tone="info">Justification transmise. Vos votes de cette catégorie compteront une fois la justification acceptée.</Notice>
      )}
      {state?.saved === "draft" && !state.error && !dirty && <Notice tone="success">Brouillon enregistré.</Notice>}
      {state?.saved === "submitted" && state.alreadySubmitted && (
        <Notice tone="info">Cette évaluation avait déjà été soumise : rien n&apos;a été modifié.</Notice>
      )}

      {!readOnlyForStaff && (
        <ol className="space-y-3">
          {criteria.map((c, i) => {
            const line = preview.lines.find((l) => l.code === c.code);
            return (
              <li key={c.code} className="card p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
                  <div className="min-w-0 flex-1 basis-72">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-gold-ink tabular-nums">{i + 1}.</span>
                      <span className="font-bold">{c.label}</span>
                      <span className="pill bg-ground !px-2 !py-0 text-muted">{c.weight} %</span>
                      {c.code === "specific" && <span className="pill bg-champagne !px-2 !py-0 text-gold-ink">Spécifique</span>}
                    </p>
                    <p className="mt-1 text-sm text-muted">{c.description}</p>
                  </div>
                  <div className="flex items-start gap-4">
                    <DotScale
                      name={`score_${c.code}`}
                      label={`Note pour ${c.label}`}
                      value={scores[c.code]}
                      disabled={!editable}
                      onChange={(v) => {
                        setScores((s) => ({ ...s, [c.code]: v }));
                        setDirty(true);
                      }}
                    />
                    <p className="w-16 pt-3 text-right text-sm font-bold tabular-nums" aria-label={`Score pondéré ${c.label}`}>
                      {line ? formatPoints(line.weighted) : "—"}
                      <span className="block text-[0.6875rem] font-medium text-muted">/ {c.weight}</span>
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {!readOnlyForStaff && (
        <div className="card p-5">
          <label htmlFor="comment" className="text-sm font-semibold">
            Commentaire privé <span className="font-normal text-muted">(facultatif)</span>
          </label>
          <p className="text-xs text-muted">
            Visible uniquement par vous, puis par l&apos;organisation lors du dépouillement. Pour échanger avec les autres membres du jury,
            utilisez la discussion plus bas.
          </p>
          <textarea
            id="comment"
            name="comment"
            rows={3}
            maxLength={commentMax}
            disabled={!editable}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
              setDirty(true);
            }}
            className="field mt-2 resize-y"
          />
        </div>
      )}

      {!readOnlyForStaff && (
        // Barre de synthèse collante : total indicatif et actions toujours visibles, y compris sur mobile.
        <div className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[1.75rem] bg-night p-4 text-white shadow-[0_12px_32px_-12px_rgb(2_31_34/0.6)] sm:pl-6">
          <div className="mr-auto pl-2 sm:pl-0">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-gold">
              {locked ? "Total officiel" : "Total indicatif"}
            </p>
            <p className="text-3xl font-extrabold tabular-nums" aria-live="polite">
              {formatPoints(locked && officialTotal !== null ? officialTotal : preview.total)}
              <span className="text-base font-semibold text-white/60"> / 100</span>
            </p>
            {!locked && (
              <p className="text-xs text-white/70">
                {preview.complete
                  ? "Les cinq critères sont notés."
                  : `${preview.missing.length} critère${preview.missing.length > 1 ? "s" : ""} à noter`}
              </p>
            )}
          </div>

          {editable && (
            // Téléphone : boutons en pleine largeur sous le total ; plus grand : alignés à droite.
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <button
                type="submit"
                name="intent"
                value="draft"
                disabled={pending || !dirty}
                className="btn bg-white/10 text-white hover:bg-white/20"
              >
                {pending ? "Enregistrement…" : "Enregistrer le brouillon"}
              </button>
              <button
                type="button"
                disabled={pending || !preview.complete}
                onClick={() => dialogRef.current?.showModal()}
                className="btn btn-gold"
              >
                Vérifier et soumettre
              </button>
            </div>
          )}
          {!editable && !locked && blockedReason && (
            <p className="flex max-w-md items-start gap-2 rounded-2xl bg-white/10 px-4 py-2.5 text-sm">
              <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-gold" />
              <span>
                <strong className="block text-gold">Notation impossible pour le moment</strong>
                {blockedReason}
              </span>
            </p>
          )}
          {locked && (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              {(!categoryDone || !nextCategoryHref) && (
                <Link href={nextHref} className={categoryDone ? "btn bg-white/10 text-white hover:bg-white/20" : "btn btn-gold"}>
                  Nomination suivante →
                </Link>
              )}
              {nextCategoryHref && (
                <Link href={nextCategoryHref} className={categoryDone ? "btn btn-gold" : "btn bg-white/10 text-white hover:bg-white/20"}>
                  {journey.next && !journey.next.sameGroup ? `Famille ${journey.next.group} →` : "Catégorie suivante →"}
                </Link>
              )}
            </div>
          )}
          {locked && journeyInfo && (
            // Repère après chaque soumission : famille en cours, fin de catégorie, changement de famille.
            <p role="status" className="order-first flex w-full items-start gap-2.5 rounded-2xl bg-white/10 px-4 py-2.5 text-sm">
              <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${changesGroup ? "bg-champagne" : "bg-gold"}`} />
              <span className="min-w-0">
                <strong className="block text-gold">{journeyInfo.title}</strong>
                {journeyInfo.text}
              </span>
            </p>
          )}
        </div>
      )}

      {/* Confirmation avant la soumission définitive. */}
      <dialog
        ref={dialogRef}
        aria-labelledby="confirm-title"
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-[1.5rem] bg-card p-0 text-ink backdrop:bg-night/60"
      >
        <div className="p-6">
          <p className="eyebrow">Confirmation</p>
          <h3 id="confirm-title" className="mt-1 text-lg font-bold">
            Soumettre l&apos;évaluation de {nomineeName} ?
          </h3>
          <p className="mt-1 text-sm text-muted">Famille {journey.group} : pondérations propres à cette famille.</p>
          <ul className="mt-4 divide-y divide-line text-sm">
            {criteria.map((c) => {
              const line = preview.lines.find((l) => l.code === c.code);
              const label = SCALE.find((s) => s.value === line?.score)?.label;
              return (
                <li key={c.code} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate">{c.label}</span>
                  <span className="shrink-0 text-right tabular-nums">
                    <strong>{line?.score ?? "—"}/5</strong>
                    <span className="ml-2 text-xs text-muted">{label}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 flex items-baseline justify-between rounded-xl bg-ground px-4 py-3">
            <span className="text-sm font-semibold">Total</span>
            <span className="text-2xl font-extrabold tabular-nums">{formatPoints(preview.total)} / 100</span>
          </p>
          {consultation.available && (
            <p
              className={`mt-3 rounded-xl px-4 py-2 text-xs font-medium ${missingItems.length === 0 ? "bg-success/10 text-success" : "bg-champagne text-ink"}`}
            >
              {missingItems.length === 0
                ? "Dossier entièrement consulté."
                : `${missingItems.length} élément${missingItems.length > 1 ? "s" : ""} du dossier non ouvert${missingItems.length > 1 ? "s" : ""} : ${missingItems.map((m) => m.label).join(", ")}. Vous pouvez soumettre quand même.`}
            </p>
          )}
          <p className="mt-3 text-xs text-muted">
            Une fois soumise, l&apos;évaluation ne peut plus être modifiée sans l&apos;accord de l&apos;organisation.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={() => dialogRef.current?.close()} className="btn btn-ghost">
              Revenir
            </button>
            <button
              type="submit"
              form="evaluation-form"
              name="intent"
              value="submit"
              disabled={pending}
              onClick={() => {
                // Laisse le formulaire partir avant de fermer la boîte de dialogue.
                setTimeout(() => dialogRef.current?.close(), 0);
              }}
              className="btn btn-primary"
            >
              {pending ? "Soumission…" : "Confirmer la soumission"}
            </button>
          </div>
        </div>
      </dialog>
    </form>
  );
}

function Notice({ tone, children }: { tone: "info" | "success" | "danger"; children: React.ReactNode }) {
  const styles = {
    info: "bg-champagne text-ink",
    success: "bg-success/10 text-success",
    danger: "bg-danger/10 text-danger",
  }[tone];
  return (
    <p role={tone === "danger" ? "alert" : "status"} className={`rounded-2xl px-5 py-3 text-sm font-medium ${styles}`}>
      {children}
    </p>
  );
}

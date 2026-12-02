"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { remindAction } from "./quorum-actions";

export type QuorumRowView = { categoryNumber: number; categoryName: string; nominationId: string; nominee: string; submitted: number; expected: number };
export type LateJurorView = {
  id: string;
  name: string;
  missing: { categoryNumber: number; nominee: string; href: string }[];
  lastReminderAt: string | null;
  canRemind: boolean;
};

const pad = (n: number) => String(n).padStart(2, "0");
const timeFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Libreville" });

/** Même règle que le dépouillement : sans quorum, toutes les évaluations attendues ; sinon au moins ce nombre. */
const classified = (r: QuorumRowView, quorum: number | null) => r.submitted > 0 && (quorum === null ? r.submitted >= r.expected : r.submitted >= quorum);

/**
 * Aperçu : combien de nominées seraient classées selon le quorum choisi (comptes seulement, aucune moyenne).
 * Pour les Super Admins : jurés dont des évaluations manquent, avec relance.
 */
export function QuorumPanel({
  rows,
  currentQuorum,
  jurors,
  remindersOpen,
  status,
}: {
  rows: QuorumRowView[];
  currentQuorum: number | null;
  jurors: LateJurorView[] | null;
  remindersOpen: boolean;
  status: string;
}) {
  const maxExpected = Math.max(1, ...rows.map((r) => r.expected));
  const [quorum, setQuorum] = useState<number | null>(currentQuorum);
  const [showAll, setShowAll] = useState(false);

  const { ok, ko, byCategory } = useMemo(() => {
    const unranked = rows.filter((r) => !classified(r, quorum));
    const groups = new Map<number, { name: string; items: QuorumRowView[] }>();
    for (const r of unranked) {
      const g = groups.get(r.categoryNumber) ?? { name: r.categoryName, items: [] };
      g.items.push(r);
      groups.set(r.categoryNumber, g);
    }
    return { ok: rows.length - unranked.length, ko: unranked.length, byCategory: [...groups.entries()].sort((a, b) => a[0] - b[0]) };
  }, [rows, quorum]);

  const choices: (number | null)[] = [null, ...Array.from({ length: maxExpected }, (_, i) => maxExpected - i)];
  const shown = showAll ? byCategory : byCategory.slice(0, 4);

  return (
    <section className="card mb-6 p-5 sm:p-6">
      <p className="eyebrow">Aperçu du quorum</p>
      <h2 className="mt-1 text-xl font-bold">Combien de nominées seraient classées ?</h2>
      <p className="mt-1 text-sm text-muted">
        Choisissez un quorum pour voir l&apos;effet. Rien n&apos;est enregistré ici : le quorum se fixe plus haut, une fois le dépouillement autorisé.
      </p>

      <div role="radiogroup" aria-label="Quorum à tester" className="mt-4 flex flex-wrap gap-2">
        {choices.map((q) => (
          <button
            key={q ?? "all"}
            type="button"
            role="radio"
            aria-checked={quorum === q}
            onClick={() => setQuorum(q)}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold tabular-nums transition ${
              quorum === q ? "bg-night text-white" : "bg-ground text-muted hover:text-ink"
            }`}
          >
            {q === null ? "Tous les votes attendus" : `${q} minimum`}
            {q === currentQuorum && <span className="ml-1 text-xs font-normal opacity-70">(actuel)</span>}
          </button>
        ))}
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <p className="rounded-2xl bg-success/10 px-4 py-3">
          <span className="block text-3xl font-extrabold tabular-nums text-success">{ok}</span>
          <span className="text-sm font-medium">nominée{ok > 1 ? "s" : ""} classée{ok > 1 ? "s" : ""} sur {rows.length}</span>
        </p>
        <p className={`rounded-2xl px-4 py-3 ${ko > 0 ? "bg-champagne" : "bg-ground"}`}>
          <span className="block text-3xl font-extrabold tabular-nums">{ko}</span>
          <span className="text-sm font-medium">non classée{ko > 1 ? "s" : ""} (quorum non atteint)</span>
        </p>
      </div>

      {ko > 0 && (
        <div className="mt-5">
          <p className="text-sm font-semibold">Nominées non classées avec ce quorum</p>
          <ul className="mt-2 divide-y divide-line text-sm">
            {shown.map(([number, g]) => (
              <li key={number} className="py-2.5">
                <p className="font-medium">
                  Catégorie {pad(number)} <span className="font-normal text-muted">· {g.name}</span>
                </p>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {g.items.map((r) => (
                    <li key={r.nominationId} className="pill bg-ground !py-0.5 text-xs">
                      {r.nominee} <span className="ml-1 tabular-nums text-muted">{r.submitted}/{r.expected}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          {byCategory.length > 4 && (
            <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-2 text-sm font-semibold text-gold-ink hover:underline">
              {showAll ? "Réduire" : `Voir les ${byCategory.length} catégories`}
            </button>
          )}
        </div>
      )}

      {jurors && <LateJurors jurors={jurors} remindersOpen={remindersOpen} status={status} />}
    </section>
  );
}

function LateJurors({ jurors, remindersOpen, status }: { jurors: LateJurorView[]; remindersOpen: boolean; status: string }) {
  const [state, action, pending] = useActionState(remindAction, undefined);
  const [open, setOpen] = useState<string | null>(null);
  const anyToRemind = jurors.some((j) => j.canRemind);
  // Raison affichée sur les boutons grisés quand la notation n'est pas ouverte.
  const closedReason =
    status === "closed"
      ? "Notation clôturée : rouvrez-la depuis Paramètres de campagne pour pouvoir relancer."
      : status === "preparation"
        ? "Notation pas encore ouverte : les relances seront possibles à son ouverture."
        : "Dépouillement commencé : rouvrez d'abord la notation pour pouvoir relancer.";

  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Évaluations manquantes par juré</p>
          <p className="text-xs text-muted">Visible par les Super Admins. Une relance envoie une notification (et un e-mail si l&apos;envoi est en place).</p>
        </div>
        {jurors.length > 0 && (
          <form action={action}>
            <button
              type="submit"
              disabled={pending || !remindersOpen || !anyToRemind}
              title={remindersOpen ? undefined : closedReason}
              aria-describedby={remindersOpen ? undefined : "reminders-closed"}
              onClick={(e) => {
                if (!window.confirm(`Relancer les ${jurors.length} membres du jury qui ont des évaluations en attente ?`)) e.preventDefault();
              }}
              className="btn btn-gold !px-4 !py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending ? "Envoi…" : "Relancer tout le monde"}
            </button>
          </form>
        )}
      </div>

      {!remindersOpen && jurors.length > 0 && (
        <p id="reminders-closed" className="mt-3 flex items-start gap-2.5 rounded-2xl bg-champagne px-4 py-3 text-sm">
          <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-gold" />
          <span>
            <strong className="block">Relances indisponibles pour le moment</strong>
            {status === "closed"
              ? "La notation est clôturée. Pour que ces jurés puissent encore voter, rouvrez-la depuis Paramètres de campagne, puis relancez-les."
              : status === "preparation"
                ? "La notation n'est pas encore ouverte. Les relances seront possibles dès son ouverture."
                : "Le dépouillement a commencé : les jurés ne peuvent plus voter. Deux possibilités : fixer un quorum chiffré plus haut pour classer les nominées malgré les votes manquants, ou « Rouvrir la notation » (en haut de la page) pour laisser les retardataires voter, puis les relancer."}
          </span>
        </p>
      )}
      {state?.ok && <p className="mt-3 rounded-2xl bg-success/10 px-4 py-2.5 text-sm font-medium text-success">{state.ok}</p>}
      {state?.error && <p className="mt-3 rounded-2xl bg-danger/10 px-4 py-2.5 text-sm font-medium text-danger">{state.error}</p>}

      {jurors.length === 0 ? (
        <p className="mt-3 text-sm text-success">Tous les membres du jury ont soumis toutes leurs évaluations.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {jurors.map((j) => (
            <li key={j.id} className="py-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-semibold">{j.name}</p>
                  <p className="text-xs text-muted">
                    {j.missing.length} évaluation{j.missing.length > 1 ? "s" : ""} manquante{j.missing.length > 1 ? "s" : ""}
                    {j.lastReminderAt && ` · relancé le ${timeFormat.format(new Date(j.lastReminderAt))}`}
                  </p>
                </div>
                <button type="button" onClick={() => setOpen(open === j.id ? null : j.id)} className="text-sm font-semibold text-gold-ink hover:underline">
                  {open === j.id ? "Masquer" : "Voir le détail"}
                </button>
                <form action={action}>
                  <input type="hidden" name="userId" value={j.id} />
                  <button
                    type="submit"
                    disabled={pending || !j.canRemind}
                    title={!remindersOpen ? closedReason : j.canRemind ? undefined : "Déjà relancé dans l'heure"}
                    aria-describedby={remindersOpen ? undefined : "reminders-closed"}
                    className="btn btn-ghost !px-3 !py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {remindersOpen && !j.canRemind ? "Relancé" : "Relancer"}
                  </button>
                </form>
              </div>
              {open === j.id && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {j.missing.map((m) => (
                    <li key={m.href}>
                      <Link href={m.href} className="pill bg-ground !py-0.5 text-xs hover:bg-sand">
                        {pad(m.categoryNumber)} · {m.nominee}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

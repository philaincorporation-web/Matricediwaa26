"use client";

import { useState } from "react";
import { DotScale } from "@/components/dot-scale";
import { computeEvaluation, formatPoints, type Scores } from "@/lib/scoring/compute";
import { CATEGORY_GROUPS, criteriaForGroup, GROUP_LABELS, type CategoryGroup } from "@/lib/scoring/matrix";

export function Simulator() {
  const [scores, setScores] = useState<Scores>({});
  const [group, setGroup] = useState<CategoryGroup>("structure");
  const criteria = criteriaForGroup(group);
  const result = computeEvaluation(scores, criteria);
  const byCode = new Map(result.lines.map((l) => [l.code, l.weighted]));

  return (
    <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_16rem]">
      <div className="min-w-0">
      <div role="radiogroup" aria-label="Famille de la catégorie" className="flex flex-wrap gap-2">
        {CATEGORY_GROUPS.map((g) => (
          <button
            key={g}
            type="button"
            role="radio"
            aria-checked={group === g}
            onClick={() => setGroup(g)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${group === g ? "bg-night text-white" : "bg-ground text-muted hover:text-ink"}`}
          >
            {GROUP_LABELS[g]}
          </button>
        ))}
      </div>
      <ul className="mt-3 divide-y divide-line">
        {criteria.map((c) => (
          <li key={c.code} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
            <div className="min-w-48">
              <p className="text-sm font-semibold">{c.label}</p>
              <p className="text-xs text-muted">{c.weight} %</p>
            </div>
            <DotScale
              name={`sim-${c.code}`}
              label={`Note pour ${c.label}`}
              value={scores[c.code]}
              onChange={(v) => setScores((s) => ({ ...s, [c.code]: v }))}
            />
            <p className="w-20 text-right text-sm font-bold tabular-nums">
              {byCode.has(c.code) ? `${formatPoints(byCode.get(c.code)!)} pts` : "—"}
            </p>
          </li>
        ))}
      </ul>
      </div>

      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-night p-6 text-white">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-gold">Total indicatif</p>
          <p className="mt-2 text-5xl font-extrabold tabular-nums" aria-live="polite">
            {formatPoints(result.total)}
            <span className="text-xl font-semibold text-white/60"> / 100</span>
          </p>
          <p className="mt-2 text-xs text-white/70">
            {result.complete
              ? "Les cinq critères sont notés."
              : `${result.missing.length} critère${result.missing.length > 1 ? "s" : ""} à noter.`}
          </p>
        </div>
        <button type="button" onClick={() => setScores({})} className="btn bg-white/10 text-white hover:bg-white/20">
          Réinitialiser
        </button>
      </div>
    </div>
  );
}

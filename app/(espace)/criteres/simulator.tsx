"use client";

import { useState } from "react";
import { DotScale } from "@/components/dot-scale";
import { computeEvaluation, formatPoints, type Scores } from "@/lib/scoring/compute";
import { OFFICIAL_CRITERIA } from "@/lib/scoring/matrix";

export function Simulator() {
  const [scores, setScores] = useState<Scores>({});
  const result = computeEvaluation(scores);
  const byCode = new Map(result.lines.map((l) => [l.code, l.weighted]));

  return (
    <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_16rem]">
      <ul className="divide-y divide-line">
        {OFFICIAL_CRITERIA.map((c) => (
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

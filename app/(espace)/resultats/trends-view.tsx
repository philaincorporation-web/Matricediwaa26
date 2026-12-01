import { formatPoints } from "@/lib/scoring/compute";
import { TREND_MIN_EVALUATIONS, type Trends } from "@/lib/trends-service";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Libreville" });
const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });

/** Tendances provisoires, avant la publication officielle. */
export function TrendsView({ trends }: { trends: Trends }) {
  return (
    <>
      <section className="card mb-6 flex flex-wrap items-center gap-4 p-5">
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">Tendances provisoires, au {dateFormat.format(trends.generatedAt)}</p>
          <p className="mt-1 text-muted">
            {trends.full
              ? "Toutes les catégories, d'après les évaluations soumises à ce jour. Ce ne sont pas les résultats officiels."
              : `Les catégories où vous avez terminé vos évaluations. La moyenne se met à jour toutes les ${TREND_MIN_EVALUATIONS} évaluations reçues. Ce ne sont pas les résultats officiels.`}
          </p>
        </div>
        {trends.canExport && trends.categories.length > 0 && (
          // Lien direct : le fichier est produit à la demande, avec les mêmes règles de visibilité.
          <a href="/api/results/tendances" className="btn btn-gold" download>
            Télécharger l&apos;Excel
          </a>
        )}
      </section>

      {trends.locked.length > 0 && (
        <p className="mb-6 rounded-2xl bg-champagne px-5 py-3 text-sm">
          Pour voir la tendance d&apos;une catégorie, terminez d&apos;abord vos évaluations :{" "}
          {trends.locked.map((l, i) => (
            <span key={l.number}>
              {i > 0 && ", "}
              <a href={`/categories/${l.number}`} className="font-semibold underline">
                {String(l.number).padStart(2, "0")}
              </a>{" "}
              ({l.remaining} restante{l.remaining > 1 ? "s" : ""})
            </span>
          ))}
          .
        </p>
      )}

      {trends.categories.length === 0 ? (
        <p className="card p-8 text-center text-sm text-muted">
          Aucune tendance à afficher pour l&apos;instant.
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {trends.categories.map((c) => (
            <section key={c.number} className="card flex flex-col p-5">
              <div className="flex items-start gap-3">
                <span className="text-2xl font-extrabold leading-none text-gold-ink tabular-nums">{String(c.number).padStart(2, "0")}</span>
                <span className="min-w-0 flex-1 text-sm font-bold leading-snug">{c.name}</span>
                <span className="pill bg-ground text-muted">
                  {c.submitted}/{c.expected} · {percent.format(c.expected ? c.submitted / c.expected : 0)}
                </span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sand">
                <div className="h-full rounded-full bg-gold" style={{ width: `${c.expected ? (c.submitted / c.expected) * 100 : 0}%` }} />
              </div>
              <ol className="mt-3 divide-y divide-line text-sm">
                {c.rows.map((r) => (
                  <li key={r.nominationId} className="flex items-baseline gap-3 py-2">
                    <span className={`w-6 font-bold tabular-nums ${r.rank === 1 ? "text-gold-ink" : "text-muted"}`}>{r.rank ?? "—"}</span>
                    <span className={`min-w-0 flex-1 truncate ${r.rank === 1 ? "font-semibold" : ""}`}>{r.nominee}</span>
                    <span className="text-xs text-muted tabular-nums">
                      {r.submitted} éval.
                    </span>
                    <span className="w-24 text-right tabular-nums">
                      {r.average !== null ? (
                        <>
                          <span className="font-semibold">{formatPoints(r.average)}</span>
                          {r.tied && <span className="ml-1 text-xs text-danger">ex æquo</span>}
                        </>
                      ) : (
                        <span className="text-xs text-muted">{r.submitted === 0 ? "pas encore notée" : "en attente"}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

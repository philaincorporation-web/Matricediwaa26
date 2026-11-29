import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { MATRIX_SOURCE, NOTE_SPECIFIC_EXAMPLES, OFFICIAL_CRITERIA, SCALE } from "@/lib/scoring/matrix";
import { Simulator } from "./simulator";

export const metadata: Metadata = { title: "Critères et matrice" };

const transversal = OFFICIAL_CRITERIA.filter((c) => c.code !== "specific");
const specific = OFFICIAL_CRITERIA.find((c) => c.code === "specific")!;

/** Reprise fidèle de la note explicative du système de notation (§ I à IV). */
export default function CriteriaPage() {
  return (
    <>
      <PageHeader
        eyebrow={MATRIX_SOURCE}
        title="Critères et matrice de notation"
        description="L'outil central qui permet au jury d'apprécier, de manière uniforme, équitable et transparente, les performances des candidates dans chaque catégorie."
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <div className="space-y-6">
          <section className="card p-6">
            <p className="eyebrow">I · Principes généraux</p>
            <ul className="mt-3 space-y-2 text-sm">
              <li className="flex gap-3">
                <span className="w-14 shrink-0 text-lg font-extrabold tabular-nums text-gold-ink">70 %</span>
                <span>Des critères transversaux, communs à toutes les catégories.</span>
              </li>
              <li className="flex gap-3">
                <span className="w-14 shrink-0 text-lg font-extrabold tabular-nums text-gold-ink">30 %</span>
                <span>Un critère spécifique lié à la catégorie de la candidate.</span>
              </li>
            </ul>
            <p className="mt-3 text-sm text-muted">
              Chaque critère possède une pondération qui, appliquée à la note obtenue, permet de calculer un score pondéré. Le total de
              l&apos;ensemble des scores pondérés donne la note finale de la candidate.
            </p>
          </section>

          <section className="card p-6">
            <p className="eyebrow">II · Critères transversaux (70 % de la note)</p>
            <p className="mt-2 text-sm text-muted">Identiques pour toutes les catégories afin d&apos;assurer une base d&apos;évaluation commune.</p>
            <ol className="mt-4 space-y-5">
              {transversal.map((c, i) => (
                <li key={c.code} className="grid grid-cols-[4.5rem_1fr] gap-4">
                  <div>
                    <p className="text-2xl font-extrabold tabular-nums text-gold-ink">{c.weight} %</p>
                    <WeightDots weight={c.weight} />
                  </div>
                  <div>
                    <p className="font-bold">
                      {i + 1}. {c.label}
                    </p>
                    <p className="mt-1 text-sm text-muted">{c.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="card p-6">
            <p className="eyebrow">III · Critère spécifique par catégorie (30 % de la note)</p>
            <div className="mt-4 grid grid-cols-[4.5rem_1fr] gap-4">
              <div>
                <p className="text-2xl font-extrabold tabular-nums text-gold-ink">{specific.weight} %</p>
                <WeightDots weight={specific.weight} />
              </div>
              <div className="text-sm">
                <p>
                  Chaque catégorie comporte un critère spécifique correspondant à son cœur d&apos;activité. Il permet d&apos;apprécier la
                  performance de la candidate selon les exigences particulières de sa discipline.
                </p>
                <p className="mt-3 font-semibold">Par exemple :</p>
                <ul className="mt-1 space-y-1">
                  {NOTE_SPECIFIC_EXAMPLES.map((e) => (
                    <li key={e.noteLabel}>
                      · <strong>{e.noteLabel}</strong> : {e.criterion.charAt(0).toLowerCase() + e.criterion.slice(1)}.
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-muted">
                  Sur l&apos;écran de notation, le critère spécifique de la catégorie évaluée est rappelé au-dessus des notes.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="space-y-6">
          <section className="card p-6">
            <h2 className="text-sm font-semibold">Échelle de notation</h2>
            <ol className="mt-4 space-y-2">
              {SCALE.map((s) => (
                <li key={s.value} className="flex items-center gap-3 text-sm">
                  <span className="flex gap-0.5" aria-hidden>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <span key={i} className={`size-2 rounded-full ${i <= s.value ? "bg-gold" : "bg-sand"}`} />
                    ))}
                  </span>
                  <span className="w-4 font-bold tabular-nums">{s.value}</span>
                  <span className="text-muted">{s.label}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="card p-6">
            <p className="eyebrow">IV · Méthode de calcul des scores</p>
            <p className="mt-3 rounded-xl bg-ground px-4 py-3 text-center text-sm font-semibold">Score = (Note / 5) × Pondération</p>
            <p className="mt-3 text-sm text-muted">
              Exemple : si une candidate obtient une note de 4/5 pour « Impact » (pondération 25 %), alors son score est :{" "}
              <strong className="text-ink">(4 ÷ 5) × 25 = 20 %</strong>.
            </p>
            <p className="mt-2 text-sm text-muted">La somme des scores obtenus pour les cinq critères donne la note finale sur 100 %.</p>
          </section>
        </div>
      </div>

      <section className="card mt-6 p-6">
        <h2 className="text-sm font-semibold">Simulateur</h2>
        <p className="mt-1 text-sm text-muted">
          Pour vous familiariser avec la matrice. Rien n&apos;est enregistré ; le résultat officiel est toujours recalculé par le serveur à
          la soumission.
        </p>
        <Simulator />
      </section>
    </>
  );
}

/** Un point = 5 % de la note. */
function WeightDots({ weight }: { weight: number }) {
  return (
    <span className="mt-1 flex flex-wrap gap-0.5" aria-hidden>
      {Array.from({ length: weight / 5 }, (_, i) => (
        <span key={i} className="size-1.5 rounded-full bg-gold" />
      ))}
    </span>
  );
}

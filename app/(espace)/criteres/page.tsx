import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { MATRIX_VERSION, OFFICIAL_CRITERIA, SCALE } from "@/lib/scoring/matrix";
import { Simulator } from "./simulator";

export const metadata: Metadata = { title: "Critères et matrice" };

/** Contenu de référence, identique pour tous : rendu statiquement depuis la matrice centrale. */
export default function CriteriaPage() {
  return (
    <>
      <PageHeader
        eyebrow={`Matrice officielle · ${MATRIX_VERSION}`}
        title="Critères et matrice de notation"
        description="Quatre critères transversaux (70 %) communs à toutes les catégories, et un critère spécifique à chaque catégorie (30 %)."
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_24rem]">
        <section className="card p-6">
          <h2 className="text-sm font-semibold">Les cinq critères</h2>
          <ul className="mt-4 space-y-5">
            {OFFICIAL_CRITERIA.map((c) => (
              <li key={c.code} className="grid grid-cols-[4.5rem_1fr] gap-4">
                <div>
                  <p className="text-2xl font-extrabold tabular-nums text-gold-ink">{c.weight} %</p>
                  <WeightDots weight={c.weight} />
                </div>
                <div>
                  <p className="font-bold">{c.label}</p>
                  <p className="mt-1 text-sm text-muted">{c.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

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
            <h2 className="text-sm font-semibold">Formule officielle</h2>
            <p className="mt-3 rounded-xl bg-ground px-4 py-3 text-center text-sm font-semibold">
              Score pondéré = (note ÷ 5) × pondération
            </p>
            <p className="mt-3 text-sm text-muted">
              Exemple : une note de 4 sur 5 en Impact donne (4 ÷ 5) × 25 = <strong className="text-ink">20 points</strong>. La
              somme des cinq scores pondérés donne une note sur 100, comprise entre 20 et 100.
            </p>
          </section>
        </div>
      </div>

      <section className="card mt-6 p-6">
        <h2 className="text-sm font-semibold">Simulateur</h2>
        <p className="mt-1 text-sm text-muted">
          Pour vous familiariser avec la matrice. Rien n&apos;est enregistré ; le résultat officiel est toujours recalculé par le
          serveur à la soumission.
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

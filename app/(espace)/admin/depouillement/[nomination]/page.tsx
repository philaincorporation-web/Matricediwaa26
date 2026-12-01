import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getNominationCounting, ResultsError } from "@/lib/results-service";
import { formatPoints } from "@/lib/scoring/compute";
import { criteriaForGroup, groupOf } from "@/lib/scoring/matrix";

export const metadata: Metadata = { title: "Détail du dépouillement" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Libreville" });

export default function DetailPage({ params }: PageProps<"/admin/depouillement/[nomination]">) {
  return (
    <Suspense fallback={<SkeletonBlock className="h-96" />}>
      <Detail params={params} />
    </Suspense>
  );
}

async function Detail({ params }: { params: PageProps<"/admin/depouillement/[nomination]">["params"] }) {
  const { nomination } = await params;
  if (!UUID.test(nomination)) notFound();
  const user = await requireUser();
  if (!can(user.role, "results.view")) return <AccessDenied />;

  let d: Awaited<ReturnType<typeof getNominationCounting>>;
  try {
    d = await getNominationCounting(db, user, nomination);
  } catch (e) {
    if (e instanceof ResultsError) return <EmptyState title={e.message} />;
    throw e;
  }
  if (!d) notFound();
  const detail = d;

  const n = d.evaluations.length;
  // Grille de la famille de la catégorie (pondérations et intitulés).
  const grid = criteriaForGroup(groupOf(d.category));
  const avg = (pick: (e: (typeof detail.evaluations)[number]) => number | undefined) =>
    n === 0 ? null : detail.evaluations.reduce((s, e) => s + (pick(e) ?? 0), 0) / n;
  const labelOf = (code: string) =>
    code === "specific" && detail.category.specificLabel ? detail.category.specificLabel : grid.find((c) => c.code === code)!.label;

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="mb-4 text-xs font-medium text-muted">
        <Link href="/admin/depouillement" className="hover:underline">
          Dépouillement
        </Link>{" "}
        / Catégorie {String(d.category.number).padStart(2, "0")}
      </nav>
      <PageHeader
        eyebrow={`Catégorie ${String(d.category.number).padStart(2, "0")} · ${d.category.name}`}
        title={d.nominee}
        description="Les notes de chaque juré qui a voté. Votre consultation est inscrite au journal."
      />

      {n === 0 ? (
        <EmptyState title="Aucune évaluation soumise pour cette nomination." />
      ) : (
        <section className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted">
                  <th scope="col" className="px-5 py-3">Juré</th>
                  {grid.map((c) => (
                    <th key={c.code} scope="col" className="px-2 py-3 text-center">
                      <span className="block normal-case tracking-normal">{labelOf(c.code)}</span>
                      <span className="font-normal">{c.weight} %</span>
                    </th>
                  ))}
                  <th scope="col" className="px-5 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d.evaluations.map((e) => (
                  <tr key={e.id} className="align-top">
                    <th scope="row" className="px-5 py-3 text-left font-medium">
                      {e.juror}
                      <span className="block text-xs font-normal text-muted">
                        {e.submittedAt ? dateFormat.format(e.submittedAt) : ""}
                        {e.revisions > 0 && ` · corrigée (${e.revisions} réouverture${e.revisions > 1 ? "s" : ""})`}
                      </span>
                      {e.comment && <span className="mt-1 block max-w-64 text-xs font-normal italic text-muted">« {e.comment} »</span>}
                    </th>
                    {grid.map((c) => {
                      const s = e.scores[c.code];
                      return (
                        <td key={c.code} className="px-2 py-3 text-center tabular-nums">
                          {s ? (
                            <>
                              <span className="font-bold">{s.score}</span>/5
                              <span className="block text-xs text-muted">{formatPoints(s.weighted)} pts</span>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                      );
                    })}
                    <td className="px-5 py-3 text-right text-base font-bold tabular-nums">{formatPoints(e.total ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-ink/20 bg-ground font-semibold">
                  <th scope="row" className="px-5 py-3 text-left">Moyenne ({n})</th>
                  {grid.map((c) => (
                    <td key={c.code} className="px-2 py-3 text-center tabular-nums">
                      {formatPoints(avg((e) => e.scores[c.code]?.weighted) ?? 0)} pts
                    </td>
                  ))}
                  <td className="px-5 py-3 text-right text-lg font-extrabold tabular-nums">{formatPoints(avg((e) => e.total ?? 0) ?? 0)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

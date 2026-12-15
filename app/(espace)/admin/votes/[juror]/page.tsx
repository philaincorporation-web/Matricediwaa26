import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { can, ROLE_LABELS } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getJurorVotes } from "@/lib/juror-votes-service";
import { formatPoints } from "@/lib/scoring/compute";
import { criteriaForGroup, groupOf } from "@/lib/scoring/matrix";
import { Gap } from "../gap";

export const metadata: Metadata = { title: "Votes d'un membre du jury" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Libreville" });
const pad = (n: number) => String(n).padStart(2, "0");

type Params = PageProps<"/admin/votes/[juror]">["params"];

export default function JurorVotesPage({ params }: PageProps<"/admin/votes/[juror]">) {
  return (
    <Suspense fallback={<SkeletonBlock className="h-96" />}>
      <JurorVotes params={params} />
    </Suspense>
  );
}

async function JurorVotes({ params }: { params: Params }) {
  const { juror: jurorId } = await params;
  if (!UUID.test(jurorId)) notFound();
  const user = await requireUser();
  if (!can(user.role, "votes.viewIndividual")) return <AccessDenied />;
  const data = await getJurorVotes(db, user, jurorId);
  if (!data) notFound();
  const count = data.categories.reduce((s, c) => s + c.evaluations.length, 0);

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="mb-4 text-xs font-medium text-muted">
        <Link href="/admin/votes" className="hover:underline">
          Votes du jury
        </Link>{" "}
        / {data.juror.name}
      </nav>
      <PageHeader
        eyebrow={ROLE_LABELS[data.juror.role]}
        title={data.juror.name}
        description={`${count} évaluation${count > 1 ? "s" : ""} soumise${count > 1 ? "s" : ""}. Les brouillons n'apparaissent pas. Votre consultation est inscrite au journal.`}
      />

      {count === 0 ? (
        <EmptyState title="Aucune évaluation soumise pour l'instant." />
      ) : (
        <div className="space-y-6">
          {data.categories.map((cat) => {
            const grid = criteriaForGroup(groupOf(cat));
            const labelOf = (code: string) => (code === "specific" && cat.specificLabel ? cat.specificLabel : grid.find((c) => c.code === code)!.label);
            return (
              <section key={cat.number} className="card overflow-hidden">
                <h2 className="p-5 pb-2 text-sm font-semibold">
                  <Link href={`/categories/${cat.number}`} className="hover:underline">
                    <span className="mr-2 font-bold text-gold-ink tabular-nums">{pad(cat.number)}</span>
                    {cat.name}
                  </Link>
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[60rem] text-sm">
                    <thead>
                      <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted">
                        <th scope="col" className="px-5 py-3">Nominée</th>
                        {grid.map((c) => (
                          <th key={c.code} scope="col" className="px-2 py-3 text-center">
                            <span className="block normal-case tracking-normal">{labelOf(c.code)}</span>
                            <span className="font-normal">{c.weight} %</span>
                          </th>
                        ))}
                        <th scope="col" className="px-3 py-3 text-right">Total</th>
                        <th scope="col" className="px-3 py-3 text-right">Autres jurés</th>
                        <th scope="col" className="px-5 py-3 text-right">Écart</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {cat.evaluations.map((e) => (
                        <tr key={e.id} className="align-top">
                          <th scope="row" className="px-5 py-3 text-left font-medium">
                            <Link href={`/categories/${cat.number}/${e.nominationId}`} className="hover:underline">
                              {e.nominee}
                            </Link>
                            <span className="block text-xs font-normal text-muted">
                              {e.submittedAt ? dateFormat.format(e.submittedAt) : ""}
                              {e.revisions > 0 && ` · corrigée (${e.revisions} réouverture${e.revisions > 1 ? "s" : ""})`}
                            </span>
                            {(e.uniform || !e.dossierOpened) && (
                              <span className="mt-1 flex flex-wrap gap-1">
                                {e.uniform && <span className="pill bg-champagne !py-0 text-[0.6875rem] font-normal">Même note partout</span>}
                                {!e.dossierOpened && <span className="pill bg-ground !py-0 text-[0.6875rem] font-normal">Dossier non ouvert</span>}
                              </span>
                            )}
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
                          <td className="px-3 py-3 text-right text-base font-bold tabular-nums">{formatPoints(e.total)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {e.othersAverage === null ? (
                              <span className="text-xs text-muted">Seul à avoir voté</span>
                            ) : (
                              <>
                                {formatPoints(e.othersAverage)}
                                <span className="block text-xs text-muted">
                                  moyenne de {e.othersCount} juré{e.othersCount > 1 ? "s" : ""}
                                </span>
                              </>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Gap value={e.gap} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}

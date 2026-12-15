import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/avatar";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { can, ROLE_LABELS } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { GAP_ALERT, getJurorVotesOverview } from "@/lib/juror-votes-service";
import { formatPoints } from "@/lib/scoring/compute";
import { Gap } from "./gap";

export const metadata: Metadata = { title: "Votes du jury" };

export default function VotesPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <div className="h-16 w-80 animate-pulse rounded-2xl bg-sand" />
          <SkeletonBlock className="h-96" />
        </div>
      }
    >
      <Votes />
    </Suspense>
  );
}

async function Votes() {
  const user = await requireUser();
  if (!can(user.role, "votes.viewIndividual")) return <AccessDenied />;
  const data = await getJurorVotesOverview(db, user);
  if (!data) return <EmptyState title="Aucune campagne configurée." />;

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Votes du jury"
        description="Les notes de chaque membre, comparées à celles des autres jurés sur les mêmes nominées. Réservé aux Super Admins. Chaque consultation est inscrite au journal."
      />

      <ul className="mb-6 grid gap-3 text-sm sm:grid-cols-3">
        <li className="card p-4">
          <p className="font-semibold">Écart avec les autres</p>
          <p className="mt-1 text-xs text-muted">
            Note du membre moins la moyenne des autres jurés, en points sur 100. « + » : plus généreux, « − » : plus sévère. En rouge à partir de{" "}
            {GAP_ALERT} points.
          </p>
        </li>
        <li className="card p-4">
          <p className="font-semibold">Même note partout</p>
          <p className="mt-1 text-xs text-muted">La même note sur les cinq critères. Ce n&apos;est pas une faute, mais cela mérite un coup d&apos;œil.</p>
        </li>
        <li className="card p-4">
          <p className="font-semibold">Dossier non ouvert</p>
          <p className="mt-1 text-xs text-muted">Le membre a noté sans avoir ouvert la fiche ni aucune pièce de la nominée dans l&apos;application.</p>
        </li>
      </ul>

      {data.jurors.length === 0 ? (
        <EmptyState title="Aucun membre du jury." />
      ) : (
        <section className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-sm">
              <thead>
                <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted">
                  <th scope="col" className="px-6 py-3">Membre</th>
                  <th scope="col" className="px-3 py-3 text-right">Évaluations</th>
                  <th scope="col" className="px-3 py-3 text-right">Moyenne donnée</th>
                  <th scope="col" className="px-3 py-3 text-right">Écart moyen</th>
                  <th scope="col" className="px-6 py-3">À examiner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.jurors.map((j) => (
                  <tr key={j.id} className="hover:bg-ground/60">
                    <td className="px-6 py-3">
                      <Link href={`/admin/votes/${j.id}`} className="flex items-center gap-3 hover:underline">
                        <Avatar name={j.name} size={32} />
                        <span>
                          <span className="block font-semibold">{j.name}</span>
                          <span className="block text-xs text-muted">{ROLE_LABELS[j.role]}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">{j.submitted}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {j.average === null ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <>
                          <strong>{formatPoints(j.average)}</strong>
                          <span className="block text-xs text-muted">
                            de {formatPoints(j.min!)} à {formatPoints(j.max!)}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <Gap value={j.averageGap} />
                    </td>
                    <td className="px-6 py-3">
                      {j.submitted === 0 ? (
                        <span className="text-xs text-muted">Aucune évaluation soumise</span>
                      ) : j.largeGaps + j.uniform + j.withoutDossier === 0 ? (
                        <span className="pill bg-success/10 text-success">Rien à signaler</span>
                      ) : (
                        <span className="flex flex-wrap gap-1.5">
                          {j.largeGaps > 0 && (
                            <span className="pill bg-danger/10 !py-0.5 text-xs text-danger">
                              {j.largeGaps} gros écart{j.largeGaps > 1 ? "s" : ""}
                            </span>
                          )}
                          {j.uniform > 0 && (
                            <span className="pill bg-champagne !py-0.5 text-xs">
                              {j.uniform} même note partout
                            </span>
                          )}
                          {j.withoutDossier > 0 && (
                            <span className="pill bg-ground !py-0.5 text-xs">
                              {j.withoutDossier} sans dossier ouvert
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getPublishedResults } from "@/lib/results-service";
import { getTrends, TrendsError } from "@/lib/trends-service";
import { TrendsView } from "./trends-view";
import { formatPoints } from "@/lib/scoring/compute";

export const metadata: Metadata = { title: "Résultats" };

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Libreville" });

export default function ResultsPage() {
  return (
    <Suspense fallback={<SkeletonBlock className="h-96" />}>
      <Results />
    </Suspense>
  );
}

async function Results() {
  const user = await requireUser();
  const data = await getPublishedResults(db, user);

  if (!data.published) {
    // Avant la publication : tendances provisoires, selon les règles de visibilité du jury.
    const trends = await getTrends(db, user).catch((e) => {
      if (e instanceof TrendsError) return null;
      throw e;
    });
    return (
      <>
        <PageHeader
          eyebrow="DIWAA 2026"
          title="Résultats du jury"
          description="Les résultats officiels s'afficheront ici une fois validés par l'organisation."
        />
        {trends ? (
          <TrendsView trends={trends} />
        ) : (
          <EmptyState title="Les résultats ne sont pas encore publiés.">
            Ils s&apos;afficheront ici une fois validés par l&apos;organisation.
          </EmptyState>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={data.campaign.name}
        title="Résultats du jury"
        description={
          <>
            Publiés le {data.campaign.publishedAt ? dateFormat.format(data.campaign.publishedAt) : "—"}. {data.method}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {data.categories.map((c) => {
          const winners = c.entries.filter((e) => e.rank === 1);
          return (
            <section key={c.number} className="card flex flex-col p-5">
              <p className="flex items-start gap-3">
                <span className="text-2xl font-extrabold leading-none text-gold-ink tabular-nums">{String(c.number).padStart(2, "0")}</span>
                <span className="text-sm font-bold leading-snug">{c.name}</span>
              </p>
              {winners.length > 0 && (
                <div className="mt-4 rounded-2xl bg-night p-4 text-white">
                  <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-gold">
                    {winners.length > 1 ? "Ex æquo en tête" : "En tête du jury"}
                  </p>
                  {winners.map((w) => (
                    <p key={w.nominationId} className="mt-1 flex items-baseline justify-between gap-3">
                      <span className="font-bold">{w.nominee}</span>
                      <span className="font-extrabold tabular-nums text-gold">{formatPoints(w.average ?? 0)}</span>
                    </p>
                  ))}
                </div>
              )}
              <ol className="mt-3 divide-y divide-line text-sm">
                {c.entries
                  .filter((e) => e.rank !== 1)
                  .map((e) => (
                    <li key={e.nominationId} className="flex items-baseline gap-3 py-2">
                      <span className="w-6 font-bold tabular-nums text-muted">{e.rank ?? "—"}</span>
                      <span className="min-w-0 flex-1 truncate">{e.nominee}</span>
                      {e.quorumMet ? (
                        <span className="font-semibold tabular-nums">
                          {formatPoints(e.average ?? 0)}
                          {e.tied && <span className="ml-1 text-xs font-normal text-danger">ex æquo</span>}
                        </span>
                      ) : (
                        <span className="text-xs text-muted">non classée</span>
                      )}
                    </li>
                  ))}
              </ol>
            </section>
          );
        })}
      </div>
      <p className="mt-6 break-all text-center font-mono text-[0.6875rem] text-muted">Empreinte des résultats : {data.campaign.fingerprint}</p>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/avatar";
import { DotRing, DotRow } from "@/components/dots";
import { EmptyState, PageHeader, SkeletonBlock, StatCard } from "@/components/page-header";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getCampaignTracking } from "@/lib/tracking-service";

export const metadata: Metadata = { title: "Suivi des évaluations" };

const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });
const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Libreville",
});

export default function TrackingPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <div className="h-16 w-80 animate-pulse rounded-2xl bg-sand" />
          <SkeletonBlock className="h-40" />
          <SkeletonBlock className="h-96" />
        </div>
      }
    >
      <Tracking />
    </Suspense>
  );
}

async function Tracking() {
  const user = await requireUser();
  if (!can(user.role, "progress.viewGlobal")) return <AccessDenied />;
  const t = await getCampaignTracking(db, user);
  if (!t) return <EmptyState title="Aucune campagne configurée." />;
  const { totals } = t;

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Suivi des évaluations"
        description="Qui a voté, catégorie par catégorie. Les notes elles-mêmes n'apparaissent pas ici."
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_16rem]">
        <StatCard
          label="Évaluations reçues"
          value={
            <>
              {totals.submitted}
              <span className="text-base font-semibold text-muted"> / {totals.expected}</span>
            </>
          }
          hint={`${totals.drafts} brouillon${totals.drafts > 1 ? "s" : ""} en cours`}
        >
          <div className="h-1.5 overflow-hidden rounded-full bg-sand">
            <div className="h-full rounded-full bg-gold" style={{ width: `${totals.rate * 100}%` }} />
          </div>
        </StatCard>
        <StatCard label="Taux d'avancement" value={percent.format(totals.rate)} hint="des évaluations attendues" />
        <StatCard
          label="Jurés actifs"
          value={totals.activeJurors}
          hint={`${t.jurors.filter((j) => j.submitted > 0).length} ont déjà soumis`}
        />
        <div className="card flex items-center justify-center p-4">
          <DotRing
            total={totals.categories}
            filled={totals.completeCategories}
            size={136}
            label={`${totals.completeCategories} catégories sur ${totals.categories} entièrement traitées`}
          >
            <div>
              <p className="text-2xl font-bold tabular-nums">{totals.completeCategories}</p>
              <p className="text-[0.6875rem] font-medium text-muted">sur {totals.categories} traitées</p>
            </div>
          </DotRing>
        </div>
      </section>

      {(totals.categoriesWithoutJury > 0 || t.campaign.status !== "open") && (
        <ul className="mt-6 space-y-2 text-sm">
          {t.campaign.status !== "open" && (
            <Alert>
              La notation n&apos;est pas ouverte.{" "}
              <Link href="/admin/campagne" className="font-semibold underline">
                Paramètres de campagne
              </Link>
            </Alert>
          )}
          {totals.categoriesWithoutJury > 0 && (
            <Alert>
              {totals.categoriesWithoutJury > 1
                ? `${totals.categoriesWithoutJury} catégories n'ont encore aucun juré : personne ne peut les noter.`
                : "Une catégorie n'a encore aucun juré : personne ne peut la noter."}
            </Alert>
          )}
        </ul>
      )}

      {can(user.role, "jury.viewCompleted") && <CompletedJurors jurors={t.jurors} totalCategories={totals.categories} />}

      <section className="card mt-6 overflow-hidden">
        <h2 className="p-6 pb-2 text-sm font-semibold">Par catégorie</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted">
                <th scope="col" className="px-6 py-3">Catégorie</th>
                <th scope="col" className="px-3 py-3 text-right">Nominations</th>
                <th scope="col" className="px-3 py-3 text-right">Jurés</th>
                <th scope="col" className="px-3 py-3">Avancement</th>
                <th scope="col" className="px-6 py-3 text-right">Soumises</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {t.categories.map((c) => (
                <tr key={c.id} className="hover:bg-ground/60">
                  <td className="px-6 py-3">
                    <Link href={`/admin/suivi/${c.number}`} className="flex items-center gap-3 font-medium hover:underline">
                      <span className="w-6 font-bold text-gold-ink tabular-nums">{String(c.number).padStart(2, "0")}</span>
                      <span className="line-clamp-1">{c.name}</span>
                    </Link>
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{c.nominationCount}</td>
                  <td className={`px-3 py-3 text-right tabular-nums ${c.jurorCount === 0 ? "font-semibold text-danger" : ""}`}>
                    {c.jurorCount}
                  </td>
                  <td className="w-48 px-3 py-3">
                    {c.expected > 0 ? (
                      <DotRow
                        size="sm"
                        total={Math.min(c.expected, 48)}
                        filled={Math.min(c.submitted, 48)}
                        partial={Math.min(c.drafts, 48)}
                        tone={c.complete ? "success" : "gold"}
                        label={`${c.submitted} soumises, ${c.drafts} brouillons, sur ${c.expected} attendues`}
                      />
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                  <td className="px-6 py-3 text-right">
                    {c.complete ? (
                      <span className="pill bg-success/10 text-success">Traitée</span>
                    ) : (
                      <span className="font-semibold tabular-nums">
                        {c.submitted}
                        <span className="text-muted"> / {c.expected}</span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card mt-6 overflow-hidden">
        <h2 className="p-6 pb-2 text-sm font-semibold">Par juré</h2>
        {t.jurors.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted">
            Aucun membre du jury.{" "}
            {can(user.role, "accounts.manage") && (
              <Link href="/admin/membres" className="font-semibold underline">
                Créer les comptes
              </Link>
            )}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {t.jurors.map((j) => {
              const rate = j.expected > 0 ? j.submitted / j.expected : 0;
              return (
                <li key={j.id} className="flex flex-wrap items-center gap-4 px-6 py-3">
                  <Avatar name={j.name} size={36} />
                  <div className="min-w-48 flex-1">
                    <p className="text-sm font-semibold">{j.name}</p>
                    <p className="text-xs text-muted">
                      {j.status !== "active"
                        ? j.status === "invited"
                          ? "Compte non activé"
                          : "Compte inactif"
                        : `${j.assignedCategories} catégorie${j.assignedCategories > 1 ? "s" : ""} · ${
                            j.lastActivityAt ? `dernière activité ${dateFormat.format(j.lastActivityAt)}` : "aucune évaluation commencée"
                          }`}
                    </p>
                  </div>
                  <div className="w-40">
                    <div className="h-1.5 overflow-hidden rounded-full bg-sand">
                      <div className="h-full rounded-full bg-gold" style={{ width: `${rate * 100}%` }} />
                    </div>
                  </div>
                  <p className="w-28 text-right text-sm tabular-nums">
                    <strong>{j.submitted}</strong>
                    <span className="text-muted"> / {j.expected}</span>
                    {j.drafts > 0 && <span className="block text-xs text-muted">{j.drafts} brouillon{j.drafts > 1 ? "s" : ""}</span>}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

type TrackedJuror = NonNullable<Awaited<ReturnType<typeof getCampaignTracking>>>["jurors"][number];

/** Membres du jury qui ont soumis toutes leurs évaluations (Super Admins et présidentes). */
function CompletedJurors({ jurors, totalCategories }: { jurors: TrackedJuror[]; totalCategories: number }) {
  const voting = jurors.filter((j) => j.status === "active" && j.expected > 0);
  const done = voting
    .filter((j) => j.complete)
    .sort((a, b) => (a.completedAt?.getTime() ?? 0) - (b.completedAt?.getTime() ?? 0));
  const remaining = voting.length - done.length;

  return (
    <section className="card mt-6 overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-3 p-6 pb-2">
        <div>
          <h2 className="text-sm font-semibold">Ont terminé de voter</h2>
          <p className="text-xs text-muted">Toutes leurs évaluations sont soumises, dans toutes leurs catégories.</p>
        </div>
        <p className="text-sm tabular-nums">
          <strong>{done.length}</strong>
          <span className="text-muted"> / {voting.length} membres</span>
        </p>
      </div>
      {done.length === 0 ? (
        <p className="px-6 pb-6 text-sm text-muted">Personne n&apos;a encore tout terminé.</p>
      ) : (
        <ul className="divide-y divide-line">
          {done.map((j) => (
            <li key={j.id} className="flex flex-wrap items-center gap-4 px-6 py-3">
              <Avatar name={j.name} size={36} />
              <div className="min-w-48 flex-1">
                <p className="text-sm font-semibold">{j.name}</p>
                <p className="text-xs text-muted">
                  {j.expected} évaluation{j.expected > 1 ? "s" : ""} ·{" "}
                  {j.allCategories
                    ? `les ${totalCategories} catégories`
                    : `${j.assignedCategories} catégorie${j.assignedCategories > 1 ? "s" : ""} sur ${totalCategories}`}
                  {j.completedAt && ` · terminé le ${dateFormat.format(j.completedAt)}`}
                </p>
              </div>
              <span className="pill bg-success/10 text-success">Terminé</span>
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 && remaining > 0 && (
        <p className="border-t border-line px-6 py-3 text-xs text-muted">
          {remaining} membre{remaining > 1 ? "s" : ""} n&apos;{remaining > 1 ? "ont" : "a"} pas encore fini.
        </p>
      )}
    </section>
  );
}

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-2xl bg-champagne px-5 py-3">
      <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-gold" />
      <span>{children}</span>
    </li>
  );
}

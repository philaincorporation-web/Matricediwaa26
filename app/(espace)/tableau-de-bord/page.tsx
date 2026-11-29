import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DotRing, DotRow } from "@/components/dots";
import { EmptyState, PageHeader, SkeletonBlock, StatCard } from "@/components/page-header";
import { NotificationList } from "@/components/notification-list";
import { db } from "@/lib/db";
import { listNotifications } from "@/lib/notification-service";
import { getOverview, isCategoryComplete } from "@/lib/queries";

export const metadata: Metadata = { title: "Vue d'ensemble" };

const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const { user, campaign, categories, stats } = await getOverview();
  const latest = await listNotifications(db, user, 5);
  const isJuror = user.role === "juror";
  const firstName = user.name.split(" ")[0];

  if (!campaign) {
    return (
      <>
        <PageHeader eyebrow="DIWAA 2026" title={`Bonjour ${firstName}`} />
        <EmptyState title="Aucune campagne de notation n'est encore configurée.">
          Le référentiel des catégories et des nominations doit être importé par un Super Admin.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={campaign.name}
        title={`Bonjour ${firstName}`}
        description={
          isJuror
            ? "Voici l'état de vos évaluations. Les notes des autres membres du jury restent confidentielles."
            : "Avancement global de la campagne. Aucune note individuelle n'est affichée ici."
        }
        actions={<CampaignStatus status={campaign.status} />}
      />

      {isJuror && <VotingStatus status={campaign.status} withoutCriterion={stats.missingSpecific} total={stats.categoryCount} />}

      {isJuror && stats.categoryCount === 0 ? (
        <EmptyState title="Aucune catégorie ne vous est encore affectée.">
          L&apos;organisation vous affectera les catégories à évaluer. Vous serez notifié(e) à ce moment-là.
        </EmptyState>
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Catégories" value={stats.categoryCount} hint={isJuror ? "affectées à votre jury" : "dans la campagne"} />
            <StatCard label="Nominations" value={stats.nominationCount} hint={isJuror ? "à examiner" : "toutes catégories"} />
            <StatCard
              label={isJuror ? "Évaluations soumises" : "Évaluations reçues"}
              value={
                <>
                  {stats.submitted}
                  <span className="text-base font-semibold text-muted"> / {stats.expected}</span>
                </>
              }
              hint={`${stats.remaining} restante${stats.remaining > 1 ? "s" : ""}`}
            />
            {isJuror ? (
              <StatCard label="Ma progression" value={percent.format(stats.rate)}>
                <div className="h-1.5 overflow-hidden rounded-full bg-sand">
                  <div className="h-full rounded-full bg-gold" style={{ width: `${stats.rate * 100}%` }} />
                </div>
              </StatCard>
            ) : (
              <StatCard label="Jurés actifs" value={stats.jurorCount ?? 0} hint="comptes activés" />
            )}
          </section>

          <section className="mt-6 grid gap-4 xl:grid-cols-[22rem_1fr]">
            <div className="card flex flex-col items-center gap-4 p-6 text-center">
              <p className="self-start text-sm font-semibold">Catégories entièrement traitées</p>
              <DotRing
                total={stats.categoryCount}
                filled={stats.completeCategories}
                label={`${stats.completeCategories} catégories sur ${stats.categoryCount} entièrement traitées`}
              >
                <div>
                  <p className="text-4xl font-bold tabular-nums">{stats.completeCategories}</p>
                  <p className="text-xs font-medium text-muted">sur {stats.categoryCount}</p>
                </div>
              </DotRing>
              <dl className="grid w-full grid-cols-3 gap-2 text-xs">
                <Legend tone="bg-gold" label="Traitées" value={stats.completeCategories} />
                <Legend tone="bg-gold-soft" label="En cours" value={stats.startedCategories} />
                <Legend tone="bg-sand" label="À commencer" value={stats.notStartedCategories} />
              </dl>
            </div>

            <div className="card p-6">
              <div className="mb-4 flex items-center justify-between">
                <p className="text-sm font-semibold">Progression par catégorie</p>
                <Link href="/categories" className="text-xs font-semibold text-gold-ink hover:underline">
                  Tout voir
                </Link>
              </div>
              <ul className="divide-y divide-line">
                {categories.map((c) => (
                  <li key={c.id} className="flex items-center gap-4 py-3">
                    <span className="w-7 text-sm font-bold text-gold-ink tabular-nums">
                      {String(c.number).padStart(2, "0")}
                    </span>
                    <Link href={`/categories/${c.number}`} className="min-w-0 flex-1 truncate text-sm font-medium hover:underline">
                      {c.name}
                    </Link>
                    <div className="hidden w-40 sm:block">
                      <DotRow
                        size="sm"
                        total={Math.min(c.expectedCount, 40)}
                        filled={Math.min(c.submittedCount, 40)}
                        tone={isCategoryComplete(c) ? "success" : "gold"}
                        label={`${c.submittedCount} évaluations soumises sur ${c.expectedCount}`}
                      />
                    </div>
                    <span className="w-14 text-right text-xs font-semibold tabular-nums text-muted">
                      {c.submittedCount}/{c.expectedCount}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="card mt-6 p-6">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold">Dernières notifications</p>
              <Link href="/notifications" className="text-xs font-semibold text-gold-ink hover:underline">
                Tout voir
              </Link>
            </div>
            {latest.length === 0 ? (
              <p className="py-2 text-sm text-muted">Aucune notification pour le moment.</p>
            ) : (
              <NotificationList items={latest} compact />
            )}
          </section>

          {!isJuror && stats.missingSpecific > 0 && (
            <p className="mt-6 rounded-2xl bg-champagne px-5 py-4 text-sm">
              <strong>{stats.missingSpecific} catégorie{stats.missingSpecific > 1 ? "s n'ont" : " n'a"} pas encore de critère spécifique</strong>{" "}
              (30 % de la note). La notation ne pourra pas être ouverte tant qu&apos;ils ne sont pas renseignés.
            </p>
          )}
        </>
      )}
    </>
  );
}

function Legend({ tone, label, value }: { tone: string; label: string; value: number }) {
  return (
    <div className="rounded-xl bg-ground p-2">
      <dt className="flex items-center justify-center gap-1.5 text-muted">
        <span className={`size-2 rounded-full ${tone}`} aria-hidden />
        {label}
      </dt>
      <dd className="mt-0.5 text-base font-bold tabular-nums">{value}</dd>
    </div>
  );
}

const CAMPAIGN_LABELS: Record<string, string> = {
  preparation: "En préparation",
  open: "Notation ouverte",
  closed: "Clôturée",
  counting_authorized: "Dépouillement autorisé",
  results_validated: "Résultats validés",
  results_published: "Résultats publiés",
};

function CampaignStatus({ status }: { status: string }) {
  const open = status === "open";
  return (
    <span className={`pill ${open ? "bg-success/10 text-success" : "bg-champagne text-gold-ink"}`}>
      <span className={`size-1.5 rounded-full ${open ? "bg-success" : "bg-gold"}`} aria-hidden />
      {CAMPAIGN_LABELS[status] ?? status}
    </span>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-16 w-72 animate-pulse rounded-2xl bg-sand" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <SkeletonBlock key={i} />
        ))}
      </div>
      <SkeletonBlock className="h-80" />
    </div>
  );
}

/** Dit clairement au juré s'il peut noter maintenant, et sinon pourquoi. */
function VotingStatus({ status, withoutCriterion, total }: { status: string; withoutCriterion: number; total: number }) {
  let tone = "bg-success/10 text-success";
  let message: React.ReactNode = "La notation est ouverte : vous pouvez évaluer les nominations de vos catégories.";
  if (status === "preparation") {
    tone = "bg-champagne text-ink";
    message = "La notation n'est pas encore ouverte. Vous pouvez déjà consulter les catégories et les dossiers.";
  } else if (status !== "open") {
    tone = "bg-champagne text-ink";
    message = "La notation est clôturée : les évaluations ne peuvent plus être saisies ni modifiées.";
  } else if (withoutCriterion > 0) {
    tone = "bg-champagne text-ink";
    message =
      withoutCriterion === total
        ? "La notation est ouverte, mais aucune catégorie n'a encore de critère spécifique : la saisie reste fermée pour l'instant."
        : `La notation est ouverte. ${withoutCriterion} catégorie${withoutCriterion > 1 ? "s attendent" : " attend"} encore son critère spécifique et ${withoutCriterion > 1 ? "restent fermées" : "reste fermée"} à la saisie.`;
  }
  return (
    <p role="status" className={`mb-6 flex items-start gap-3 rounded-2xl px-5 py-3 text-sm font-medium ${tone}`}>
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${tone.includes("success") ? "bg-success" : "bg-gold"}`} />
      {message}
    </p>
  );
}

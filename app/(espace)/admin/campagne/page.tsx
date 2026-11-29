import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import Link from "next/link";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { categories } from "@/lib/db/schema";
import { allowedTransitions, SPECIFIC_DESCRIPTION_MAX, SPECIFIC_LABEL_MAX } from "@/lib/evaluation-service";
import { getCurrentCampaign } from "@/lib/queries";
import { RESET_CONFIRM_WORD, votesSummary } from "@/lib/reset-service";
import { CampaignStatusForm, SpecificCriterionForm } from "./campaign-forms";
import { ResetVotes } from "./reset-votes";

export const metadata: Metadata = { title: "Paramètres de campagne" };

export default function CampaignPage() {
  return (
    <Suspense fallback={<SkeletonBlock className="h-96" />}>
      <Campaign />
    </Suspense>
  );
}

async function Campaign() {
  const user = await requireUser();
  if (!can(user.role, "campaign.manage")) return <AccessDenied />;

  const campaign = await getCurrentCampaign();
  if (!campaign) return <EmptyState title="Aucune campagne configurée." />;

  const cats = await db
    .select()
    .from(categories)
    .where(eq(categories.campaignId, campaign.id))
    .orderBy(asc(categories.number));
  const defined = cats.filter((c) => c.specificCriterionLabel).length;
  const votes = can(user.role, "votes.reset") ? await votesSummary(db, user) : null;

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Paramètres de campagne"
        description="Ouverture de la notation et critères spécifiques des catégories. Chaque modification est journalisée."
      />

      <section className="card mb-6 p-6">
        <h2 className="text-sm font-semibold">{campaign.name}</h2>
        <CampaignStatusForm campaignId={campaign.id} status={campaign.status} transitions={allowedTransitions(campaign.status).filter((t) => t !== "counting_authorized")}
          missingSpecific={cats.length - defined}
          totalCategories={cats.length}
        />
        {campaign.status === "closed" && (
          <p className="mt-3 text-sm text-muted">
            Étape suivante :{" "}
            <Link href="/admin/depouillement" className="font-semibold underline">
              autoriser le dépouillement
            </Link>{" "}
            (confirmation renforcée).
          </p>
        )}
      </section>

      <section className="card p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Critères spécifiques (30 % de la note)</h2>
          <span className={`pill ${defined === cats.length ? "bg-success/10 text-success" : "bg-champagne text-gold-ink"}`}>
            {defined} / {cats.length} définis
          </span>
        </div>
        <p className="mt-1 max-w-3xl text-sm text-muted">
          Selon la note explicative (§ III), chaque catégorie est évaluée sur un critère correspondant à son cœur
          d&apos;activité. Sans intitulé précisé, la définition générale de la note s&apos;applique et la catégorie reste notable.
          Un intitulé saisi ici est figé dès la première évaluation soumise dans la catégorie.
        </p>
        <ul className="mt-4 divide-y divide-line">
          {cats.map((c) => (
            <li key={c.id} className="py-4">
              <SpecificCriterionForm
                categoryId={c.id}
                number={c.number}
                name={c.name}
                label={c.specificCriterionLabel}
                description={c.specificCriterionDescription}
                labelMax={SPECIFIC_LABEL_MAX}
                descriptionMax={SPECIFIC_DESCRIPTION_MAX}
              />
            </li>
          ))}
        </ul>
      </section>
      {votes && (
        <ResetVotes
          submitted={votes.submitted}
          drafts={votes.drafts}
          campaignStatus={votes.campaignStatus}
          confirmWord={RESET_CONFIRM_WORD}
        />
      )}
    </>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/avatar";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listJustifications, REVIEW_NOTE_MAX, REVIEW_NOTE_MIN } from "@/lib/justification-service";
import { criteriaForGroup, groupOf } from "@/lib/scoring/matrix";
import { ReviewForm } from "./review-form";

export const metadata: Metadata = { title: "Justifications à valider" };

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Libreville" });
const pad = (n: number) => String(n).padStart(2, "0");

export default function JustificationsPage() {
  return (
    <Suspense fallback={<SkeletonBlock className="h-96" />}>
      <Justifications />
    </Suspense>
  );
}

async function Justifications() {
  const user = await requireUser();
  if (!can(user.role, "justifications.review")) return <AccessDenied />;
  const rows = await listJustifications(db, user);
  const pending = rows.filter((r) => r.status === "pending");
  const decided = rows.filter((r) => r.status !== "pending");

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Justifications à valider"
        description="Un membre du jury qui donne exactement les mêmes notes à toutes les nominées d'une catégorie doit s'en expliquer. Tant que sa justification n'est pas acceptée, ces votes ne comptent pas. Refusée, ses notes de la catégorie sont rouvertes."
      />

      {pending.length === 0 ? (
        <EmptyState title="Aucune justification en attente." />
      ) : (
        <ul className="space-y-4">
          {pending.map((j) => (
            <li key={j.id} className="card p-5 sm:p-6">
              <Header j={j} />
              <blockquote className="mt-4 whitespace-pre-line rounded-2xl bg-ground px-5 py-4 text-sm">{j.body}</blockquote>
              <div className="mt-4">
                {j.canReview ? (
                  <ReviewForm id={j.id} jurorName={j.juror} noteMin={REVIEW_NOTE_MIN} noteMax={REVIEW_NOTE_MAX} />
                ) : (
                  <p className="text-sm text-muted">C&apos;est votre propre justification : une autre présidente ou un Super Admin doit statuer.</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {decided.length > 0 && (
        <section className="card mt-8 overflow-hidden">
          <h2 className="p-6 pb-2 text-sm font-semibold">Déjà traitées</h2>
          <ul className="divide-y divide-line">
            {decided.map((j) => (
              <li key={j.id} className="px-6 py-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p>
                    <strong>{j.juror}</strong> · catégorie {pad(j.categoryNumber)} · {j.categoryName}
                  </p>
                  <span className={`pill ${j.status === "approved" ? "bg-success/10 text-success" : "bg-danger/10 text-danger"}`}>
                    {j.status === "approved" ? "Acceptée" : "Refusée"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted">
                  « {j.body} »
                </p>
                <p className="mt-1 text-xs text-muted">
                  {j.reviewer ?? "—"}
                  {j.reviewedAt ? `, le ${dateFormat.format(j.reviewedAt)}` : ""}
                  {j.reviewNote ? ` : ${j.reviewNote}` : ""}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Header({ j }: { j: Awaited<ReturnType<typeof listJustifications>>[number] }) {
  const grid = criteriaForGroup(groupOf({ family: j.family, number: j.categoryNumber }));
  const labelOf = (code: string, fallback: string) => (code === "specific" && j.specificLabel ? j.specificLabel : fallback);
  return (
    <div className="flex flex-wrap items-start gap-4">
      <Avatar name={j.juror} size={40} />
      <div className="min-w-48 flex-1">
        <p className="font-semibold">{j.juror}</p>
        <p className="text-sm text-muted">
          Catégorie {pad(j.categoryNumber)} · {j.categoryName} · mêmes notes aux {j.nominationCount} nominées · {dateFormat.format(j.createdAt)}
        </p>
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {grid.map((c) => (
            <li key={c.code} className="pill bg-champagne !py-0.5 text-xs">
              {labelOf(c.code, c.label)} <strong className="ml-1 tabular-nums">{j.scores[c.code] ?? "—"}/5</strong>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

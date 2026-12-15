import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { PosterAvatar } from "@/components/poster-avatar";
import { posterUrls } from "@/lib/poster-service";
import { getCategoryDetail, listNomineeNames, type NominationRow } from "@/lib/queries";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { categoryLock } from "@/lib/voting-rules";
import { CategoryLockCard } from "../category-lock";
import { NOMINEE_LIMITS } from "@/lib/nominee-admin-service";
import { AddNomination } from "./add-nomination";
import { specificCriterionFor } from "@/lib/scoring/matrix";

export const metadata: Metadata = { title: "Catégorie" };

type Params = PageProps<"/categories/[numero]">["params"];

export default function CategoryPage({ params }: PageProps<"/categories/[numero]">) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-16 w-96 max-w-full animate-pulse rounded-2xl bg-sand" />
          <SkeletonBlock className="h-96" />
        </div>
      }
    >
      <Category params={params} />
    </Suspense>
  );
}

async function Category({ params }: { params: Params }) {
  const { numero } = await params;
  const number = Number(numero);
  if (!Number.isInteger(number) || number < 1 || number > 99) notFound();

  // Renvoie null aussi quand la catégorie n'est pas affectée au juré : même réponse qu'une catégorie inexistante.
  const detail = await getCategoryDetail(number);
  if (!detail) notFound();
  const { category, nominations, withdrawn } = detail;
  const user = await requireUser();
  // Un juré ne voit pas une autre catégorie tant que celle qu'il a commencée n'est pas terminée.
  const lock = user.role === "juror" ? await categoryLock(db, user.id, category.id) : null;
  if (lock) return <CategoryLockCard open={lock} />;
  const canManage = can(user.role, "nominations.manage");
  const knownNames = canManage ? await listNomineeNames() : [];
  const specific = specificCriterionFor(category);

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="mb-4 text-xs font-medium text-muted">
        <Link href="/categories" className="hover:underline">
          Catégories
        </Link>{" "}
        / Catégorie {String(category.number).padStart(2, "0")}
      </nav>
      <PageHeader
        eyebrow={`Catégorie ${String(category.number).padStart(2, "0")}`}
        title={category.name}
        description={category.description ?? undefined}
        actions={
          canManage ? (
            <AddNomination
              categoryId={category.id}
              categoryLabel={`Catégorie ${String(category.number).padStart(2, "0")} · ${category.name}`}
              knownNames={knownNames}
              limits={NOMINEE_LIMITS}
            />
          ) : undefined
        }
      />

      <section className="card mb-6 flex flex-wrap items-center gap-4 p-5">
        <span className="pill bg-champagne text-gold-ink">Critère spécifique · 30 %</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{specific.label}</p>
          <p className="text-sm text-muted">{specific.description}</p>
        </div>
      </section>

      {nominations.length === 0 ? (
        <EmptyState title="Aucune nomination dans cette catégorie." />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {nominations.map((n) => (
            <li
              key={n.id}
              className="card group relative flex h-full items-center gap-4 p-4 transition-transform focus-within:-translate-y-0.5 hover:-translate-y-0.5"
            >
              {/* La pastille ouvre l'affiche ; le reste de la carte mène à l'évaluation. */}
              <PosterAvatar
                name={n.displayName}
                poster={posterUrls(n.id, n.posterHash)}
                fallbackSrc={n.photoUrl}
                size={48}
                caption={`${n.displayName} · Catégorie ${String(category.number).padStart(2, "0")}`}
                className="z-10"
              />
              <div className="min-w-0 flex-1">
                <Link
                  href={`/categories/${category.number}/${n.id}`}
                  className="block truncate text-sm font-bold after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] group-hover:underline"
                >
                  {n.displayName}
                </Link>
                {n.headline && <p className="truncate text-xs text-muted">{n.headline}</p>}
                {n.otherCategories > 0 && (
                  <p className="mt-0.5 text-xs text-muted">
                    Nommée dans {n.otherCategories} autre{n.otherCategories > 1 ? "s" : ""} catégorie
                    {n.otherCategories > 1 ? "s" : ""}
                  </p>
                )}
              </div>
              {n.myStatus && <StatusPill status={n.myStatus} />}
            </li>
          ))}
        </ul>
      )}

      {withdrawn.length > 0 && (
        <section className="mt-8">
          <h2 className="text-sm font-semibold">Nominations retirées</h2>
          <p className="mt-1 text-xs text-muted">Visibles des seuls Super Admins et présidentes. Ouvrez-en une pour la rétablir.</p>
          <ul className="mt-3 divide-y divide-line rounded-2xl bg-card/60">
            {withdrawn.map((w) => (
              <li key={w.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm">
                <Link href={`/categories/${category.number}/${w.id}`} className="font-semibold text-muted line-through hover:underline">
                  {w.displayName}
                </Link>
                {w.withdrawnReason && <span className="text-xs text-muted">{w.withdrawnReason}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

const STATUS: Record<NonNullable<NominationRow["myStatus"]>, { label: string; className: string }> = {
  todo: { label: "À évaluer", className: "bg-ground text-muted" },
  draft: { label: "Brouillon", className: "bg-champagne text-gold-ink" },
  submitted: { label: "Soumise", className: "bg-success/10 text-success" },
  recused: { label: "Conflit déclaré", className: "bg-ground text-muted line-through" },
};

function StatusPill({ status }: { status: NonNullable<NominationRow["myStatus"]> }) {
  const s = STATUS[status];
  return <span className={`pill ${s.className}`}>{s.label}</span>;
}

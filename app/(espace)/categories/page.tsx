import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { DotRow } from "@/components/dots";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { groupByFamily, isCategoryComplete, listCategories } from "@/lib/queries";
import { unfinishedCategories } from "@/lib/voting-rules";
import { CategoryLockBanner } from "./category-lock";

export const metadata: Metadata = { title: "Catégories" };

export default function CategoriesPage() {
  return (
    <>
      <PageHeader
        eyebrow="DIWAA 2026"
        title="Catégories"
        description="Choisissez une catégorie pour voir ses nominations et les noter."
      />
      <Suspense
        fallback={
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <SkeletonBlock key={i} className="h-44" />
            ))}
          </div>
        }
      >
        <CategoryGrid />
      </Suspense>
    </>
  );
}

async function CategoryGrid() {
  const { items } = await listCategories();
  const user = await getCurrentUser();
  const isJuror = user?.role === "juror";

  if (items.length === 0) {
    return (
      <EmptyState title={isJuror ? "Aucune catégorie ne vous est affectée." : "Aucune catégorie importée."}>
        {isJuror
          ? "L'organisation vous confiera bientôt vos catégories."
          : "Lancez l'import du référentiel officiel (npm run db:seed)."}
      </EmptyState>
    );
  }

  const groups = groupByFamily(items);
  const showHeadings = groups.some((g) => g.family);
  // Une catégorie à la fois : tant qu'une catégorie commencée n'est pas terminée, les autres sont verrouillées.
  const open = isJuror && user ? await unfinishedCategories(db, user.id) : [];
  const openIds = new Set(open.map((c) => c.id));
  const isLocked = (id: string) => open.length > 0 && !openIds.has(id);

  return (
    <div className="space-y-10">
      {open.length > 0 && <CategoryLockBanner open={open} />}
      {groups.map((group) => (
        <section key={group.family ?? "sans-famille"} aria-labelledby={`famille-${group.order}`}>
          {showHeadings && (
            <div className="mb-4 flex items-baseline gap-3">
              <h2 id={`famille-${group.order}`} className="text-lg font-bold">
                {group.family ?? "Autres catégories"}
              </h2>
              <span className="text-sm text-muted">
                {group.items.length} catégorie{group.items.length > 1 ? "s" : ""}
                {!group.family && " · dossiers non encore transmis"}
              </span>
            </div>
          )}
    <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      {group.items.map((c) => {
        const complete = isCategoryComplete(c);
        const locked = isLocked(c.id) && !complete;
        const status = complete ? "Terminée" : locked ? "Verrouillée" : c.submittedCount > 0 ? "En cours" : "À commencer";
        return (
          <li key={c.id}>
            <Link
              href={`/categories/${c.number}`}
              aria-disabled={locked || undefined}
              className={`card group flex h-full flex-col gap-4 p-5 transition-transform hover:-translate-y-0.5 ${locked ? "opacity-55" : ""}`}
            >
              <div className="flex items-start gap-3">
                <span className="text-3xl font-extrabold leading-none text-gold-ink tabular-nums">
                  {String(c.number).padStart(2, "0")}
                </span>
                <h2 className="flex-1 text-sm font-bold leading-snug group-hover:underline">{c.name}</h2>
              </div>

              <div className="mt-auto space-y-3">
                <DotRow
                  total={Math.min(c.expectedCount || c.nominationCount, 40)}
                  filled={Math.min(c.submittedCount, 40)}
                  tone={complete ? "success" : "gold"}
                  label={`${c.submittedCount} évaluations soumises sur ${c.expectedCount}`}
                />
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="pill bg-ground text-ink">
                    {c.nominationCount} nomination{c.nominationCount > 1 ? "s" : ""}
                  </span>
                  <span
                    className={`pill ${
                      complete ? "bg-success/10 text-success" : c.submittedCount > 0 ? "bg-champagne text-gold-ink" : "bg-ground text-muted"
                    }`}
                  >
                    {status}
                  </span>
                  <span className="ml-auto font-semibold tabular-nums text-muted">
                    {isJuror ? "Mes évaluations" : "Reçues"} {c.submittedCount}/{c.expectedCount}
                  </span>
                </div>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
        </section>
      ))}
    </div>
  );
}

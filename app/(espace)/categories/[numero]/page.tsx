import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Avatar } from "@/components/avatar";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { getCategoryDetail, type NominationRow } from "@/lib/queries";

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
  const { category, nominations } = detail;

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
      />

      <section className="card mb-6 flex flex-wrap items-center gap-4 p-5">
        <span className="pill bg-champagne text-gold-ink">Critère spécifique · 30 %</span>
        {category.specificCriterionLabel ? (
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{category.specificCriterionLabel}</p>
            {category.specificCriterionDescription && (
              <p className="text-sm text-muted">{category.specificCriterionDescription}</p>
            )}
          </div>
        ) : (
          <p className="flex-1 text-sm text-danger">
            Non encore communiqué par l&apos;organisation. La notation de cette catégorie restera fermée tant qu&apos;il
            n&apos;est pas renseigné.
          </p>
        )}
      </section>

      {nominations.length === 0 ? (
        <EmptyState title="Aucune nomination dans cette catégorie." />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {nominations.map((n) => (
            <li key={n.id}>
              <Link
                href={`/categories/${category.number}/${n.id}`}
                className="card group flex h-full items-center gap-4 p-4 transition-transform hover:-translate-y-0.5"
              >
              <Avatar name={n.displayName} src={n.photoUrl} size={48} color />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold group-hover:underline">{n.displayName}</p>
                {n.headline && <p className="truncate text-xs text-muted">{n.headline}</p>}
                {n.otherCategories > 0 && (
                  <p className="mt-0.5 text-xs text-muted">
                    Nommée dans {n.otherCategories} autre{n.otherCategories > 1 ? "s" : ""} catégorie
                    {n.otherCategories > 1 ? "s" : ""}
                  </p>
                )}
              </div>
              {n.myStatus && <StatusPill status={n.myStatus} />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const STATUS: Record<NonNullable<NominationRow["myStatus"]>, { label: string; className: string }> = {
  todo: { label: "À évaluer", className: "bg-ground text-muted" },
  draft: { label: "Brouillon", className: "bg-champagne text-gold-ink" },
  submitted: { label: "Soumise", className: "bg-success/10 text-success" },
  recused: { label: "Récusé(e)", className: "bg-ground text-muted line-through" },
};

function StatusPill({ status }: { status: NonNullable<NominationRow["myStatus"]> }) {
  const s = STATUS[status];
  return <span className={`pill ${s.className}`}>{s.label}</span>;
}

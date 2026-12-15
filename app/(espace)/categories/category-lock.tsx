import Link from "next/link";
import type { OpenCategory } from "@/lib/voting-rules";

const pad = (n: number) => String(n).padStart(2, "0");

/** Bandeau : la ou les catégories commencées, à terminer avant d'en ouvrir une autre. */
export function CategoryLockBanner({ open }: { open: OpenCategory[] }) {
  return (
    <div role="status" className="mb-6 rounded-2xl bg-champagne px-5 py-4 text-sm">
      <p className="font-semibold">
        {open.length > 1 ? "Terminez les catégories commencées avant d'en ouvrir une autre." : "Terminez votre catégorie en cours avant d'en ouvrir une autre."}
      </p>
      <p className="mt-1 text-muted">
        Une catégorie est terminée quand toutes ses nominées sont notées et soumises, après ouverture de leur dossier complet.
      </p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {open.map((c) => (
          <li key={c.id}>
            <Link href={c.href} className="pill bg-white font-semibold hover:bg-ground">
              {pad(c.number)} · {c.name}
              <span className="ml-2 font-normal tabular-nums text-muted">
                {c.done}/{c.total}
              </span>
              <span aria-hidden className="ml-1">
                →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Page affichée à la place d'une catégorie verrouillée. */
export function CategoryLockCard({ open }: { open: OpenCategory[] }) {
  return (
    <div className="card mx-auto max-w-2xl p-8">
      <p className="eyebrow">Catégorie verrouillée</p>
      <h1 className="mt-1 text-xl font-bold">Une catégorie à la fois</h1>
      <p className="mt-2 text-sm text-muted">
        Cette catégorie s&apos;ouvrira quand vous aurez terminé {open.length > 1 ? "celles" : "celle"} que vous avez commencée
        {open.length > 1 ? "s" : ""}.
      </p>
      <div className="mt-5">
        <CategoryLockBanner open={open} />
      </div>
      <Link href="/categories" className="text-sm font-semibold hover:underline">
        ← Toutes les catégories
      </Link>
    </div>
  );
}

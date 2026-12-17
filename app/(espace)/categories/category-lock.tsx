import Link from "next/link";
import type { OpenCategory } from "@/lib/voting-rules";

const pad = (n: number) => String(n).padStart(2, "0");

/** Rappel : les catégories commencées et pas encore terminées. Les autres catégories restent ouvertes. */
export function CategoryLockBanner({ open }: { open: OpenCategory[] }) {
  return (
    <div role="status" className="mb-6 rounded-2xl bg-champagne px-5 py-4 text-sm">
      <p className="font-semibold">
        {open.length > 1 ? "Vous avez des catégories en cours." : "Vous avez une catégorie en cours."}
      </p>
      <p className="mt-1 text-muted">Une catégorie est terminée quand toutes ses nominées sont notées et soumises.</p>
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

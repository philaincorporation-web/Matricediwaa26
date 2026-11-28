import Link from "next/link";
import { HOME_PATH } from "@/lib/auth/constants";

export default function NotFound() {
  return (
    <main className="grid min-h-[70dvh] place-items-center p-6">
      <div className="card max-w-md p-10 text-center">
        <div aria-hidden className="mx-auto mb-5 flex w-fit gap-1.5">
          {[0, 1, 2].map((i) => (
            <span key={i} className={`size-3 rounded-full ${i === 1 ? "bg-gold" : "bg-sand"}`} />
          ))}
        </div>
        <p className="eyebrow">Erreur 404</p>
        <h1 className="mt-2 text-xl font-bold">Page introuvable</h1>
        <p className="mt-2 text-sm text-muted">
          Cette page n&apos;existe pas, ou elle ne fait pas partie de votre périmètre.
        </p>
        <Link href={HOME_PATH} className="btn btn-primary mt-6">
          Retour à la vue d&apos;ensemble
        </Link>
      </div>
    </main>
  );
}

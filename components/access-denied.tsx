import Link from "next/link";
import { EmptyState } from "@/components/page-header";
import { HOME_PATH } from "@/lib/auth/constants";

export function AccessDenied() {
  return (
    <EmptyState title="Accès réservé">
      <p>Cette rubrique est réservée à l&apos;organisation. Si vous pensez qu&apos;il s&apos;agit d&apos;une erreur, contactez un Super Admin.</p>
      <Link href={HOME_PATH} className="btn btn-ghost mt-4">
        Retour à la vue d&apos;ensemble
      </Link>
    </EmptyState>
  );
}

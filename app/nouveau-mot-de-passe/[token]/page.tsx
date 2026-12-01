import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth-shell";
import { findValidReset } from "@/lib/accounts";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Nouveau mot de passe" };

export default function ResetPage({ params }: PageProps<"/nouveau-mot-de-passe/[token]">) {
  return (
    <AuthShell title="Nouveau mot de passe" subtitle="Choisissez un nouveau mot de passe pour votre compte.">
      <Suspense fallback={<p className="text-sm text-muted">Vérification du lien…</p>}>
        <Reset params={params} />
      </Suspense>
    </AuthShell>
  );
}

async function Reset({ params }: { params: PageProps<"/nouveau-mot-de-passe/[token]">["params"] }) {
  const { token } = await params;
  const account = token.length <= 100 ? await findValidReset(token) : null;

  if (!account) {
    return (
      <div className="space-y-4 text-sm">
        <p className="rounded-xl bg-danger/10 px-4 py-3 font-medium text-danger">
          Ce lien ne fonctionne plus : il a déjà servi ou il a expiré. Demandez-en un nouveau à l&apos;organisation.
        </p>
        <Link href="/connexion" className="btn btn-ghost">
          Retour à la connexion
        </Link>
      </div>
    );
  }

  return <ResetForm token={token} name={account.name} email={account.email} />;
}

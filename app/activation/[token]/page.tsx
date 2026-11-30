import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth-shell";
import { findValidActivation } from "@/lib/accounts";
import { ActivationForm } from "./activation-form";

export const metadata: Metadata = { title: "Activation du compte" };

export default function ActivationPage({ params }: PageProps<"/activation/[token]">) {
  return (
    <AuthShell title="Activer votre compte" subtitle="Choisissez votre mot de passe personnel.">
      <Suspense fallback={<p className="text-sm text-muted">Vérification du lien…</p>}>
        <Activation params={params} />
      </Suspense>
    </AuthShell>
  );
}

async function Activation({ params }: { params: PageProps<"/activation/[token]">["params"] }) {
  const { token } = await params;
  const account = token.length <= 100 ? await findValidActivation(token) : null;

  if (!account) {
    return (
      <div className="space-y-4 text-sm">
        <p className="rounded-xl bg-danger/10 px-4 py-3 font-medium text-danger">
          Ce lien ne fonctionne plus : il a déjà servi ou il a expiré. Demandez-en un nouveau à l&apos;organisation.
        </p>
        <p className="text-muted">Demandez un nouveau lien à l&apos;organisation.</p>
        <Link href="/connexion" className="btn btn-ghost">
          Retour à la connexion
        </Link>
      </div>
    );
  }

  return <ActivationForm token={token} name={account.name} email={account.email} />;
}

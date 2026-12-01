import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { mailConfigured } from "@/lib/mailer";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "Mot de passe oublié" };

export default function ForgotPage() {
  return (
    <AuthShell title="Mot de passe oublié" subtitle="Recevez par e-mail un lien pour en choisir un nouveau.">
      {mailConfigured() ? (
        <ForgotForm />
      ) : (
        <div className="space-y-4 text-sm">
          <p className="rounded-xl bg-champagne px-4 py-3 font-medium">
            Demandez à l&apos;organisation un lien pour choisir un nouveau mot de passe.
          </p>
          <Link href="/connexion" className="btn btn-ghost">
            Retour à la connexion
          </Link>
        </div>
      )}
    </AuthShell>
  );
}

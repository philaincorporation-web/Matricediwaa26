import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth-shell";
import { InstallBanner } from "@/components/install-banner";
import { HOME_PATH } from "@/lib/auth/constants";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default function LoginPage() {
  return (
    <AuthShell title="Connexion" subtitle="Accédez à votre espace de notation.">
      <Suspense fallback={<LoginForm />}>
        <AlreadySignedIn />
      </Suspense>
      <InstallBanner compact />
    </AuthShell>
  );
}

/** Déjà connecté (favori, onglet restauré) : on va droit à l'espace plutôt que de redemander le mot de passe. */
async function AlreadySignedIn() {
  if (await getCurrentUser()) redirect(HOME_PATH);
  return <LoginForm />;
}

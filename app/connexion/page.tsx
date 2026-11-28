import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default function LoginPage() {
  return (
    <AuthShell title="Connexion" subtitle="Accédez à votre espace de notation.">
      <LoginForm />
    </AuthShell>
  );
}

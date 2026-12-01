"use client";

import Link from "next/link";
import { useActionState } from "react";
import { login } from "@/app/actions/auth";
import { FieldError, FormAlert } from "@/components/auth-shell";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <form action={action} className="space-y-5" noValidate>
      <FormAlert message={state?.error} />
      <div>
        <label htmlFor="email" className="mb-1.5 block text-sm font-semibold">
          Adresse e-mail
        </label>
        <input id="email" name="email" type="email" autoComplete="email" required className="field" />
        <FieldError messages={state?.fieldErrors?.email} />
      </div>
      <div>
        <label htmlFor="password" className="mb-1.5 block text-sm font-semibold">
          Mot de passe
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="field"
        />
        <FieldError messages={state?.fieldErrors?.password} />
      </div>
      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Connexion…" : "Se connecter"}
      </button>
      <p className="text-center text-xs text-muted">
        Pas encore de compte ? L&apos;organisation vous enverra un lien pour créer votre accès.
      </p>
      <p className="text-center text-xs">
        <Link href="/mot-de-passe-oublie" className="font-semibold text-ink hover:underline">
          Mot de passe oublié ?
        </Link>
      </p>
    </form>
  );
}

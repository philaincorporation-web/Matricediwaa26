"use client";

import Link from "next/link";
import { useActionState } from "react";
import { forgotPassword } from "@/app/actions/auth";
import { FieldError, FormAlert } from "@/components/auth-shell";

export function ForgotForm() {
  const [state, action, pending] = useActionState(forgotPassword, undefined);

  if (state?.sent) {
    return (
      <div className="space-y-4 text-sm">
        <p className="rounded-xl bg-success/10 px-4 py-3 font-medium text-success">
          Si cette adresse correspond à un compte du jury, un e-mail vient de partir. Pensez à regarder dans les indésirables.
        </p>
        <p className="text-muted">Le lien reste valable 24 heures. Rien reçu ? Demandez-en un à l&apos;organisation.</p>
        <Link href="/connexion" className="btn btn-ghost">
          Retour à la connexion
        </Link>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-5">
      <FormAlert message={state?.error} />
      <div>
        <label htmlFor="email" className="mb-1.5 block text-sm font-semibold">
          Adresse e-mail
        </label>
        <input id="email" name="email" type="email" autoComplete="email" required className="field" />
        <FieldError messages={state?.fieldErrors?.email} />
      </div>
      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Envoi…" : "Recevoir le lien"}
      </button>
      <p className="text-center text-xs">
        <Link href="/connexion" className="font-semibold text-muted hover:underline">
          Retour à la connexion
        </Link>
      </p>
    </form>
  );
}

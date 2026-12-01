"use client";

import { useActionState } from "react";
import { resetPasswordAction } from "@/app/actions/auth";
import { FieldError, FormAlert } from "@/components/auth-shell";
import { PASSWORD_HINT } from "@/app/activation/[token]/password-hint";

export function ResetForm({ token, name, email }: { token: string; name: string; email: string }) {
  const [state, action, pending] = useActionState(resetPasswordAction, undefined);
  return (
    <form action={action} className="space-y-5">
      <FormAlert message={state?.error} />
      <div className="rounded-xl bg-ground px-4 py-3 text-sm">
        <p className="font-semibold">{name}</p>
        <p className="text-muted">{email}</p>
      </div>
      <input type="hidden" name="token" value={token} />
      {/* Champ e-mail caché pour les gestionnaires de mots de passe. */}
      <input type="email" name="username" value={email} autoComplete="username" readOnly hidden />
      <div>
        <label htmlFor="password" className="mb-1.5 block text-sm font-semibold">
          Nouveau mot de passe
        </label>
        <input id="password" name="password" type="password" autoComplete="new-password" required className="field" />
        <p className="mt-1.5 text-xs text-muted">{PASSWORD_HINT}</p>
        <FieldError messages={state?.fieldErrors?.password} />
      </div>
      <div>
        <label htmlFor="confirm" className="mb-1.5 block text-sm font-semibold">
          Confirmation
        </label>
        <input id="confirm" name="confirm" type="password" autoComplete="new-password" required className="field" />
        <FieldError messages={state?.fieldErrors?.confirm} />
      </div>
      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Enregistrement…" : "Enregistrer et me connecter"}
      </button>
    </form>
  );
}

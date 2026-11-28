"use client";

import { useActionState } from "react";
import { assignAction } from "../actions";

export function AssignmentForm({
  categoryId,
  jurors,
}: {
  categoryId: string;
  jurors: { id: string; name: string; status: string; assigned: boolean }[];
}) {
  const [state, action, pending] = useActionState(assignAction, undefined);

  if (jurors.length === 0) {
    return <p className="text-sm text-muted">Aucun compte de membre du jury. Créez-les dans « Membres et comptes ».</p>;
  }

  return (
    <form action={action}>
      <input type="hidden" name="categoryId" value={categoryId} />
      <fieldset>
        <legend className="sr-only">Jurés affectés à cette catégorie</legend>
        <ul className="flex flex-wrap gap-2">
          {jurors.map((j) => (
            <li key={j.id}>
              <label className="flex cursor-pointer items-center gap-2 rounded-full bg-ground px-3 py-1.5 text-sm font-medium has-[:checked]:bg-ink has-[:checked]:text-white">
                <input type="checkbox" name="jurorIds" value={j.id} defaultChecked={j.assigned} className="size-4 accent-gold" />
                {j.name}
                {j.status === "invited" && <span className="text-xs opacity-70">(non activé)</span>}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-primary !py-2 text-xs">
          {pending ? "Enregistrement…" : "Enregistrer les affectations"}
        </button>
        {state?.error && <p className="text-sm font-medium text-danger">{state.error}</p>}
        {state?.ok && <p className="text-sm font-medium text-success">{state.ok}</p>}
      </div>
    </form>
  );
}

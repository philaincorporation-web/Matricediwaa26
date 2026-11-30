"use client";

import { useActionState } from "react";
import { trendsAccessAction, trendsAccessAllAction } from "./actions";

/** Interrupteurs « Tendances » et « Excel » d'un membre du jury (Super Admin). */
export function TrendsAccessToggles({ userId, trends, exportEnabled }: { userId: string; trends: boolean; exportEnabled: boolean }) {
  const [state, action, pending] = useActionState(trendsAccessAction, undefined);

  const toggle = (field: "trends" | "export", on: boolean, label: string, disabled = false) => (
    <form action={action}>
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="field" value={field} />
      <input type="hidden" name="value" value={on ? "off" : "on"} />
      <button
        type="submit"
        role="switch"
        aria-checked={on}
        disabled={pending || disabled}
        title={disabled ? "Ouvrez d'abord les tendances" : on ? `${label} : cliquer pour fermer` : `${label} : cliquer pour ouvrir`}
        className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold transition-colors disabled:opacity-50 ${
          on ? "bg-success/10 text-success hover:bg-success/20" : "bg-ground text-muted hover:bg-sand"
        }`}
      >
        <span aria-hidden className={`relative h-3.5 w-6 rounded-full transition-colors ${on ? "bg-success" : "bg-faint"}`}>
          <span className={`absolute top-0.5 size-2.5 rounded-full bg-white transition-all ${on ? "left-3" : "left-0.5"}`} />
        </span>
        {label}
      </button>
    </form>
  );

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[0.6875rem] font-semibold uppercase tracking-wider text-muted">Résultats</span>
      {toggle("trends", trends, "Tendances")}
      {toggle("export", trends && exportEnabled, "Excel", !trends)}
      {state?.error && <span className="text-xs font-medium text-danger">{state.error}</span>}
    </div>
  );
}

/** Réglage d'un coup pour tous les membres du jury. */
export function TrendsAccessForAll() {
  const [state, action, pending] = useActionState(trendsAccessAllAction, undefined);

  const button = (field: "trends" | "export", on: boolean, label: string) => (
    <button
      type="submit"
      name="field"
      value={field}
      formAction={(data) => {
        data.set("field", field);
        data.set("value", on ? "on" : "off");
        if (!window.confirm(`${label} pour tous les membres du jury ?`)) return;
        action(data);
      }}
      disabled={pending}
      className="btn btn-ghost !px-3 !py-1.5 text-xs"
    >
      {label}
    </button>
  );

  return (
    <div className="rounded-2xl bg-ground p-4 text-sm">
      <p className="font-semibold">Tendances des résultats pour tout le jury</p>
      <p className="mt-1 text-xs text-muted">
        Page Résultats, avant la publication officielle. Réglable aussi membre par membre ci-dessous.
      </p>
      <form className="mt-3 flex flex-wrap gap-2">
        {button("trends", true, "Ouvrir les tendances")}
        {button("trends", false, "Fermer les tendances")}
        {button("export", true, "Autoriser l'Excel")}
        {button("export", false, "Bloquer l'Excel")}
      </form>
      {state?.error && <p className="mt-2 text-xs font-medium text-danger">{state.error}</p>}
      {state?.ok && <p className="mt-2 text-xs font-medium text-success">{state.ok}</p>}
    </div>
  );
}

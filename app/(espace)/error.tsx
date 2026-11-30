"use client";

import { useEffect } from "react";

export default function EspaceError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="card mx-auto mt-10 max-w-md p-10 text-center">
      <p className="eyebrow">Incident</p>
      <h1 className="mt-2 text-xl font-bold">Quelque chose s&apos;est mal passé</h1>
      <p className="mt-2 text-sm text-muted">
        Rien de ce que vous avez enregistré n&apos;est perdu. Réessayez, et si ça continue, prévenez
        l&apos;organisation{error.digest ? ` (référence ${error.digest})` : ""}.
      </p>
      <button type="button" onClick={reset} className="btn btn-primary mt-6">
        Réessayer
      </button>
    </div>
  );
}

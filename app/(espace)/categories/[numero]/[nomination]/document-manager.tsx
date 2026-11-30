"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useRef, useState } from "react";
import { addDocumentLinkAction, removeDocumentAction } from "./admin-actions";

const MAX_BYTES = 4_000_000;
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";

type ManualDocument = { id: string; name: string; kind: string; source: "link" | "upload" };

const KIND_OPTIONS = [
  { value: "other", label: "Pièce justificative" },
  { value: "cv", label: "CV" },
  { value: "portfolio", label: "Portfolio" },
];

/** Pièces ajoutées à la main par la direction du jury : fichier (4 Mo au plus) ou lien. */
export function DocumentManager({ nominationId, documents }: { nominationId: string; documents: ManualDocument[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<"file" | "link">("file");
  const [linkState, addLink, addingLink] = useActionState(addDocumentLinkAction, undefined);
  const [removeState, remove, removing] = useActionState(removeDocumentAction, undefined);
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState<{ ok?: string; error?: string } | null>(null);
  const fileForm = useRef<HTMLFormElement>(null);

  async function uploadFile(form: HTMLFormElement) {
    const data = new FormData(form);
    const file = data.get("file");
    setUploadMessage(null);
    if (!(file instanceof File) || file.size === 0) return setUploadMessage({ error: "Choisissez un fichier." });
    if (file.size > MAX_BYTES) {
      return setUploadMessage({ error: "Fichier trop lourd (4 Mo au maximum). Pour un fichier plus lourd, ajoutez plutôt un lien." });
    }
    setUploading(true);
    try {
      const res = await fetch(`/api/dossiers/${nominationId}/pieces`, { method: "POST", body: data });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        return setUploadMessage({ error: body?.error ?? "L'envoi n'a pas abouti." });
      }
      form.reset();
      setUploadMessage({ ok: "Pièce ajoutée." });
      router.refresh();
    } catch {
      setUploadMessage({ error: "Connexion perdue : la pièce n'a pas été envoyée." });
    } finally {
      setUploading(false);
    }
  }

  const message = mode === "file" ? uploadMessage : linkState;

  return (
    <section className="card p-6 text-sm">
      <p className="eyebrow">Direction du jury</p>
      <h2 className="mt-1 font-semibold">Pièces ajoutées par la direction</h2>
      <p className="mt-1 text-xs text-muted">
        Elles apparaissent dans les pièces justificatives, pour tout le jury. Celles du Drive se gèrent dans le Drive.
      </p>

      {documents.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-2xl bg-ground">
          {documents.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="rounded-lg bg-sand px-2 py-0.5 text-[0.6875rem] font-bold">{d.source === "link" ? "Lien" : "Fichier"}</span>
              <span className="min-w-0 flex-1 truncate font-medium" title={d.name}>
                {d.name}
              </span>
              <button
                type="button"
                disabled={removing}
                className="text-xs font-semibold text-danger hover:underline"
                onClick={() => {
                  if (!window.confirm(`Supprimer « ${d.name} » ?`)) return;
                  const data = new FormData();
                  data.set("documentId", d.id);
                  startTransition(() => remove(data));
                }}
              >
                Supprimer
              </button>
            </li>
          ))}
        </ul>
      )}
      {removeState?.error && <p className="mt-2 font-medium text-danger">{removeState.error}</p>}

      <div className="mt-5 flex gap-1 rounded-full bg-ground p-1 text-xs font-semibold" role="tablist" aria-label="Type de pièce">
        {(["file", "link"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`flex-1 rounded-full px-3 py-1.5 ${mode === m ? "bg-card shadow-[var(--shadow-card)]" : "text-muted"}`}
          >
            {m === "file" ? "Envoyer un fichier" : "Ajouter un lien"}
          </button>
        ))}
      </div>

      {mode === "file" ? (
        <form
          ref={fileForm}
          onSubmit={(e) => {
            e.preventDefault();
            void uploadFile(e.currentTarget);
          }}
          className="mt-4 space-y-3"
        >
          <DocumentFields />
          <label className="block font-semibold">
            Fichier <span className="font-normal text-muted">(PDF, JPEG, PNG ou WebP · 4 Mo au plus)</span>
            <input name="file" type="file" accept={ACCEPT} required className="field mt-1.5 font-normal" />
          </label>
          <button type="submit" disabled={uploading} className="btn btn-primary !px-4 !py-2 text-xs">
            {uploading ? "Envoi…" : "Ajouter la pièce"}
          </button>
        </form>
      ) : (
        <form action={addLink} className="mt-4 space-y-3">
          <input type="hidden" name="nominationId" value={nominationId} />
          <DocumentFields />
          <label className="block font-semibold">
            Lien
            <input name="url" type="url" required placeholder="https://drive.google.com/…" className="field mt-1.5 font-normal" />
          </label>
          <p className="text-xs text-muted">Vérifiez que le lien s&apos;ouvre sans compte particulier (partage « tous les utilisateurs disposant du lien »).</p>
          <button type="submit" disabled={addingLink} className="btn btn-primary !px-4 !py-2 text-xs">
            {addingLink ? "Ajout…" : "Ajouter le lien"}
          </button>
        </form>
      )}
      {message?.error && <p className="mt-2 font-medium text-danger">{message.error}</p>}
      {message?.ok && <p className="mt-2 font-medium text-success">{message.ok}</p>}
    </section>
  );
}

function DocumentFields() {
  return (
    <div className="grid gap-3 sm:grid-cols-[1fr_11rem]">
      <label className="block font-semibold">
        Titre
        <input name="name" required minLength={2} maxLength={160} placeholder="Ex. : Attestation de prix 2025" className="field mt-1.5 font-normal" />
      </label>
      <label className="block font-semibold">
        Type
        <select name="kind" defaultValue="other" className="field mt-1.5 font-normal">
          {KIND_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

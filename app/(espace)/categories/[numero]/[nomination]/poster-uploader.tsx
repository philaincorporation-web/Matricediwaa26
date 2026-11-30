"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { codeFromPosterQr, mergeCode } from "@/lib/nomination-code";
import { thumbnailCrop } from "@/lib/poster-frame";
import { removePosterAction, uploadPosterAction } from "./admin-actions";

const ACCEPT = "image/jpeg,image/png,image/webp";
const RAW_MAX_BYTES = 20 * 1024 * 1024;
/** Les deux images doivent tenir ensemble sous la limite d'envoi (1 Mo). */
const POSTER_BUDGET = 850_000;

type Prepared = {
  poster: Blob;
  thumb: Blob;
  posterUrl: string;
  thumbUrl: string;
  official: boolean;
  /** Code lu dans le QR code de l'affiche (adresse de vote), s'il a pu être lu. */
  detectedCode: string | null;
  at: number;
};

/** Lit le QR code de l'affiche : d'abord le coin bas-droit (emplacement sur les affiches officielles), puis l'image entière. */
function readPosterCode(bitmap: ImageBitmap): string | null {
  const scan = (sx: number, sy: number, sw: number, sh: number, scale: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return codeFromPosterQr(jsQR(data, width, height)?.data);
  };
  const { width: w, height: h } = bitmap;
  return (
    scan(w * 0.8, h * 0.75, w * 0.2, h * 0.22, Math.min(1, 700 / (w * 0.2))) ??
    scan(0, 0, w, h, Math.min(1, 1200 / Math.max(w, h)))
  );
}

const toJpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encodage"))), "image/jpeg", quality));

/** Réduit l'affiche (1400 px au plus) et découpe la pastille, entièrement dans le navigateur. */
async function prepare(file: File): Promise<Prepared> {
  const bitmap = await createImageBitmap(file);
  try {
    // Affiche : on baisse la qualité puis la taille jusqu'à tenir dans le budget.
    let poster: Blob | null = null;
    for (const max of [1400, 1200, 1000]) {
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const q of [0.85, 0.75, 0.65]) {
        const blob = await toJpeg(canvas, q);
        if (blob.size <= POSTER_BUDGET) {
          poster = blob;
          break;
        }
      }
      if (poster) break;
    }
    if (!poster) throw new Error("trop lourde");

    const crop = thumbnailCrop(bitmap.width, bitmap.height);
    const t = document.createElement("canvas");
    t.width = 256;
    t.height = 256;
    t.getContext("2d")!.drawImage(bitmap, crop.left, crop.top, crop.size, crop.size, 0, 0, 256, 256);
    const thumb = await toJpeg(t, 0.82);
    return {
      poster,
      thumb,
      posterUrl: URL.createObjectURL(poster),
      thumbUrl: URL.createObjectURL(thumb),
      official: Math.abs(bitmap.width - bitmap.height) / Math.max(bitmap.width, bitmap.height) < 0.02,
      detectedCode: readPosterCode(bitmap),
      at: Date.now(),
    };
  } finally {
    bitmap.close();
  }
}

export function PosterUploader({
  nominationId,
  currentThumb,
  currentCode,
}: {
  nominationId: string;
  currentThumb: string | null;
  /** Code officiel déjà enregistré (null s'il n'y en a pas ou s'il est provisoire). */
  currentCode: string | null;
}) {
  const codeRef = useRef<HTMLInputElement>(null);
  const [uploadState, upload, uploading] = useActionState(uploadPosterAction, undefined);
  const [removeState, remove, removing] = useActionState(removePosterAction, undefined);
  const [draft, setPrepared] = useState<Prepared | null>(null);
  // Un aperçu disparaît dès qu'un enregistrement plus récent a réussi.
  const prepared = draft && !(uploadState?.ok && (uploadState.at ?? 0) > draft.at) ? draft : null;
  const [preparing, setPreparing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = uploading || removing || preparing;

  // Les aperçus sont libérés dès qu'ils ne servent plus.
  useEffect(
    () => () => {
      if (draft) {
        URL.revokeObjectURL(draft.posterUrl);
        URL.revokeObjectURL(draft.thumbUrl);
      }
    },
    [draft],
  );

  async function onFile(file: File | undefined) {
    setLocalError(null);
    if (!file) return;
    if (!ACCEPT.split(",").includes(file.type)) return setLocalError("Formats acceptés : JPEG, PNG ou WebP.");
    if (file.size > RAW_MAX_BYTES) return setLocalError("Image trop lourde (20 Mo maximum).");
    setPreparing(true);
    try {
      setPrepared(await prepare(file));
    } catch {
      setLocalError("Cette image n'a pas pu être lue.");
    } finally {
      setPreparing(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function save() {
    if (!prepared) return;
    const data = new FormData();
    data.set("nominationId", nominationId);
    data.set("poster", prepared.poster, "affiche.jpg");
    data.set("thumb", prepared.thumb, "pastille.jpg");
    data.set("code", codeRef.current?.value ?? "");
    startTransition(() => upload(data));
  }

  const message = localError ?? uploadState?.error ?? removeState?.error;
  const ok = !prepared && (uploadState?.ok ?? removeState?.ok);

  return (
    <div className="mt-4 border-t border-line pt-4">
      <p className="font-semibold">Affiche officielle</p>
      {prepared ? (
        <div className="mt-3">
          <div className="flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local avant envoi */}
            <img src={prepared.thumbUrl} alt="Aperçu de la pastille" className="size-16 rounded-full object-cover ring-2 ring-gold-soft" />
            {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local avant envoi */}
            <img src={prepared.posterUrl} alt="Aperçu de l'affiche" className="h-24 w-auto rounded-lg bg-night object-contain" />
          </div>
          <label className="mt-3 block text-xs font-semibold">
            Code de nomination
            <input
              ref={codeRef}
              key={prepared.at}
              name="code"
              defaultValue={prepared.detectedCode ? mergeCode(currentCode, prepared.detectedCode) : (currentCode ?? "")}
              placeholder="Ex. : FACMA01"
              maxLength={40}
              className="field mt-1 font-mono font-normal uppercase"
            />
          </label>
          <p className="mt-1 text-xs text-muted">
            {prepared.detectedCode
              ? "Lu automatiquement sur le QR code de l'affiche. Vous pouvez le corriger."
              : "Le QR code de l'affiche n'a pas pu être lu : saisissez le code s'il est connu."}
          </p>
          <p className="mt-2 text-xs text-muted">
            {prepared.official
              ? "Affiche carrée : la pastille est cadrée sur la photo, comme pour les affiches officielles."
              : "La pastille est cadrée sur le haut de l'image."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={save} disabled={busy} className="btn btn-primary !px-4 !py-2 text-xs">
              {uploading ? "Envoi…" : "Enregistrer cette affiche"}
            </button>
            <button type="button" onClick={() => setPrepared(null)} disabled={busy} className="btn btn-ghost !px-4 !py-2 text-xs">
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {currentThumb && (
            // eslint-disable-next-line @next/next/no-img-element -- image servie par notre API
            <img src={currentThumb} alt="" className="size-12 rounded-full object-cover ring-2 ring-gold-soft" />
          )}
          <label className={`btn btn-ghost !px-4 !py-2 text-xs ${busy ? "pointer-events-none opacity-50" : "cursor-pointer"}`}>
            {preparing ? "Préparation…" : currentThumb ? "Remplacer l'affiche" : "Importer une affiche"}
            <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" disabled={busy} onChange={(e) => void onFile(e.target.files?.[0])} />
          </label>
          {currentThumb && (
            <button
              type="button"
              disabled={busy}
              className="btn !px-4 !py-2 text-xs text-danger hover:bg-danger/10"
              onClick={() => {
                if (!window.confirm("Retirer l'affiche de cette nomination ? La pastille affichera de nouveau les initiales.")) return;
                const data = new FormData();
                data.set("nominationId", nominationId);
                startTransition(() => remove(data));
              }}
            >
              {removing ? "Retrait…" : "Retirer"}
            </button>
          )}
        </div>
      )}
      {message && <p className="mt-2 text-sm font-medium text-danger">{message}</p>}
      {ok && <p className="mt-2 text-sm font-medium text-success">{ok}</p>}
    </div>
  );
}

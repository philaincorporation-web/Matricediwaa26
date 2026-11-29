"use client";

import { useRef, useState } from "react";
import { Avatar } from "@/components/avatar";

export type PosterUrls = { thumb: string; full: string } | null;

/**
 * Pastille de profil d'une nominée. Avec une affiche officielle : la pastille montre la photo de l'affiche
 * et s'ouvre, au clic, sur l'affiche entière (fenêtre modale, fermeture par bouton, Échap ou clic à côté).
 * Sans affiche : initiales ou photo du dossier, comme avant.
 */
export function PosterAvatar({
  name,
  poster,
  fallbackSrc,
  size,
  caption,
  className = "",
}: {
  name: string;
  poster: PosterUrls;
  fallbackSrc?: string | null;
  size: number;
  caption?: string;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // L'affiche entière (plusieurs centaines de Ko) n'est chargée qu'à la première ouverture.
  const [opened, setOpened] = useState(false);

  if (!poster) return <Avatar name={name} src={fallbackSrc} size={size} color />;

  const open = () => {
    setOpened(true);
    dialog.current?.showModal();
  };
  const close = () => dialog.current?.close();

  return (
    <>
      <button
        type="button"
        onClick={open}
        className={`group/poster relative shrink-0 rounded-full ${className}`}
        style={{ width: size, height: size }}
        aria-haspopup="dialog"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- image servie par notre API, dimensions connues */}
        <img
          src={poster.thumb}
          alt=""
          width={size}
          height={size}
          className="size-full rounded-full object-cover ring-2 ring-gold-soft transition-transform duration-200 group-hover/poster:scale-105"
        />
        <span
          aria-hidden
          className="absolute -bottom-0.5 -right-0.5 grid place-items-center rounded-full bg-ink text-white ring-2 ring-card"
          style={{ width: Math.max(18, size * 0.3), height: Math.max(18, size * 0.3) }}
        >
          <svg viewBox="0 0 24 24" className="size-[60%]" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round">
            <circle cx="11" cy="11" r="6" />
            <path d="m20 20-4.5-4.5M11 8.5v5M8.5 11h5" />
          </svg>
        </span>
        <span className="sr-only">Voir l&apos;affiche officielle de {name}</span>
      </button>

      <dialog
        ref={dialog}
        aria-label={`Affiche officielle · ${name}`}
        className="poster-dialog m-auto w-[min(92vw,86dvh,52rem)] overflow-visible bg-transparent p-0 backdrop:bg-night/80"
        // Un clic sur le fond (hors de l'affiche) ferme la fenêtre.
        onClick={(e) => e.target === e.currentTarget && close()}
      >
        <figure className="relative">
          <button
            type="button"
            onClick={close}
            className="absolute -top-12 right-0 flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-ink shadow-lg hover:bg-champagne"
          >
            Fermer
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
          {opened && (
            // eslint-disable-next-line @next/next/no-img-element -- image servie par notre API
            <img
              src={poster.full}
              alt={`Affiche officielle DIWAA 2026 de ${name}`}
              width={1400}
              height={1400}
              className="aspect-square w-full rounded-2xl bg-night object-contain shadow-2xl"
            />
          )}
          {caption && <figcaption className="mt-3 text-center text-sm font-medium text-white">{caption}</figcaption>}
        </figure>
      </dialog>
    </>
  );
}

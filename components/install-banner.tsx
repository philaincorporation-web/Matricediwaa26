"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * Invitation insistante à installer l'application sur téléphone : une fois installée, l'espace jury s'ouvre
 * depuis l'écran d'accueil et reste connecté, sans dépendre d'un onglet de navigateur.
 * Masquée dans l'application installée et sur ordinateur. « Plus tard » ne la cache que jusqu'à la fermeture de l'onglet.
 */

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Kind = "hidden" | "android" | "ios" | "ios-other" | "unsupported";

const DISMISS_KEY = "diwaa-install-later";
const noop = () => () => {};

/** Navigateurs qui ne savent pas installer une application web (ou l'enferment dans une autre appli). */
const UNSUPPORTED = /PHX\/|UCBrowser|Opera Mini|OPiOS|; wv\)|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Snapchat|GSA\//;

function detect(): Kind {
  const ua = navigator.userAgent;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  if (standalone || (!ios && !android)) return "hidden";
  if (ios) return /CriOS|FxiOS|EdgiOS|OPiOS|FBAN|FBAV|Instagram|GSA\//.test(ua) ? "ios-other" : "ios";
  return UNSUPPORTED.test(ua) ? "unsupported" : "android";
}

export function InstallBanner({ compact = false }: { compact?: boolean }) {
  const kind = useSyncExternalStore<Kind>(noop, detect, () => "hidden");
  const [prompt, setPrompt] = useState<InstallEvent | null>(null);
  const laterThisTab = useSyncExternalStore(noop, () => sessionStorage.getItem(DISMISS_KEY) === "1", () => false);
  const [dismissed, setDismissed] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showSteps, setShowSteps] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (kind === "hidden" || dismissed || laterThisTab) return null;
  if (installed) {
    return (
      <Shell compact={compact}>
        <p className="font-semibold">Application installée.</p>
        <p className="mt-1 text-sm text-white/80">Ouvrez désormais « Jury DIWAA » depuis l&apos;écran d&apos;accueil de votre téléphone.</p>
      </Shell>
    );
  }

  const url = `${location.origin}/tableau-de-bord`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt("Copiez ce lien et ouvrez-le dans Chrome :", url);
    }
  };
  const later = () => {
    sessionStorage.setItem(DISMISS_KEY, "1");
    setDismissed(true);
  };

  return (
    <Shell compact={compact}>
      <p className="font-semibold">Installez l&apos;application « Jury DIWAA » sur votre téléphone</p>
      <p className="mt-1 text-sm text-white/80">
        Elle s&apos;ouvre d&apos;un geste depuis l&apos;écran d&apos;accueil et vous garde connecté : plus besoin de passer par le navigateur ni de
        retaper votre mot de passe.
      </p>

      {kind === "android" && (
        <div className="mt-3 flex flex-wrap gap-2">
          {prompt ? (
            <button
              type="button"
              className="btn btn-gold"
              onClick={async () => {
                await prompt.prompt();
                if ((await prompt.userChoice).outcome === "accepted") setInstalled(true);
                setPrompt(null);
              }}
            >
              Installer l&apos;application
            </button>
          ) : (
            <button type="button" className="btn btn-gold" onClick={() => setShowSteps((v) => !v)}>
              Comment installer ?
            </button>
          )}
          <Later onClick={later} />
        </div>
      )}
      {kind === "android" && !prompt && showSteps && (
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-white/90">
          <li>
            Touchez le menu <strong>⋮</strong> en haut à droite de Chrome.
          </li>
          <li>
            Choisissez <strong>Installer l&apos;application</strong> ou <strong>Ajouter à l&apos;écran d&apos;accueil</strong>.
          </li>
          <li>Ouvrez ensuite « Jury DIWAA » depuis l&apos;écran d&apos;accueil.</li>
        </ol>
      )}

      {kind === "ios" && (
        <>
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-white/90">
            <li>
              Touchez le bouton <strong>Partager</strong> de Safari (le carré avec une flèche vers le haut).
            </li>
            <li>
              Choisissez <strong>Sur l&apos;écran d&apos;accueil</strong>, puis <strong>Ajouter</strong>.
            </li>
            <li>Ouvrez « Jury DIWAA » depuis l&apos;écran d&apos;accueil et connectez-vous une dernière fois.</li>
          </ol>
          <div className="mt-3">
            <Later onClick={later} />
          </div>
        </>
      )}

      {kind === "ios-other" && (
        <>
          <p className="mt-2 text-sm text-white/90">
            Sur iPhone, l&apos;installation se fait depuis <strong>Safari</strong>. Copiez le lien, ouvrez Safari et collez-le dans la barre
            d&apos;adresse.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn btn-gold" onClick={copy}>
              {copied ? "Lien copié" : "Copier le lien"}
            </button>
            <Later onClick={later} />
          </div>
        </>
      )}

      {kind === "unsupported" && (
        <>
          <p className="mt-2 text-sm text-white/90">
            Ce navigateur ne permet pas d&apos;installer l&apos;application et peut vous déconnecter. Ouvrez l&apos;espace jury dans{" "}
            <strong>Google Chrome</strong>, puis installez-le.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              className="btn btn-gold"
              href={`intent://${location.host}/tableau-de-bord#Intent;scheme=https;package=com.android.chrome;end`}
            >
              Ouvrir dans Chrome
            </a>
            <button type="button" className="btn bg-white/10 text-white hover:bg-white/20" onClick={copy}>
              {copied ? "Lien copié" : "Copier le lien"}
            </button>
            <Later onClick={later} />
          </div>
        </>
      )}
    </Shell>
  );
}

function Shell({ compact, children }: { compact: boolean; children: React.ReactNode }) {
  return (
    <aside
      aria-label="Installer l'application"
      className={`rounded-[1.5rem] bg-night px-5 py-4 text-white ${compact ? "mt-6" : "mb-6"}`}
    >
      {children}
    </aside>
  );
}

function Later({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn bg-white/10 text-white hover:bg-white/20" onClick={onClick}>
      Plus tard
    </button>
  );
}

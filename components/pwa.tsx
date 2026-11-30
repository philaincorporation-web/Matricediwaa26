"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { subscribePushAction, testPushAction, unsubscribePushAction } from "@/app/(espace)/profil/push-actions";

/* ───────────── Détection (côté navigateur uniquement, sans décalage d'hydratation) ───────────── */

const noop = () => () => {};
function useBrowserValue<T>(read: () => T, serverValue: T) {
  return useSyncExternalStore(noop, read, () => serverValue);
}

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/* ───────────── Service worker ───────────── */

/** Enregistre le service worker (page hors connexion, notifications push). */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((error) => {
      console.warn("[pwa] service worker non enregistré", error);
    });
  }, []);
  return null;
}

/**
 * Garde l'abonnement push de cet appareil rattaché au membre connecté (changement de compte,
 * abonnement renouvelé par le navigateur…). Silencieux : ne demande jamais d'autorisation.
 */
export function PushSync() {
  useEffect(() => {
    if (!pushSupported() || Notification.permission !== "granted") return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => (sub ? subscribePushAction(sub.toJSON()) : null))
      .catch(() => {});
  }, []);
  return null;
}

function urlBase64ToUint8Array(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/* ───────────── Profil : installation ───────────── */

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

export function InstallApp() {
  const standalone = useBrowserValue(isStandalone, false);
  const ios = useBrowserValue(isIos, false);
  const [prompt, setPrompt] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);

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

  if (standalone || installed) {
    return <Status tone="success">L&apos;application est installée sur cet appareil.</Status>;
  }
  if (prompt) {
    return (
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
    );
  }
  if (ios) {
    return (
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        <li>
          Ouvrez ce site dans <strong>Safari</strong>.
        </li>
        <li>
          Touchez le bouton <strong>Partager</strong>{" "}
          <svg aria-hidden viewBox="0 0 24 24" className="inline size-4 align-[-2px]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 15V3M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
          </svg>
          , puis <strong>Sur l&apos;écran d&apos;accueil</strong>.
        </li>
        <li>Ouvrez ensuite « Jury DIWAA » depuis l&apos;écran d&apos;accueil.</li>
      </ol>
    );
  }
  return (
    <p className="text-sm text-muted">
      Dans le menu du navigateur (⋮ ou ⋯), choisissez <strong>Installer l&apos;application</strong> ou{" "}
      <strong>Ajouter à l&apos;écran d&apos;accueil</strong>.
    </p>
  );
}

/* ───────────── Profil : notifications push ───────────── */

type PushState = "loading" | "unsupported" | "needs-install" | "denied" | "off" | "on";

export function PushSettings({ vapidPublicKey }: { vapidPublicKey: string | null }) {
  const [state, setState] = useState<PushState>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const resolve = async (): Promise<PushState> => {
      if (!pushSupported()) return isIos() && !isStandalone() ? "needs-install" : "unsupported";
      if (Notification.permission === "denied") return "denied";
      const reg = await navigator.serviceWorker.ready;
      return (await reg.pushManager.getSubscription()) ? "on" : "off";
    };
    resolve()
      .then((s) => !cancelled && setState(s))
      .catch(() => !cancelled && setState("unsupported"));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!vapidPublicKey) return <Status tone="muted">Les notifications push ne sont pas encore configurées sur ce serveur.</Status>;

  const enable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) }));
      const r = await subscribePushAction(sub.toJSON());
      if (!r.ok) {
        await sub.unsubscribe();
        setMessage({ tone: "danger", text: r.error });
        return;
      }
      setState("on");
      await testPushAction();
      setMessage({ tone: "success", text: "C'est activé : une notification d'essai arrive sur cet appareil." });
    } catch {
      setMessage({ tone: "danger", text: "Activation impossible sur cet appareil. Réessayez, ou vérifiez les réglages de notifications." });
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await unsubscribePushAction(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
      setMessage({ tone: "success", text: "Notifications désactivées sur cet appareil." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {state === "loading" && <div aria-hidden className="h-10 w-64 animate-pulse rounded-full bg-sand" />}
      {state === "unsupported" && <Status tone="muted">Ce navigateur ne permet pas les notifications push.</Status>}
      {state === "needs-install" && (
        <Status tone="muted">Sur iPhone et iPad, installez d&apos;abord l&apos;application (ci-dessus), puis activez les notifications depuis l&apos;application installée.</Status>
      )}
      {state === "denied" && (
        <Status tone="danger">
          Les notifications sont bloquées pour ce site. Autorisez-les dans les réglages du navigateur ou du téléphone, puis rechargez la page.
        </Status>
      )}
      {state === "off" && (
        <button type="button" className="btn btn-primary" onClick={enable} disabled={busy}>
          {busy ? "Activation…" : "Activer les notifications sur cet appareil"}
        </button>
      )}
      {state === "on" && (
        <div className="flex flex-wrap items-center gap-3">
          <Status tone="success">Activées sur cet appareil.</Status>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await testPushAction();
              setMessage({ tone: "success", text: "Notification d'essai envoyée." });
              setBusy(false);
            }}
          >
            Envoyer un essai
          </button>
          <button type="button" className="btn btn-ghost" onClick={disable} disabled={busy}>
            Désactiver
          </button>
        </div>
      )}
      {message && (
        <p role="status" className={`text-sm ${message.tone === "success" ? "text-success" : "text-danger"}`}>
          {message.text}
        </p>
      )}
    </div>
  );
}

function Status({ tone, children }: { tone: "success" | "danger" | "muted"; children: React.ReactNode }) {
  const styles = { success: "bg-success/10 text-success", danger: "bg-danger/10 text-danger", muted: "bg-ground text-muted" }[tone];
  const dot = { success: "bg-success", danger: "bg-danger", muted: "bg-faint" }[tone];
  return (
    <p className={`flex items-start gap-2 rounded-2xl px-4 py-2.5 text-sm font-medium ${styles}`}>
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${dot}`} />
      <span>{children}</span>
    </p>
  );
}

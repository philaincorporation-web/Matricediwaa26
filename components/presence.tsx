"use client";

import { createContext, use, useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";

export type OnlineMember = { id: string; name: string; avatarUrl: string | null; isSelf: boolean };
type Connection = "connecting" | "online" | "offline" | "expired";
/** Compteurs de non-lus rafraîchis avec le signal de présence (null tant qu'aucun signal n'a abouti). */
type Unread = { notifications: number; chat: number; at: number } | null;
type PresenceState = { members: OnlineMember[]; connection: Connection; unread: Unread };

const PresenceContext = createContext<PresenceState>({ members: [], connection: "connecting", unread: null });

const HEARTBEAT_MS = 30_000;

/**
 * Un seul signal de présence pour toute l'application, tant que l'onglet est visible.
 * Onglet masqué : plus de signal, la présence expire d'elle-même côté serveur.
 */
export function PresenceProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PresenceState>({ members: [], connection: "connecting", unread: null });
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const beat = useCallback(async () => {
    try {
      const res = await fetch("/api/presence", { method: "POST", cache: "no-store" });
      if (res.status === 401) {
        setState((s) => ({ ...s, connection: "expired" }));
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { online: OnlineMember[]; unread?: Unread };
      setState({ members: data.online, connection: "online", unread: data.unread ? { ...data.unread, at: Date.now() } : null });
    } catch {
      setState((s) => ({ ...s, connection: "offline" }));
    }
  }, []);

  useEffect(() => {
    const start = () => {
      void beat();
      timer.current ??= setInterval(() => void beat(), HEARTBEAT_MS);
    };
    const stop = () => {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
    };
    const onVisibility = () => (document.visibilityState === "visible" ? start() : stop());

    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", start);
    const onOffline = () => setState((s) => ({ ...s, connection: "offline" }));
    window.addEventListener("offline", onOffline);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", start);
      window.removeEventListener("offline", onOffline);
    };
  }, [beat]);

  return <PresenceContext value={state}>{children}</PresenceContext>;
}

export function usePresence() {
  return use(PresenceContext);
}

/** Pastilles des membres connectés, à la manière des outils collaboratifs. Aucune activité n'est révélée. */
export function PresenceBar() {
  const { members, connection } = usePresence();
  const [open, setOpen] = useState(false);
  const shown = members.slice(0, 5);
  const others = members.length - shown.length;

  if (connection === "expired") {
    return (
      <a href="/connexion" className="pill bg-danger/10 text-danger">
        Session expirée — se reconnecter
      </a>
    );
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="presence-list"
        className="flex items-center gap-3 rounded-full bg-card py-1.5 pl-1.5 pr-4 shadow-[var(--shadow-card)] hover:bg-ground"
      >
        <span className="flex -space-x-2">
          {shown.map((m) => (
            <span key={m.id} className="relative">
              <Avatar name={m.name} src={m.avatarUrl} size={30} ring />
            </span>
          ))}
          {shown.length === 0 && <span className="size-[30px] rounded-full bg-sand" aria-hidden />}
        </span>
        <span className="flex items-center gap-1.5 text-xs font-semibold">
          <span
            aria-hidden
            className={`size-2 rounded-full ${connection === "online" ? "bg-success" : connection === "offline" ? "bg-danger" : "bg-faint"}`}
          />
          {connection === "offline"
            ? "Connexion perdue"
            : connection === "connecting"
              ? "Connexion…"
              : `${members.length} en ligne${others > 0 ? ` (+${others})` : ""}`}
        </span>
      </button>

      {open && (
        <div
          id="presence-list"
          className="card absolute right-0 z-30 mt-2 w-72 p-3"
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        >
          <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-muted">En ligne maintenant</p>
          <OnlineList members={members} />
          {connection === "offline" && (
            <p className="mt-2 rounded-xl bg-danger/10 px-3 py-2 text-xs text-danger">
              Connexion au serveur perdue. La liste sera actualisée au retour du réseau.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function OnlineList({ members }: { members: OnlineMember[] }) {
  if (members.length === 0) return <p className="px-2 py-1 text-sm text-muted">Personne pour le moment.</p>;
  return (
    <ul className="max-h-72 space-y-1 overflow-y-auto">
      {members.map((m) => (
        <li key={m.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
          <span className="relative">
            <Avatar name={m.name} src={m.avatarUrl} size={32} />
            <span aria-hidden className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full bg-success ring-2 ring-card" />
          </span>
          <span className="min-w-0 truncate text-sm font-medium">
            {m.name}
            {m.isSelf && <span className="ml-1 text-xs text-muted">(vous)</span>}
          </span>
          <span className="sr-only">en ligne</span>
        </li>
      ))}
    </ul>
  );
}

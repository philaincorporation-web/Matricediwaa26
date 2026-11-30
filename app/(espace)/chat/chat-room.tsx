"use client";

import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { OnlineList, usePresence } from "@/components/presence";
import { looksLikeScore } from "@/lib/chat-guard";
import { CHAT_CLEARED_EVENT } from "./clear-chat";

type Message = {
  id: string;
  seq: number;
  body: string;
  createdAt: string;
  author: { id: string; name: string; avatarUrl: string | null };
  isSelf: boolean;
};

const POLL_MS = 4_000;
const TZ = "Africa/Libreville";
const timeFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: TZ });
const dayKey = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: TZ }).format(new Date(iso));

export function ChatRoom({ messageMax }: { messageMax: number }) {
  const router = useRouter();
  const { members } = usePresence();
  const [messages, setMessages] = useState<Message[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "offline" | "expired">("loading");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newBelow, setNewBelow] = useState(0);
  const [cleared, setCleared] = useState(false);
  // Messages affichés, lus par la récupération périodique sans dépendre du rendu.
  const messagesRef = useRef<Message[]>([]);
  const lastSeq = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const readSomething = useRef(false);

  const fetchMessages = useCallback(async () => {
    try {
      const res = await fetch(`/api/chat?read=1${lastSeq.current ? `&after=${lastSeq.current}` : ""}`, { cache: "no-store" });
      if (res.status === 401) return setStatus("expired");
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { messages: Message[]; oldestSeq: number | null };
      setStatus("ready");
      // Messages supprimés entre-temps (chat vidé par un Super Admin) : on les retire de l'écran.
      const oldest = data.oldestSeq;
      const shown = messagesRef.current;
      const kept = oldest === null ? [] : shown.filter((m) => m.seq >= oldest);
      if (kept.length !== shown.length) {
        messagesRef.current = kept;
        setMessages(kept);
        setCleared(true);
        setNewBelow(0);
      }
      if (data.messages.length === 0) return;
      setCleared(false);
      lastSeq.current = data.messages[data.messages.length - 1].seq;
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        return [...prev, ...data.messages.filter((m) => !known.has(m.id))];
      });
      if (!stickToBottom.current) setNewBelow((n) => n + data.messages.filter((m) => !m.isSelf).length);
      readSomething.current = true;
    } catch {
      setStatus("offline");
    }
  }, []);

  // Récupération périodique, uniquement quand l'onglet est visible.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      void fetchMessages();
      timer ??= setInterval(() => void fetchMessages(), POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => (document.visibilityState === "visible" ? start() : stop());
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    const onCleared = () => void fetchMessages();
    window.addEventListener(CHAT_CLEARED_EVENT, onCleared);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(CHAT_CLEARED_EVENT, onCleared);
    };
  }, [fetchMessages]);

  // En quittant le salon, le badge « non lus » de la barre latérale est recalculé.
  useEffect(() => () => {
    if (readSomething.current) router.refresh();
  }, [router]);

  useLayoutEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (stickToBottom.current) setNewBelow(0);
  };

  const scrollToBottom = () => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    stickToBottom.current = true;
    setNewBelow(0);
  };

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    if (
      looksLikeScore(body) &&
      !window.confirm(
        "On dirait que ce message contient une note. Les notes restent confidentielles, même entre membres du jury.\n\nL'envoyer quand même ?",
      )
    ) {
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      if (res.status === 401) return setStatus("expired");
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "Le message n'a pas pu être envoyé.");
        return;
      }
      setDraft("");
      stickToBottom.current = true;
      await fetchMessages();
    } catch {
      setError("Connexion perdue : le message n'a pas été envoyé.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_17rem]">
      <section className="card flex h-[calc(100dvh-16rem)] min-h-[28rem] flex-col overflow-hidden">
        {status === "offline" && (
          <p role="status" className="bg-danger/10 px-5 py-2 text-xs font-medium text-danger">
            Connexion perdue. Les messages reviendront dès que le réseau sera rétabli.
          </p>
        )}
        {status === "expired" && (
          <p role="alert" className="bg-danger/10 px-5 py-2 text-xs font-medium text-danger">
            Votre session a expiré. <a href="/connexion" className="underline">Reconnectez-vous</a>.
          </p>
        )}

        <div ref={listRef} onScroll={onScroll} className="relative flex-1 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite">
          {status === "loading" && <p className="text-center text-sm text-muted">Chargement des messages…</p>}
          {status !== "loading" && messages.length === 0 && (
            <div className="grid h-full place-items-center text-center">
              <div>
                <div aria-hidden className="mx-auto mb-3 flex w-fit gap-1.5">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="size-2.5 rounded-full bg-gold-soft" />
                  ))}
                </div>
                <p className="font-semibold">{cleared ? "Le chat a été vidé" : "Aucun message pour l’instant"}</p>
                <p className="mt-1 text-sm text-muted">
                  {cleared ? "Les anciens messages ont été supprimés par l’organisation." : "Lancez la conversation avec le jury."}
                </p>
              </div>
            </div>
          )}
          <ol className="space-y-1">
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = !prev || dayKey(prev.createdAt) !== dayKey(m.createdAt);
              const grouped =
                !newDay && prev?.author.id === m.author.id && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
              return (
                <Fragment key={m.id}>
                  {newDay && (
                    <li className="flex items-center gap-3 py-3 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted">
                      <span className="h-px flex-1 bg-line" />
                      {dayFormat.format(new Date(m.createdAt))}
                      <span className="h-px flex-1 bg-line" />
                    </li>
                  )}
                  <li className={`flex items-end gap-2 ${m.isSelf ? "flex-row-reverse" : ""} ${grouped ? "" : "pt-2"}`}>
                    <span className="w-8 shrink-0">{!m.isSelf && !grouped && <Avatar name={m.author.name} src={m.author.avatarUrl} size={32} />}</span>
                    <div className={`max-w-[min(36rem,80%)] ${m.isSelf ? "items-end text-right" : ""} flex flex-col`}>
                      {!grouped && (
                        <p className="mb-1 px-1 text-xs text-muted">
                          {!m.isSelf && <span className="mr-2 font-semibold text-ink">{m.author.name}</span>}
                          <time dateTime={m.createdAt}>{timeFormat.format(new Date(m.createdAt))}</time>
                        </p>
                      )}
                      <p
                        className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-left text-sm ${
                          m.isSelf ? "rounded-br-md bg-ink text-white" : "rounded-bl-md bg-ground text-ink"
                        }`}
                      >
                        {m.body}
                      </p>
                    </div>
                  </li>
                </Fragment>
              );
            })}
          </ol>
        </div>

        {newBelow > 0 && (
          <button type="button" onClick={scrollToBottom} className="pill mx-auto -mt-12 mb-3 bg-gold text-ink shadow-[var(--shadow-card)]">
            {newBelow} nouveau{newBelow > 1 ? "x" : ""} message{newBelow > 1 ? "s" : ""} ↓
          </button>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="border-t border-line p-3 sm:p-4"
        >
          {error && <p className="mb-2 text-xs font-medium text-danger">{error}</p>}
          <div className="flex items-end gap-2">
            <label htmlFor="chat-input" className="sr-only">
              Votre message
            </label>
            <textarea
              id="chat-input"
              rows={1}
              maxLength={messageMax}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder="Écrire un message… (Entrée pour envoyer)"
              disabled={status === "expired"}
              className="field max-h-40 min-h-12 flex-1 resize-none"
            />
            <button type="submit" disabled={sending || !draft.trim() || status === "expired"} className="btn btn-primary h-12">
              {sending ? "Envoi…" : "Envoyer"}
            </button>
          </div>
          <p className="mt-2 text-[0.6875rem] text-muted">
            Les notes ne se partagent pas ici.
          </p>
        </form>
      </section>

      <aside className="card hidden h-fit p-4 xl:block">
        <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-muted">En ligne · {members.length}</p>
        <OnlineList members={members} />
      </aside>
    </div>
  );
}

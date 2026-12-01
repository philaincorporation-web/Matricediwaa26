/**
 * Notifications push : abonnements des appareils et envoi des notifications de l'application.
 *
 * Chaque notification créée dans l'application (table notifications) est aussi envoyée en push aux appareils
 * abonnés de son destinataire. L'envoi est découplé des actions : une notification est « réclamée » de façon
 * atomique (pushed_at), donc jamais envoyée deux fois, même si plusieurs envois tournent en parallèle.
 * Sans dépendance à Next.js : l'expéditeur réel (web-push) est injecté.
 */
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { notifications, pushSubscriptions } from "./db/schema";
import type { AnyDb } from "./db/types";

export type PushActor = { id: string };

export type PushSubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

export class PushError extends Error {}

/** Services push des navigateurs (Chrome/Android, Firefox, Safari/iOS, Edge/Windows). */
const PUSH_HOSTS = [
  /^(fcm|android)\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /\.notify\.windows\.com$/,
];
const KEY = /^[A-Za-z0-9_-]+={0,2}$/;

/** Au-delà, une notification n'est plus envoyée en push (elle reste visible dans l'application). */
export const PUSH_MAX_AGE_MS = 15 * 60 * 1000;

export function validateSubscription(input: unknown): PushSubscriptionInput {
  const s = input as Partial<PushSubscriptionInput> | null;
  const endpoint = typeof s?.endpoint === "string" ? s.endpoint : "";
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new PushError("Abonnement invalide.");
  }
  if (url.protocol !== "https:" || endpoint.length > 1000 || !PUSH_HOSTS.some((h) => h.test(url.hostname))) {
    throw new PushError("Service de notification non reconnu.");
  }
  const p256dh = s?.keys?.p256dh;
  const auth = s?.keys?.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string" || !KEY.test(p256dh) || !KEY.test(auth) || p256dh.length > 200 || auth.length > 100) {
    throw new PushError("Abonnement invalide.");
  }
  return { endpoint, keys: { p256dh, auth } };
}

/** Libellé court de l'appareil, déduit du navigateur (aucune autre donnée n'est conservée). */
export function deviceLabel(userAgent: string | null) {
  const ua = userAgent ?? "";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Appareil";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  return browser ? `${os} · ${browser}` : os;
}

/** Enregistre (ou rattache au membre connecté) l'abonnement de cet appareil. */
export async function savePushSubscription(db: AnyDb, actor: PushActor, input: unknown, userAgent: string | null) {
  const sub = validateSubscription(input);
  const values = { userId: actor.id, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, device: deviceLabel(userAgent) };
  // Un même appareil peut changer de compte : l'abonnement suit la personne connectée.
  await db
    .insert(pushSubscriptions)
    .values(values)
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId: values.userId, p256dh: values.p256dh, auth: values.auth, device: values.device } });
}

export async function removePushSubscription(db: AnyDb, actor: PushActor, endpoint: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, actor.id), eq(pushSubscriptions.endpoint, endpoint)));
}

export async function listPushDevices(db: AnyDb, actor: PushActor) {
  return db
    .select({ endpoint: pushSubscriptions.endpoint, device: pushSubscriptions.device, createdAt: pushSubscriptions.createdAt })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, actor.id))
    .orderBy(desc(pushSubscriptions.createdAt));
}

export type PushPayload = { title: string; body: string | null; href: string; tag: string };
export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } };
/** Renvoie le code HTTP du service push (201 = remis ; 404/410 = abonnement expiré). */
export type PushSender = (target: PushTarget, payload: PushPayload) => Promise<{ statusCode: number }>;

/** Lien interne uniquement : une notification ne renvoie jamais vers un autre site. */
const safeHref = (href: string | null) => (href && href.startsWith("/") && !href.startsWith("//") && !href.includes("\\") ? href : "/notifications");

/** Les annonces de vote se remplacent sur l'écran de verrouillage au lieu de s'empiler. */
const tagFor = (n: { id: string; type: string }) => (n.type === "evaluation.cast" ? "diwaa-votes" : `diwaa-${n.id}`);

export type DispatchReport = { claimed: number; sent: number; expired: number; failed: number; skippedStale: number };

/**
 * Envoie en push les notifications en attente. Sans expéditeur (clés VAPID absentes), les notifications
 * sont seulement marquées comme traitées : elles restent visibles dans l'application.
 */
export async function dispatchPendingPush(db: AnyDb, send: PushSender | null, now = new Date()): Promise<DispatchReport> {
  const report: DispatchReport = { claimed: 0, sent: 0, expired: 0, failed: 0, skippedStale: 0 };
  const cutoff = new Date(now.getTime() - PUSH_MAX_AGE_MS);

  // Trop anciennes (appareil hors ligne, envoi en panne…) : on ne réveille personne pour une information périmée.
  const stale = await db
    .update(notifications)
    .set({ pushedAt: now })
    .where(and(sql`${notifications.pushedAt} is null`, lt(notifications.createdAt, cutoff)))
    .returning({ id: notifications.id });
  report.skippedStale = stale.length;

  // Réclamation atomique : deux envois simultanés ne prennent jamais la même notification.
  const claimed = await db
    .update(notifications)
    .set({ pushedAt: now })
    .where(
      inArray(
        notifications.id,
        sql`(select ${notifications.id} from ${notifications} where ${notifications.pushedAt} is null order by ${notifications.createdAt} limit 200 for update skip locked)`,
      ),
    )
    .returning({
      id: notifications.id,
      userId: notifications.userId,
      type: notifications.type,
      title: notifications.title,
      body: notifications.body,
      href: notifications.href,
    });
  report.claimed = claimed.length;
  if (claimed.length === 0 || !send) return report;

  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(inArray(pushSubscriptions.userId, [...new Set(claimed.map((n) => n.userId))]));
  if (subs.length === 0) return report;

  const jobs = claimed.flatMap((n) =>
    subs
      .filter((s) => s.userId === n.userId)
      .map((s) => ({ s, payload: { title: n.title, body: n.body, href: safeHref(n.href), tag: tagFor(n) } })),
  );
  const expired = new Set<string>();
  const delivered = new Set<string>();
  for (let i = 0; i < jobs.length; i += 10) {
    await Promise.all(
      jobs.slice(i, i + 10).map(async ({ s, payload }) => {
        if (expired.has(s.id)) return;
        try {
          const { statusCode } = await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
          if (statusCode >= 200 && statusCode < 300) {
            report.sent++;
            delivered.add(s.id);
          } else report.failed++;
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) expired.add(s.id);
          else report.failed++;
        }
      }),
    );
  }
  report.expired = expired.size;
  if (expired.size > 0) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, [...expired]));
  if (delivered.size > 0) await db.update(pushSubscriptions).set({ lastSuccessAt: now }).where(inArray(pushSubscriptions.id, [...delivered]));
  return report;
}

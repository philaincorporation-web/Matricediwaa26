/**
 * Notifications in-app — sans dépendance à Next.js (testé sur PGlite).
 * Chaque fonction ne lit ou ne modifie que les notifications de l'utilisateur courant.
 */
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { notifications } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor } from "./evaluation-service";

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  read: boolean;
  createdAt: Date;
};

export async function listNotifications(db: AnyDb, actor: Actor, limit = 50): Promise<NotificationItem[]> {
  const rows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, actor.id))
    .orderBy(desc(notifications.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200));
  return rows.map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    href: safeHref(n.href),
    read: n.readAt !== null,
    createdAt: n.createdAt,
  }));
}

export async function unreadCount(db: AnyDb, actor: Actor): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, actor.id), isNull(notifications.readAt)));
  return row.n;
}

/** Marque comme lues les notifications indiquées (ou toutes) ; celles d'autrui sont ignorées. */
export async function markRead(db: AnyDb, actor: Actor, ids: string[] | "all"): Promise<number> {
  if (ids !== "all" && ids.length === 0) return 0;
  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, actor.id),
        isNull(notifications.readAt),
        ids === "all" ? undefined : inArray(notifications.id, ids),
      ),
    )
    .returning({ id: notifications.id });
  return updated.length;
}

/** Lien interne uniquement : évite toute redirection vers un site externe. */
export function safeHref(href: string | null): string | null {
  if (!href) return null;
  return href.startsWith("/") && !href.startsWith("//") && !href.includes("\\") ? href : null;
}

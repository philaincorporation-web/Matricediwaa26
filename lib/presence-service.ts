/**
 * Présence en ligne par signal périodique — sans dépendance à Next.js (testé sur PGlite).
 * Une session ouverte ne suffit pas : seul un signal récent (onglet visible) compte.
 * N'expose ni la page consultée ni l'activité de notation.
 */
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { can } from "./auth/permissions";
import { presence, users } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor } from "./evaluation-service";

/** Intervalle du signal côté navigateur. */
export const HEARTBEAT_INTERVAL_MS = 30_000;
/** Au-delà, la présence expire : onglet fermé, réseau perdu, mise en veille. */
export const PRESENCE_TTL_MS = 75_000;

export type OnlineMember = { id: string; name: string; avatarUrl: string | null; isSelf: boolean };

export async function heartbeat(db: AnyDb, actor: Actor, now = new Date()) {
  await db
    .insert(presence)
    .values({ userId: actor.id, lastSeenAt: now })
    .onConflictDoUpdate({ target: presence.userId, set: { lastSeenAt: now } });
}

export async function clearPresence(db: AnyDb, actor: Actor) {
  await db.delete(presence).where(eq(presence.userId, actor.id));
}

export async function listOnline(db: AnyDb, actor: Actor, now = new Date()): Promise<OnlineMember[]> {
  if (!can(actor.role, "presence.view")) return [];
  const since = new Date(now.getTime() - PRESENCE_TTL_MS);
  const rows = await db
    .select({ id: users.id, name: users.name, avatarUrl: users.avatarUrl })
    .from(presence)
    .innerJoin(users, eq(users.id, presence.userId))
    .where(and(gt(presence.lastSeenAt, since), eq(users.status, "active")))
    .orderBy(sql`${users.id} = ${actor.id} desc`, asc(users.name));
  return rows.map((r) => ({ ...r, isSelf: r.id === actor.id }));
}

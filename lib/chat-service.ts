/**
 * Chat du jury — salon commun — sans dépendance à Next.js (testé sur PGlite).
 * Mêmes règles d'accès que le reste de l'application : session active et permission chat.use.
 */
import { and, asc, count, desc, eq, gt, min, ne, sql } from "drizzle-orm";
import { can } from "./auth/permissions";
import { auditLogs, chatMessages, chatReads, chatRooms, users } from "./db/schema";
import type { AnyDb } from "./db/types";
import { MESSAGE_MAX } from "./chat-guard";
import type { Actor, RequestMeta } from "./evaluation-service";

export { looksLikeScore, MESSAGE_MAX } from "./chat-guard";

export class ChatError extends Error {}

export const GENERAL_ROOM_NAME = "Jury DIWAA 2026";
const RATE_WINDOW_MS = 30_000;
const RATE_MAX = 10;

export type ChatMessage = {
  id: string;
  seq: number;
  body: string;
  createdAt: Date;
  author: { id: string; name: string; avatarUrl: string | null };
  isSelf: boolean;
};

function assertCanChat(actor: Actor) {
  if (!can(actor.role, "chat.use")) throw new ChatError("Accès refusé.");
}

/** Salon commun, créé à la première utilisation. */
export async function getGeneralRoom(db: AnyDb) {
  const [existing] = await db.select().from(chatRooms).where(sql`${chatRooms.categoryId} is null`).orderBy(asc(chatRooms.createdAt)).limit(1);
  if (existing) return existing;
  await db.insert(chatRooms).values({ name: GENERAL_ROOM_NAME }).onConflictDoNothing();
  const [room] = await db.select().from(chatRooms).where(sql`${chatRooms.categoryId} is null`).limit(1);
  return room;
}

/** Messages après le curseur `afterSeq` (ou les `limit` derniers), du plus ancien au plus récent. */
export async function listMessages(db: AnyDb, actor: Actor, opts: { afterSeq?: number; limit?: number } = {}): Promise<ChatMessage[]> {
  assertCanChat(actor);
  const room = await getGeneralRoom(db);
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const rows = await db
    .select({
      id: chatMessages.id,
      seq: chatMessages.seq,
      body: chatMessages.body,
      createdAt: chatMessages.createdAt,
      authorId: users.id,
      authorName: users.name,
      authorAvatar: users.avatarUrl,
    })
    .from(chatMessages)
    .innerJoin(users, eq(users.id, chatMessages.authorId))
    .where(and(eq(chatMessages.roomId, room.id), opts.afterSeq ? gt(chatMessages.seq, opts.afterSeq) : undefined))
    // Nouveaux messages : ordre croissant ; chargement initial : les plus récents, puis remis dans l'ordre.
    .orderBy(opts.afterSeq ? asc(chatMessages.seq) : desc(chatMessages.seq))
    .limit(limit);
  const ordered = opts.afterSeq ? rows : rows.reverse();
  return ordered.map((r) => ({
    id: r.id,
    seq: r.seq,
    body: r.body,
    createdAt: r.createdAt,
    author: { id: r.authorId, name: r.authorName, avatarUrl: r.authorAvatar },
    isSelf: r.authorId === actor.id,
  }));
}

export async function postMessage(db: AnyDb, actor: Actor, rawBody: string, now = new Date()) {
  assertCanChat(actor);
  // Normalise les retours à la ligne et limite les lignes vides consécutives.
  const body = rawBody.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (body.length === 0) throw new ChatError("Le message est vide.");
  if (body.length > MESSAGE_MAX) throw new ChatError(`Le message dépasse ${MESSAGE_MAX} caractères.`);

  const room = await getGeneralRoom(db);
  // Comptage et envoi sous verrou par auteur : des envois simultanés ne dépassent pas la limite.
  const message = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"chat:" + actor.id}))`);
    const [recent] = await tx
      .select({ n: count() })
      .from(chatMessages)
      .where(and(eq(chatMessages.authorId, actor.id), gt(chatMessages.createdAt, new Date(now.getTime() - RATE_WINDOW_MS))));
    if (recent.n >= RATE_MAX) throw new ChatError("Trop de messages en peu de temps. Patientez quelques secondes.");
    const [row] = await tx.insert(chatMessages).values({ roomId: room.id, authorId: actor.id, body }).returning();
    return row;
  });
  await markChatRead(db, actor, message.seq);
  return message;
}

export async function markChatRead(db: AnyDb, actor: Actor, seq: number) {
  assertCanChat(actor);
  const room = await getGeneralRoom(db);
  // Le curseur de lecture ne recule jamais.
  await db
    .insert(chatReads)
    .values({ userId: actor.id, roomId: room.id, lastSeq: seq })
    .onConflictDoUpdate({
      target: [chatReads.userId, chatReads.roomId],
      set: { lastSeq: sql`greatest(${chatReads.lastSeq}, excluded.last_seq)` },
    });
}

/** Messages des autres arrivés depuis la dernière lecture. */
export async function unreadChatCount(db: AnyDb, actor: Actor): Promise<number> {
  if (!can(actor.role, "chat.use")) return 0;
  const room = await getGeneralRoom(db);
  const [read] = await db
    .select({ lastSeq: chatReads.lastSeq })
    .from(chatReads)
    .where(and(eq(chatReads.userId, actor.id), eq(chatReads.roomId, room.id)));
  const [row] = await db
    .select({ n: count() })
    .from(chatMessages)
    .where(
      and(
        eq(chatMessages.roomId, room.id),
        ne(chatMessages.authorId, actor.id),
        gt(chatMessages.seq, read?.lastSeq ?? 0),
      ),
    );
  return row.n;
}

/**
 * Plus petit numéro de message encore présent (null si le salon est vide). Les écrans ouverts retirent
 * les messages plus anciens : c'est ainsi qu'un chat vidé se vide aussi chez tout le monde.
 */
export async function oldestMessageSeq(db: AnyDb): Promise<number | null> {
  const room = await getGeneralRoom(db);
  const [row] = await db.select({ seq: min(chatMessages.seq) }).from(chatMessages).where(eq(chatMessages.roomId, room.id));
  return row?.seq ?? null;
}

/** Vide le chat (tous les messages). Réservé aux Super Admins ; l'opération est inscrite au journal. */
export async function clearChat(db: AnyDb, actor: Actor, meta: RequestMeta) {
  if (!can(actor.role, "chat.clear")) throw new ChatError("Seul un Super Admin peut vider le chat.");
  const room = await getGeneralRoom(db);
  return db.transaction(async (tx) => {
    const deleted = await tx.delete(chatMessages).where(eq(chatMessages.roomId, room.id)).returning({ id: chatMessages.id });
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "chat.cleared",
      entityType: "chat_room",
      entityId: room.id,
      metadata: { deleted: deleted.length },
      ip: meta.ip,
    });
    return { deleted: deleted.length };
  });
}

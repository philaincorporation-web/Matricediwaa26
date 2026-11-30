import { PGlite } from "@electric-sql/pglite";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { deleteAvatar, getAvatar, saveAvatar, sniffImage } from "@/lib/avatar-service";
import { ChatError, clearChat, listMessages, looksLikeScore, markChatRead, oldestMessageSeq, postMessage, unreadChatCount } from "@/lib/chat-service";
import * as schema from "@/lib/db/schema";
import type { Actor } from "@/lib/evaluation-service";
import { clearPresence, heartbeat, listOnline, PRESENCE_TTL_MS } from "@/lib/presence-service";

const db = drizzle(new PGlite(), { schema });
const { chatRooms, users } = schema;
const meta = { ip: null };

let a: Actor;
let b: Actor;
let suspended: Actor;

async function makeUser(role: schema.UserRole, email: string, status: schema.AccountStatus = "active"): Promise<Actor> {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status }).returning();
  return { id: u.id, role };
}

// Signatures minimales de fichiers image (suffisent pour la détection du type réel).
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const WEBP = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ");
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  a = await makeUser("juror", "awa@example.org");
  b = await makeUser("admin", "binta@example.org");
  suspended = await makeUser("juror", "zoe@example.org", "suspended");
}, 60_000);

describe("présence en ligne", () => {
  it("un signal récent rend le membre visible, sans autre information", async () => {
    await heartbeat(db, a);
    const online = await listOnline(db, b);
    expect(online).toEqual([{ id: a.id, name: "awa", avatarUrl: null, isSelf: false }]);
  });

  it("le membre courant apparaît en premier", async () => {
    await heartbeat(db, b);
    const online = await listOnline(db, b);
    expect(online[0]).toMatchObject({ id: b.id, isSelf: true });
  });

  it("la présence expire sans signal (onglet fermé, réseau perdu)", async () => {
    const later = new Date(Date.now() + PRESENCE_TTL_MS + 1_000);
    expect(await listOnline(db, b, later)).toEqual([]);
  });

  it("un compte suspendu n'apparaît pas, même avec un signal", async () => {
    await heartbeat(db, suspended);
    expect((await listOnline(db, a)).some((m) => m.id === suspended.id)).toBe(false);
  });

  it("la déconnexion retire immédiatement la présence", async () => {
    await clearPresence(db, a);
    expect((await listOnline(db, b)).some((m) => m.id === a.id)).toBe(false);
  });
});

describe("chat", () => {
  it("crée un seul salon commun, même sous appels simultanés", async () => {
    await Promise.all([postMessage(db, a, "Bonjour à tous"), listMessages(db, b)]);
    const [rooms] = await db.select({ n: count() }).from(chatRooms);
    expect(rooms.n).toBe(1);
  });

  it("publie, normalise et ordonne les messages", async () => {
    await postMessage(db, b, "  Question sur la catégorie 05 \r\n\r\n\r\n\r\nMerci  ");
    const msgs = await listMessages(db, a);
    expect(msgs.map((m) => m.body)).toEqual(["Bonjour à tous", "Question sur la catégorie 05 \n\nMerci"]);
    expect(msgs[0]).toMatchObject({ isSelf: true, author: { name: "awa" } });
    expect(msgs[1].isSelf).toBe(false);
  });

  it("ne renvoie que les nouveaux messages après le curseur", async () => {
    const [first] = await listMessages(db, a);
    const after = await listMessages(db, a, { afterSeq: first.seq });
    expect(after).toHaveLength(1);
  });

  it("refuse les messages vides ou trop longs", async () => {
    await expect(postMessage(db, a, "   \n  ")).rejects.toBeInstanceOf(ChatError);
    await expect(postMessage(db, a, "x".repeat(2001))).rejects.toThrow(/2000/);
  });

  it("compte les messages non lus des autres et suit le curseur de lecture", async () => {
    expect(await unreadChatCount(db, a)).toBe(1); // le message de binta
    expect(await unreadChatCount(db, b)).toBe(0); // répondre vaut lecture de ce qui précède
    const msgs = await listMessages(db, a);
    await markChatRead(db, a, msgs[msgs.length - 1].seq);
    expect(await unreadChatCount(db, a)).toBe(0);
    await markChatRead(db, a, 1); // le curseur ne recule pas
    expect(await unreadChatCount(db, a)).toBe(0);
  });

  it("limite le débit d'envoi", async () => {
    const spam = await makeUser("juror", "spam@example.org");
    for (let i = 0; i < 10; i++) await postMessage(db, spam, `message ${i}`);
    await expect(postMessage(db, spam, "un de trop")).rejects.toThrow(/Trop de messages/);
  });

  it("repère les messages qui ressemblent à des notes", () => {
    for (const s of ["Je lui ai mis 4/5", "total 78/100", "elle a 85 points", "72,5 pts"]) expect(looksLikeScore(s)).toBe(true);
    for (const s of ["Catégorie 05", "réunion à 15h", "3 nominées restantes"]) expect(looksLikeScore(s)).toBe(false);
  });
});

describe("photo de profil", () => {
  it("reconnaît le type réel d'après la signature, pas le nom", () => {
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(WEBP)).toBe("image/webp");
    expect(sniffImage(SVG)).toBeNull();
  });

  it("enregistre la photo et met à jour l'URL versionnée", async () => {
    const url = await saveAvatar(db, a, JPEG, meta);
    expect(url).toMatch(new RegExp(`^/api/avatars/${a.id}\\?v=\\d+$`));
    const [u] = await db.select().from(users).where(eq(users.id, a.id));
    expect(u.avatarUrl).toBe(url);
    const stored = await getAvatar(db, a.id);
    expect(stored?.mime).toBe("image/jpeg");
    expect(Array.from(stored!.data)).toEqual(Array.from(JPEG));
  });

  it("refuse un SVG, un fichier vide ou trop lourd", async () => {
    await expect(saveAvatar(db, a, SVG, meta)).rejects.toThrow(/Format non reconnu/);
    await expect(saveAvatar(db, a, new Uint8Array(), meta)).rejects.toThrow(/vide/);
    const big = new Uint8Array(300_001);
    big.set(JPEG);
    await expect(saveAvatar(db, a, big, meta)).rejects.toThrow(/trop lourde/);
  });

  it("la photo apparaît dans la présence puis disparaît à la suppression", async () => {
    await heartbeat(db, a);
    expect((await listOnline(db, b)).find((m) => m.id === a.id)?.avatarUrl).toMatch(/^\/api\/avatars\//);
    await deleteAvatar(db, a, meta);
    expect(await getAvatar(db, a.id)).toBeNull();
    expect((await listOnline(db, b)).find((m) => m.id === a.id)?.avatarUrl).toBeNull();
  });
});

describe("vider le chat", () => {
  it("est réservé aux Super Admins", async () => {
    const president = await makeUser("jury_president", "pres@example.org");
    await expect(clearChat(db, president, meta)).rejects.toBeInstanceOf(ChatError);
    await expect(clearChat(db, b, meta)).rejects.toBeInstanceOf(ChatError);
    await expect(clearChat(db, a, meta)).rejects.toBeInstanceOf(ChatError);
  });

  it("supprime tous les messages, l'inscrit au journal, et le chat repart normalement", async () => {
    const sa = await makeUser("super_admin", "sa@example.org");
    await postMessage(db, a, "Message à effacer");
    expect(await oldestMessageSeq(db)).not.toBeNull();
    const before = (await listMessages(db, a)).length;

    const r = await clearChat(db, sa, meta);
    expect(r.deleted).toBe(before);
    expect(await listMessages(db, a)).toEqual([]);
    // Les écrans ouverts apprennent qu'il ne reste plus rien et se vident.
    expect(await oldestMessageSeq(db)).toBeNull();
    expect(await unreadChatCount(db, b)).toBe(0);

    const [log] = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "chat.cleared"));
    expect(log).toMatchObject({ actorId: sa.id, metadata: { deleted: before } });

    const m = await postMessage(db, b, "On repart de zéro");
    expect(await oldestMessageSeq(db)).toBe(m.seq);
    expect((await listMessages(db, a)).map((x) => x.body)).toEqual(["On repart de zéro"]);
  });
});

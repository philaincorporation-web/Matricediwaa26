/**
 * Notifications push : abonnements et envoi. Un faux expéditeur remplace les services push.
 */
import { PGlite } from "@electric-sql/pglite";
import { eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import {
  deviceLabel,
  dispatchPendingPush,
  listPushDevices,
  PUSH_MAX_AGE_MS,
  PushError,
  removePushSubscription,
  savePushSubscription,
  type PushPayload,
  type PushSender,
  type PushTarget,
} from "@/lib/push-service";

const db = drizzle(new PGlite(), { schema });
const { notifications, pushSubscriptions, users } = schema;

const KEYS = { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" };
const sub = (endpoint: string) => ({ endpoint, keys: KEYS });
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

let awa: { id: string };
let luc: { id: string };
let sent: { target: PushTarget; payload: PushPayload }[] = [];
let answer: (endpoint: string) => number = () => 201;
const sender: PushSender = async (target, payload) => {
  const status = answer(target.endpoint);
  if (status >= 400) throw Object.assign(new Error("refus du service push"), { statusCode: status });
  sent.push({ target, payload });
  return { statusCode: status };
};

const notify = (userId: string, values: Partial<typeof notifications.$inferInsert> = {}) =>
  db.insert(notifications).values({ userId, type: "evaluation.submitted", title: "Évaluation enregistrée", body: "Catégorie 06", href: "/categories/6", ...values }).returning();

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  [awa] = await db.insert(users).values({ email: "awa@example.org", name: "Awa", role: "juror", status: "active" }).returning();
  [luc] = await db.insert(users).values({ email: "luc@example.org", name: "Luc", role: "juror", status: "active" }).returning();
}, 60_000);

beforeEach(async () => {
  sent = [];
  answer = () => 201;
  await db.delete(notifications);
  await db.delete(pushSubscriptions);
});

describe("abonnements", () => {
  it("n'accepte que les services push des navigateurs, en HTTPS, avec des clés valides", async () => {
    await expect(savePushSubscription(db, awa, sub("https://evil.example/push/1"), null)).rejects.toBeInstanceOf(PushError);
    await expect(savePushSubscription(db, awa, sub("http://fcm.googleapis.com/fcm/send/1"), null)).rejects.toBeInstanceOf(PushError);
    await expect(savePushSubscription(db, awa, { endpoint: "https://web.push.apple.com/x", keys: { p256dh: "<script>", auth: "a" } }, null)).rejects.toBeInstanceOf(PushError);
    await expect(savePushSubscription(db, awa, null, null)).rejects.toBeInstanceOf(PushError);
    await savePushSubscription(db, awa, sub("https://web.push.apple.com/QGx1"), IPHONE);
    expect(await listPushDevices(db, awa)).toEqual([{ endpoint: "https://web.push.apple.com/QGx1", device: "iPhone · Safari", createdAt: expect.any(Date) }]);
  });

  it("rattache l'appareil à la personne connectée, et chacun ne retire que ses appareils", async () => {
    await savePushSubscription(db, awa, sub("https://fcm.googleapis.com/fcm/send/abc"), null);
    await savePushSubscription(db, luc, sub("https://fcm.googleapis.com/fcm/send/abc"), null);
    expect(await listPushDevices(db, awa)).toEqual([]);
    await removePushSubscription(db, awa, "https://fcm.googleapis.com/fcm/send/abc");
    expect(await listPushDevices(db, luc)).toHaveLength(1);
    await removePushSubscription(db, luc, "https://fcm.googleapis.com/fcm/send/abc");
    expect(await listPushDevices(db, luc)).toEqual([]);
  });

  it("décrit l'appareil sans conserver le navigateur complet", () => {
    expect(deviceLabel(IPHONE)).toBe("iPhone · Safari");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36")).toBe("Android · Chrome");
    expect(deviceLabel(null)).toBe("Appareil");
  });
});

describe("envoi", () => {
  it("envoie chaque notification aux appareils de son destinataire, une seule fois", async () => {
    await savePushSubscription(db, awa, sub("https://fcm.googleapis.com/fcm/send/a1"), null);
    await savePushSubscription(db, awa, sub("https://web.push.apple.com/a2"), null);
    await savePushSubscription(db, luc, sub("https://fcm.googleapis.com/fcm/send/l1"), null);
    await notify(awa.id);

    const [r1, r2] = await Promise.all([dispatchPendingPush(db, sender), dispatchPendingPush(db, sender)]);
    expect(r1.claimed + r2.claimed).toBe(1);
    expect(sent.map((s) => s.target.endpoint).sort()).toEqual(["https://fcm.googleapis.com/fcm/send/a1", "https://web.push.apple.com/a2"]);
    expect(sent[0].payload).toEqual({ title: "Évaluation enregistrée", body: "Catégorie 06", href: "/categories/6", tag: expect.stringMatching(/^diwaa-/) });
    expect((await dispatchPendingPush(db, sender)).claimed).toBe(0);
    expect((await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, awa.id))).every((s) => s.lastSuccessAt)).toBe(true);
  });

  it("ne renvoie jamais vers un autre site et regroupe les annonces de vote", async () => {
    await savePushSubscription(db, awa, sub("https://fcm.googleapis.com/fcm/send/a1"), null);
    await notify(awa.id, { href: "https://evil.example/" });
    await notify(awa.id, { href: "//evil.example/" });
    await notify(awa.id, { type: "evaluation.cast", title: "Luc a voté.", href: null });
    await dispatchPendingPush(db, sender);
    expect(sent.map((s) => s.payload.href)).toEqual(["/notifications", "/notifications", "/notifications"]);
    expect(sent.find((s) => s.payload.title === "Luc a voté.")?.payload.tag).toBe("diwaa-votes");
  });

  it("supprime les abonnements expirés et n'envoie pas les notifications périmées", async () => {
    await savePushSubscription(db, awa, sub("https://fcm.googleapis.com/fcm/send/vieux"), null);
    await savePushSubscription(db, awa, sub("https://fcm.googleapis.com/fcm/send/actif"), null);
    answer = (e) => (e.endsWith("vieux") ? 410 : 201);
    await notify(awa.id, { createdAt: new Date(Date.now() - PUSH_MAX_AGE_MS - 60_000) });
    await notify(awa.id);

    const r = await dispatchPendingPush(db, sender);
    expect(r).toMatchObject({ skippedStale: 1, claimed: 1, sent: 1, expired: 1 });
    expect((await listPushDevices(db, awa)).map((d) => d.endpoint)).toEqual(["https://fcm.googleapis.com/fcm/send/actif"]);
    expect(await db.select().from(notifications).where(isNull(notifications.pushedAt))).toEqual([]);
  });

  it("sans clés VAPID, marque les notifications comme traitées sans rien envoyer", async () => {
    await savePushSubscription(db, awa, sub("https://fcm.googleapis.com/fcm/send/a1"), null);
    await notify(awa.id);
    expect(await dispatchPendingPush(db, null)).toMatchObject({ claimed: 1, sent: 0 });
    expect(sent).toEqual([]);
  });
});

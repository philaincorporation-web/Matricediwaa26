import { PGlite } from "@electric-sql/pglite";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { loadEvaluationContext, saveEvaluation, setCampaignStatus, setSpecificCriterion, type Actor } from "@/lib/evaluation-service";
import { listNotifications, markRead, safeHref, unreadCount } from "@/lib/notification-service";
import { declareRecusal, liftRecusal, RecusalError } from "@/lib/recusal-service";
import { importReferential } from "@/lib/referential";
import { getCategoryTracking } from "@/lib/tracking-service";

const db = drizzle(new PGlite(), { schema });
const { categories, evaluations, juryAssignments, juryRecusals, nominations, notifications, users } = schema;
const meta = { ip: null };
const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 };

let superAdmin: Actor;
let admin: Actor;
let juryA: Actor;
let juryB: Actor;
let outsider: Actor;
let campaignId: string;
let ids: string[]; // nominations de la catégorie 5 (7)

async function makeUser(role: schema.UserRole, email: string): Promise<Actor> {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status: "active" }).returning();
  return { id: u.id, role };
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  campaignId = campaign.id;
  superAdmin = await makeUser("super_admin", "sa@example.org");
  admin = await makeUser("admin", "admin@example.org");
  juryA = await makeUser("juror", "a@example.org");
  juryB = await makeUser("juror", "b@example.org");
  outsider = await makeUser("juror", "c@example.org");

  const [cat] = await db.select().from(categories).where(eq(categories.number, 5));
  ids = (await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, cat.id)).orderBy(asc(nominations.position))).map((n) => n.id);
  await db.insert(juryAssignments).values([
    { userId: juryA.id, categoryId: cat.id },
    { userId: juryB.id, categoryId: cat.id },
  ]);
  await setCampaignStatus(db, superAdmin, campaign.id, "open", meta);
  await setSpecificCriterion(db, superAdmin, cat.id, { label: "Critère test", description: null }, meta);
}, 60_000);

describe("récusations", () => {
  it("un juré déclare un conflit avec un motif, et son brouillon est supprimé", async () => {
    await saveEvaluation(db, juryA, { nominationId: ids[0], scores: { impact: 3 }, comment: null, mode: "draft" }, meta);
    const r = await declareRecusal(db, juryA, { nominationId: ids[0], reason: "Membre de ma famille" }, meta);
    expect(r.draftDiscarded).toBe(true);
    const evs = await db.select().from(evaluations).where(and(eq(evaluations.jurorId, juryA.id), eq(evaluations.nominationId, ids[0])));
    expect(evs).toHaveLength(0);
  });

  it("la nomination récusée n'est plus notable par ce juré", async () => {
    const ctx = await loadEvaluationContext(db, juryA, 5, ids[0]);
    expect(ctx?.access).toEqual({ canEvaluate: false, reason: "recused" });
    await expect(
      saveEvaluation(db, juryA, { nominationId: ids[0], scores: FULL, comment: null, mode: "submit" }, meta),
    ).rejects.toThrow(/conflit d'intérêts/);
  });

  it("les Super Admins sont notifiés, avec le motif", async () => {
    const [n] = await listNotifications(db, superAdmin);
    expect(n).toMatchObject({ type: "jury.recusal_declared", href: "/admin/suivi/5", read: false });
    expect(n.body).toContain("Membre de ma famille");
  });

  it("la récusation est visible dans le suivi et ne compte plus dans les attendues", async () => {
    const t = (await getCategoryTracking(db, superAdmin, 5))!;
    expect(t.cells[`${ids[0]}:${juryA.id}`].status).toBe("recused");
    expect(t.counts.expected).toBe(7 * 2 - 1);
  });

  it("le motif n'est visible que du Super Admin dans le suivi", async () => {
    const sa = (await getCategoryTracking(db, superAdmin, 5))!;
    expect(sa.cells[`${ids[0]}:${juryA.id}`].recusalReason).toBe("Membre de ma famille");
    expect(sa.canManageRecusals).toBe(true);
    const ad = (await getCategoryTracking(db, admin, 5))!;
    expect(ad.cells[`${ids[0]}:${juryA.id}`].recusalReason).toBeNull();
    expect(ad.canManageRecusals).toBe(false);
  });

  it("refuse un motif trop court, un doublon et un juré non affecté", async () => {
    await expect(declareRecusal(db, juryB, { nominationId: ids[1], reason: "non" }, meta)).rejects.toThrow(/motif/);
    await expect(declareRecusal(db, juryA, { nominationId: ids[0], reason: "Encore une fois" }, meta)).rejects.toThrow(/déjà enregistrée/);
    await expect(declareRecusal(db, outsider, { nominationId: ids[0], reason: "Conflit déclaré" }, meta)).rejects.toThrow(/introuvable/);
  });

  it("refuse après soumission (passer par une réouverture)", async () => {
    await saveEvaluation(db, juryB, { nominationId: ids[2], scores: FULL, comment: null, mode: "submit" }, meta);
    await expect(declareRecusal(db, juryB, { nominationId: ids[2], reason: "Conflit découvert" }, meta)).rejects.toThrow(/réouverture/);
  });

  it("un Admin ne peut ni déclarer ni lever ; un juré ne peut pas lever", async () => {
    await expect(declareRecusal(db, admin, { nominationId: ids[1], jurorId: juryB.id, reason: "Conflit signalé" }, meta)).rejects.toBeInstanceOf(RecusalError);
    await expect(liftRecusal(db, juryA, { nominationId: ids[0], jurorId: juryA.id }, meta)).rejects.toThrow(/Super Admin/);
  });

  it("un Super Admin déclare pour un juré, qui en est notifié", async () => {
    await declareRecusal(db, superAdmin, { nominationId: ids[1], jurorId: juryB.id, reason: "Signalé par l'organisation" }, meta);
    const [n] = await listNotifications(db, juryB);
    expect(n.title).toMatch(/récusation a été enregistrée/);
  });

  it("un Super Admin lève une récusation : la nomination redevient à évaluer", async () => {
    await liftRecusal(db, superAdmin, { nominationId: ids[0], jurorId: juryA.id }, meta);
    expect(await db.select().from(juryRecusals).where(eq(juryRecusals.userId, juryA.id))).toHaveLength(0);
    const ctx = await loadEvaluationContext(db, juryA, 5, ids[0]);
    expect(ctx?.access).toEqual({ canEvaluate: true });
  });
});

describe("notifications", () => {
  it("chacun ne voit que les siennes", async () => {
    const mine = await listNotifications(db, juryA);
    const [row] = await db.select({ userId: notifications.userId }).from(notifications).where(eq(notifications.userId, juryB.id)).limit(1);
    expect(row).toBeTruthy();
    expect(mine.every((n) => n.href === null || !n.href.includes("admin"))).toBe(true);
    const all = await db.select().from(notifications).where(eq(notifications.userId, juryA.id));
    expect(mine).toHaveLength(all.length);
  });

  it("compte les non lues et les marque comme lues", async () => {
    const before = await unreadCount(db, juryA);
    expect(before).toBeGreaterThan(0);
    const [first] = await listNotifications(db, juryA);
    expect(await markRead(db, juryA, [first.id])).toBe(1);
    expect(await unreadCount(db, juryA)).toBe(before - 1);
    await markRead(db, juryA, "all");
    expect(await unreadCount(db, juryA)).toBe(0);
  });

  it("ne peut pas marquer les notifications d'un autre", async () => {
    const [other] = await listNotifications(db, juryB);
    expect(await markRead(db, juryA, [other.id])).toBe(0);
    const [still] = await listNotifications(db, juryB);
    expect(still.read).toBe(false);
  });

  it("n'accepte que des liens internes", () => {
    expect(safeHref("/categories/5")).toBe("/categories/5");
    expect(safeHref("https://exemple.com")).toBeNull();
    expect(safeHref("//exemple.com")).toBeNull();
    expect(safeHref("/\\exemple.com")).toBeNull();
  });

  it("la notification de soumission ne contient aucune note", async () => {
    await saveEvaluation(db, juryA, { nominationId: ids[3], scores: FULL, comment: null, mode: "submit" }, meta);
    const [n] = await listNotifications(db, juryA);
    expect(n.type).toBe("evaluation.submitted");
    expect(`${n.title} ${n.body ?? ""}`).not.toMatch(/\d+\s*\/\s*100|points|74/);
    expect(campaignId).toBeTruthy();
  });
});

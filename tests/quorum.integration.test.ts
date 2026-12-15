/**
 * Aperçu du quorum (comptes sans moyennes) et relance des jurés en retard.
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { saveEvaluation, setCampaignStatus, type Actor } from "@/lib/evaluation-service";
import { getQuorumOverview, QuorumError, remindJurors } from "@/lib/quorum-service";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { campaigns, categories, juryAssignments, nominations, notifications, users } = schema;
const meta = { ip: null };
const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 };

let sa: Actor;
let president: Actor;
let a: Actor;
let b: Actor;
let noms: string[];
let campaignId: string;

const makeUser = async (role: schema.UserRole, email: string): Promise<Actor> => {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status: "active" }).returning();
  return { id: u.id, role };
};

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  campaignId = campaign.id;
  sa = await makeUser("super_admin", "sa@example.org");
  president = await makeUser("jury_president", "pres@example.org");
  a = await makeUser("juror", "awa@example.org");
  b = await makeUser("juror", "binta@example.org");
  const [c6] = await db.select().from(categories).where(eq(categories.number, 6));
  noms = (await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c6.id)).orderBy(asc(nominations.position))).map((n) => n.id);
  await db.insert(juryAssignments).values([a, b].map((j) => ({ userId: j.id, categoryId: c6.id })));
  await setCampaignStatus(db, sa, campaignId, "open", meta);
  // Notes différentes d'une nominée à l'autre : les mêmes notes partout demanderaient une justification.
  for (const [i, n] of noms.entries()) {
    await saveEvaluation(db, a, { nominationId: n, scores: i % 2 ? { impact: 3, innovation: 3, professionalism: 4, leadership: 2, specific: 3 } : FULL, comment: null, mode: "submit" }, meta);
  }
  await saveEvaluation(db, b, { nominationId: noms[0], scores: FULL, comment: null, mode: "submit" }, meta);
}, 60_000);

describe("aperçu du quorum", () => {
  it("donne les comptes reçus / attendus sans aucune moyenne", async () => {
    const o = (await getQuorumOverview(db, president))!;
    const c6 = o.rows.filter((r) => r.categoryNumber === 6);
    expect(c6.find((r) => r.nominationId === noms[0])).toMatchObject({ submitted: 2, expected: 2 });
    expect(c6.find((r) => r.nominationId === noms[1])).toMatchObject({ submitted: 1, expected: 2 });
    expect(JSON.stringify(o.rows)).not.toMatch(/average/);
    // La liste des jurés est réservée aux Super Admins.
    expect(o.jurors).toBeNull();
    await expect(getQuorumOverview(db, a)).rejects.toBeInstanceOf(QuorumError);
  });

  it("liste les jurés en retard avec leurs nominées manquantes", async () => {
    const o = (await getQuorumOverview(db, sa))!;
    expect(o.jurors!.map((j) => j.name)).toEqual(["binta"]);
    expect(o.jurors![0].missing).toHaveLength(noms.length - 1);
    expect(o.jurors![0].missing[0].href).toBe(`/categories/6/${noms[1]}`);
    expect(o.jurors![0].canRemind).toBe(true);
  });
});

describe("relance", () => {
  it("prévient le juré avec un lien vers sa première nominée à noter, pas deux fois dans l'heure", async () => {
    await expect(remindJurors(db, president, "all", meta)).rejects.toThrow(/Super Admin/);
    const r = await remindJurors(db, sa, "all", meta);
    expect(r.sent.map((s) => s.name)).toEqual(["binta"]);
    const [n] = await db.select().from(notifications).where(eq(notifications.type, "evaluation.reminder"));
    expect(n).toMatchObject({ userId: b.id, href: `/categories/6/${noms[1]}` });
    expect(n.title).toMatch(new RegExp(`${noms.length - 1} évaluation`));

    expect(await remindJurors(db, sa, { userIds: [b.id] }, meta)).toMatchObject({ sent: [], skipped: 1 });
    expect((await getQuorumOverview(db, sa))!.jurors![0].canRemind).toBe(false);
    // Une heure plus tard, c'est de nouveau possible.
    const later = new Date(Date.now() + 61 * 60_000);
    expect((await remindJurors(db, sa, "all", meta, later)).sent).toHaveLength(1);
  });

  it("refuse quand la notation n'est pas ouverte", async () => {
    await db.update(campaigns).set({ status: "closed" });
    await expect(remindJurors(db, sa, "all", meta)).rejects.toThrow(/pas ouverte/);
    expect((await getQuorumOverview(db, sa))!.remindersOpen).toBe(false);
  });
});

describe("annuler le dépouillement", () => {
  it("rouvre la notation avec motif, prévient les retardataires, et le retardataire peut voter", async () => {
    await db.update(campaigns).set({ status: "counting_authorized", closesAt: new Date(Date.now() - 86_400_000) });
    const { reopenVoting } = await import("@/lib/quorum-service");
    await expect(reopenVoting(db, a, { reason: "Laisser finir les votes" }, meta)).rejects.toThrow(/Accès refusé/);
    await expect(reopenVoting(db, sa, { reason: "court" }, meta)).rejects.toThrow(/motif/);
    await expect(reopenVoting(db, sa, { reason: "Laisser finir les votes", closesAt: new Date(Date.now() - 1000) }, meta)).rejects.toThrow(/futur/);

    const r = await reopenVoting(db, president, { reason: "Laisser finir les votes" }, meta);
    expect(r).toMatchObject({ notified: 1, closesAt: null });
    const [c] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
    expect(c).toMatchObject({ status: "open", closesAt: null });
    const [n] = await db.select().from(notifications).where(eq(notifications.type, "voting.reopened"));
    expect(n).toMatchObject({ userId: b.id, title: "La notation est rouverte" });

    // Le retardataire peut maintenant soumettre.
    const res = await saveEvaluation(db, b, { nominationId: noms[1], scores: { impact: 3, innovation: 3, professionalism: 4, leadership: 2, specific: 3 }, comment: null, mode: "submit" }, meta);
    expect(res).toMatchObject({ status: "submitted" });
  });

  it("refuse après validation des résultats, et hors dépouillement", async () => {
    const { reopenVoting } = await import("@/lib/quorum-service");
    await expect(reopenVoting(db, sa, { reason: "Laisser finir les votes" }, meta)).rejects.toThrow(/pas en cours/);
    await db.update(campaigns).set({ status: "results_validated" });
    await expect(reopenVoting(db, sa, { reason: "Laisser finir les votes" }, meta)).rejects.toThrow(/annulez d'abord la validation/);
    await db.update(campaigns).set({ status: "open" });
  });
});

/**
 * Votes du jury membre par membre : réservé au Super Admin, comparaison avec les autres jurés,
 * signalements, brouillons masqués et consultation journalisée.
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { saveEvaluation, setCampaignStatus, setSpecificCriterion, type Actor } from "@/lib/evaluation-service";
import { getJurorVotes, getJurorVotesOverview, JurorVotesError } from "@/lib/juror-votes-service";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { auditLogs, categories, dossierViews, juryAssignments, nominations, users } = schema;
const meta = { ip: null };
const HIGH = { impact: 5, innovation: 5, professionalism: 5, leadership: 5, specific: 5 };
const LOW = { impact: 2, innovation: 1, professionalism: 2, leadership: 1, specific: 2 };
const MID = { impact: 4, innovation: 3, professionalism: 4, leadership: 3, specific: 4 };

let superAdmin: Actor;
let president: Actor;
let juryA: Actor;
let juryB: Actor;
let juryC: Actor;
let cat6: string[];

async function makeUser(role: schema.UserRole, email: string): Promise<Actor> {
  const [u] = await db.insert(users).values({ email, name: email, role, status: "active" }).returning();
  return { id: u.id, role };
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  superAdmin = await makeUser("super_admin", "sa@example.org");
  president = await makeUser("jury_president", "pres@example.org");
  juryA = await makeUser("juror", "a@example.org");
  juryB = await makeUser("juror", "b@example.org");
  juryC = await makeUser("juror", "c@example.org");

  const [c6] = await db.select().from(categories).where(eq(categories.number, 6));
  cat6 = (await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c6.id)).orderBy(asc(nominations.position))).map(
    (r) => r.id,
  );
  await db.insert(juryAssignments).values([juryA, juryB, juryC].map((j) => ({ userId: j.id, categoryId: c6.id })));
  await setCampaignStatus(db, superAdmin, campaign.id, "open", meta);
  await setSpecificCriterion(db, superAdmin, c6.id, { label: "Critère test", description: null }, meta);

  const submit = (a: Actor, n: string, scores: typeof HIGH) => saveEvaluation(db, a, { nominationId: n, scores, comment: null, mode: "submit" }, meta);
  // A note tout à 5 (même note partout, très au-dessus des autres) ; B et C notent bas.
  await submit(juryA, cat6[0], HIGH);
  await submit(juryB, cat6[0], LOW);
  await submit(juryC, cat6[0], LOW);
  // Brouillon de A : ne doit jamais apparaître.
  await saveEvaluation(db, juryA, { nominationId: cat6[1], scores: { impact: 3 }, comment: null, mode: "draft" }, meta);
  await submit(juryB, cat6[1], MID);
  // B a ouvert la fiche de la première nominée.
  await db.insert(dossierViews).values({ userId: juryB.id, nominationId: cat6[0], target: "fiche" });
}, 60_000);

describe("accès", () => {
  it("est réservé au Super Admin", async () => {
    for (const actor of [president, juryA]) {
      await expect(getJurorVotesOverview(db, actor)).rejects.toBeInstanceOf(JurorVotesError);
      await expect(getJurorVotes(db, actor, juryB.id)).rejects.toBeInstanceOf(JurorVotesError);
    }
  });

  it("renvoie null pour un compte qui n'est pas membre du jury", async () => {
    expect(await getJurorVotes(db, superAdmin, superAdmin.id)).toBeNull();
  });
});

describe("vue d'ensemble", () => {
  it("résume chaque membre et signale les votes à examiner", async () => {
    const data = (await getJurorVotesOverview(db, superAdmin))!;
    const a = data.jurors.find((j) => j.id === juryA.id)!;
    const b = data.jurors.find((j) => j.id === juryB.id)!;
    expect(a).toMatchObject({ submitted: 1, average: 100, largeGaps: 1, uniform: 1, withoutDossier: 1 });
    expect(a.averageGap).toBeGreaterThan(50);
    expect(b).toMatchObject({ submitted: 2, uniform: 0, withoutDossier: 1 });
    expect(b.averageGap).toBeLessThan(0);
    // Pas de président dans le jury affecté, mais un compte votant actif : listé sans évaluation.
    expect(data.jurors.find((j) => j.id === president.id)).toMatchObject({ submitted: 0, average: null });
  });
});

describe("détail d'un membre", () => {
  it("donne les notes par critère et la comparaison avec les autres jurés", async () => {
    const data = (await getJurorVotes(db, superAdmin, juryA.id))!;
    expect(data.categories).toHaveLength(1);
    const evs = data.categories[0].evaluations;
    // Le brouillon n'apparaît pas.
    expect(evs).toHaveLength(1);
    const e = evs[0];
    expect(e.scores.impact).toMatchObject({ score: 5 });
    expect(e.total).toBe(100);
    expect(e.othersCount).toBe(2);
    expect(e.gap).toBeCloseTo(100 - e.othersAverage!, 5);
    expect(e).toMatchObject({ uniform: true, dossierOpened: false });
  });

  it("indique qu'un membre a voté seul et qu'il a ouvert le dossier", async () => {
    const data = (await getJurorVotes(db, superAdmin, juryB.id))!;
    const [first, second] = data.categories[0].evaluations;
    expect(first.dossierOpened).toBe(true);
    expect(second).toMatchObject({ othersAverage: null, gap: null, othersCount: 0 });
  });

  it("inscrit chaque consultation au journal", async () => {
    const before = await db.select().from(auditLogs).where(eq(auditLogs.action, "votes.individual_viewed"));
    await getJurorVotes(db, superAdmin, juryC.id);
    const after = await db.select().from(auditLogs).where(eq(auditLogs.action, "votes.individual_viewed"));
    expect(after.length).toBe(before.length + 1);
    expect(after.at(-1)).toMatchObject({ actorId: superAdmin.id, entityType: "user", entityId: juryC.id });
  });
});

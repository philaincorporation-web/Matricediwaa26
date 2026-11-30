/**
 * Tendances provisoires : visibles par un juré une fois ses évaluations de la catégorie soumises,
 * moyennes masquées tant qu'une note individuelle pourrait en être déduite ; la direction voit tout.
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { saveEvaluation, setCampaignStatus, type Actor } from "@/lib/evaluation-service";
import { importReferential } from "@/lib/referential";
import ExcelJS from "exceljs";
import { trendsWorkbook } from "@/lib/trends-excel";
import { getTrends, TREND_MIN_EVALUATIONS, TrendsError } from "@/lib/trends-service";

const db = drizzle(new PGlite(), { schema });
const { categories, juryAssignments, nominations, users } = schema;
const meta = { ip: null };
const HIGH = { impact: 5, innovation: 5, professionalism: 5, leadership: 5, specific: 5 };
const LOW = { impact: 2, innovation: 2, professionalism: 2, leadership: 2, specific: 2 };

let sa: Actor;
let president: Actor;
let admin: Actor;
let jurors: Actor[];
let noms: string[];

const makeUser = async (role: schema.UserRole, email: string): Promise<Actor> => {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status: "active" }).returning();
  return { id: u.id, role };
};
const vote = (a: Actor, nominationId: string, scores: typeof HIGH) =>
  saveEvaluation(db, a, { nominationId, scores, comment: null, mode: "submit" }, meta);

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  sa = await makeUser("super_admin", "sa@example.org");
  president = await makeUser("jury_president", "pres@example.org");
  admin = await makeUser("admin", "admin@example.org");
  jurors = await Promise.all(["a", "b", "c"].map((x) => makeUser("juror", `jure-${x}@example.org`)));
  const [c6] = await db.select().from(categories).where(eq(categories.number, 6));
  noms = (await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c6.id)).orderBy(asc(nominations.position))).map((n) => n.id);
  await db.insert(juryAssignments).values(jurors.map((j) => ({ userId: j.id, categoryId: c6.id })));
  await setCampaignStatus(db, sa, campaign.id, "open", meta);
}, 60_000);

describe("tendances", () => {
  it("restent fermées pour un juré tant qu'il n'a pas fini la catégorie", async () => {
    await vote(jurors[0], noms[0], HIGH);
    const t = await getTrends(db, jurors[0]);
    expect(t.full).toBe(false);
    expect(t.categories).toEqual([]);
    expect(t.locked).toEqual([{ number: 6, name: expect.any(String), remaining: 1 }]);
  });

  it("s'ouvrent quand il a fini, sans moyenne tant qu'il y a moins de 3 évaluations", async () => {
    await vote(jurors[0], noms[1], LOW);
    const t = await getTrends(db, jurors[0]);
    expect(t.locked).toEqual([]);
    expect(t.categories.map((c) => c.number)).toEqual([6]);
    const rows = t.categories[0].rows;
    expect(rows.every((r) => r.average === null && r.rank === null)).toBe(true);
    expect(rows.map((r) => r.submitted)).toEqual([1, 1]);
    expect(TREND_MIN_EVALUATIONS).toBe(3);
  });

  it("affichent moyennes et classement à partir de 3 évaluations", async () => {
    for (const j of jurors.slice(1)) {
      await vote(j, noms[0], HIGH);
      await vote(j, noms[1], LOW);
    }
    const t = await getTrends(db, jurors[1]);
    const [first, second] = t.categories[0].rows;
    expect(first).toMatchObject({ nominationId: noms[0], rank: 1, average: 100, submitted: 3, expected: 3 });
    expect(second).toMatchObject({ nominationId: noms[1], rank: 2, average: 40 });
    expect(t.categories[0]).toMatchObject({ submitted: 6, expected: 6 });
  });

  it("la direction voit toutes les catégories et toutes les moyennes ; un administrateur n'y a pas accès", async () => {
    const t = await getTrends(db, president);
    expect(t.full).toBe(true);
    expect(t.categories).toHaveLength(23);
    expect(t.categories.find((c) => c.number === 6)!.rows[0].average).toBe(100);
    expect((await getTrends(db, sa)).categories).toHaveLength(23);
    await expect(getTrends(db, admin)).rejects.toBeInstanceOf(TrendsError);
  });

  it("produisent un classeur Excel fidèle à ce que voit la personne", async () => {
    const trends = await getTrends(db, jurors[2]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await trendsWorkbook(trends, "Juré C")) as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Synthèse", "Détail par catégorie"]);
    const detail = wb.getWorksheet("Détail par catégorie")!;
    const rows = detail.getSheetValues().slice(2).filter(Boolean) as unknown[][];
    const data = rows.filter((r) => r[1] === 6).map((r) => [r[3], r[5], r[6]]);
    expect(data).toEqual([
      [1, 100, 3],
      [2, 40, 3],
    ]);
    // Un juré ne reçoit que ses catégories terminées : une seule ici.
    expect(new Set(rows.map((r) => r[1]).filter(Boolean))).toEqual(new Set([6]));
    expect(String(wb.getWorksheet("Synthèse")!.getCell("A2").value)).toMatch(/Juré C.*confidentiel/);
  });
});

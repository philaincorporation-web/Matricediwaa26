/**
 * Grille par famille : pondérations Structure / Technique / Influence, recalcul des évaluations existantes,
 * ordre de passage d'un juré famille par famille et avancement dans une catégorie.
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { jurorCategoryProgress, loadEvaluationContext, nextCategoryHref, saveEvaluation, setCampaignStatus, type Actor } from "@/lib/evaluation-service";
import { applyFamilyMatrix } from "@/lib/matrix-update";
import { importReferential } from "@/lib/referential";
import { computeEvaluation } from "@/lib/scoring/compute";
import { CATEGORY_GROUPS, criteriaForGroup, groupOf } from "@/lib/scoring/matrix";

const db = drizzle(new PGlite(), { schema });
const { categories, evaluationScores, evaluations, juryAssignments, nominations, users } = schema;
const meta = { ip: null };
const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 };

let sa: Actor;
let juror: Actor;
let juror2: Actor;
let campaignId: string;
const cat: Record<number, { id: string; noms: string[] }> = {};

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  campaignId = campaign.id;
  const [u1] = await db.insert(users).values({ email: "sa@example.org", name: "sa", role: "super_admin", status: "active" }).returning();
  const [u2] = await db.insert(users).values({ email: "jure@example.org", name: "jure", role: "juror", status: "active" }).returning();
  const [u3] = await db.insert(users).values({ email: "jure2@example.org", name: "jure2", role: "juror", status: "active" }).returning();
  sa = { id: u1.id, role: "super_admin" };
  juror = { id: u2.id, role: "juror" };
  juror2 = { id: u3.id, role: "juror" };
  for (const n of [1, 6, 8, 22]) {
    const [c] = await db.select().from(categories).where(eq(categories.number, n));
    const noms = (await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c.id)).orderBy(asc(nominations.position))).map((x) => x.id);
    cat[n] = { id: c.id, noms };
  }
  await db.insert(juryAssignments).values([1, 6, 8, 22].map((n) => ({ userId: juror.id, categoryId: cat[n].id })));
  await db.insert(juryAssignments).values({ userId: juror2.id, categoryId: cat[6].id });
  await setCampaignStatus(db, sa, campaignId, "open", meta);
}, 60_000);

describe("grille par famille", () => {
  it("chaque famille totalise 100 et garde 30 % pour le critère spécifique", () => {
    for (const g of CATEGORY_GROUPS) {
      const grid = criteriaForGroup(g);
      expect(grid.reduce((s, c) => s + c.weight, 0)).toBe(100);
      expect(grid.find((c) => c.code === "specific")!.weight).toBe(30);
    }
    expect(criteriaForGroup("technique").map((c) => c.weight)).toEqual([20, 20, 20, 10, 30]);
    expect(criteriaForGroup("influence").map((c) => c.weight)).toEqual([25, 10, 15, 20, 30]);
    expect(criteriaForGroup("structure").find((c) => c.code === "professionalism")!.label).toBe("Expertise");
    expect(criteriaForGroup("influence").find((c) => c.code === "professionalism")!.label).toBe("Professionnalisme");
    expect(groupOf({ family: "Catégories techniques", number: 1 })).toBe("technique");
    expect(groupOf({ family: null, number: 8 })).toBe("technique");
  });

  it("le total officiel suit la famille de la catégorie", async () => {
    const ctx = await loadEvaluationContext(db, juror, 8, cat[8].noms[0]);
    expect(ctx!.criteria.map((c) => c.weight)).toEqual([20, 20, 20, 10, 30]);
    const r = await saveEvaluation(db, juror, { nominationId: cat[8].noms[0], scores: FULL, comment: null, mode: "submit" }, meta);
    // Technique : 20×0,8 + 20×0,6 + 20×1 + 10×0,4 + 30×0,8 = 76
    expect(r).toMatchObject({ status: "submitted", total: 76 });
  });

  it("recalcule les évaluations déjà soumises avec la grille de leur famille, sans toucher aux notes", async () => {
    // Simule une évaluation enregistrée avec l'ancienne grille unique (74 en Influence au lieu de 73).
    // Un autre membre : le premier n'a pas terminé la catégorie 08 (une catégorie à la fois).
    const r = await saveEvaluation(db, juror2, { nominationId: cat[6].noms[0], scores: FULL, comment: null, mode: "submit" }, meta);
    const [ev] = await db.select().from(evaluations).where(eq(evaluations.nominationId, cat[6].noms[0]));
    expect(r).toMatchObject({ total: 73 });
    await db.update(evaluations).set({ totalScore: 74 }).where(eq(evaluations.id, ev.id));

    expect(await applyFamilyMatrix(db, campaignId, { dryRun: true })).toMatchObject({ changed: 1, dryRun: true });
    expect((await db.select().from(evaluations).where(eq(evaluations.id, ev.id)))[0].totalScore).toBe(74);

    const report = await applyFamilyMatrix(db, campaignId);
    expect(report).toMatchObject({ evaluations: 2, changed: 1 });
    expect((await db.select().from(evaluations).where(eq(evaluations.id, ev.id)))[0].totalScore).toBe(73);
    const scores = await db.select().from(evaluationScores).where(eq(evaluationScores.evaluationId, ev.id));
    expect(Object.fromEntries(scores.map((s) => [s.criterionCode, s.score]))).toEqual(FULL);
    expect(computeEvaluation(FULL, criteriaForGroup("influence")).total).toBe(73);
    // Une seconde passe ne change plus rien.
    expect((await applyFamilyMatrix(db, campaignId)).changed).toBe(0);
  });

  it("un juré enchaîne ses catégories famille par famille et voit son avancement", async () => {
    // Structure (01, 22), puis Technique (08), puis Influence (06).
    expect(await nextCategoryHref(db, juror, 1)).toMatchObject({ number: 22, group: "structure" });
    expect(await nextCategoryHref(db, juror, 22)).toMatchObject({ number: 8, group: "technique" });
    expect(await nextCategoryHref(db, juror, 8)).toMatchObject({ number: 6, group: "influence" });
    expect(await nextCategoryHref(db, juror, 6)).toBeNull();

    const p = await jurorCategoryProgress(db, juror, cat[8].id);
    expect(p).toEqual({ done: 1, total: cat[8].noms.length });
  });
});

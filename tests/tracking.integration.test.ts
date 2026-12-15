/**
 * Suivi des évaluations : comptes exacts, droits par rôle, et aucune note exposée.
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { can } from "@/lib/auth/permissions";
import * as schema from "@/lib/db/schema";
import { saveEvaluation, setCampaignStatus, setSpecificCriterion, type Actor } from "@/lib/evaluation-service";
import { importReferential } from "@/lib/referential";
import {
  AssignmentError,
  getCampaignTracking,
  getCategoryTracking,
  listAssignableJurors,
  setCategoryAssignments,
  TrackingAccessError,
} from "@/lib/tracking-service";

const db = drizzle(new PGlite(), { schema });
const { categories, juryAssignments, juryRecusals, nominations, users } = schema;
const meta = { ip: null };
const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 };

let superAdmin: Actor;
let admin: Actor;
let juryA: Actor;
let juryB: Actor;
let cat6: string[]; // 2 nominations
let cat2: string[]; // 3 nominations

async function makeUser(role: schema.UserRole, email: string): Promise<Actor> {
  const [u] = await db.insert(users).values({ email, name: email, role, status: "active" }).returning();
  return { id: u.id, role };
}

async function nominationIdsOf(number: number) {
  const [c] = await db.select().from(categories).where(eq(categories.number, number));
  const rows = await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c.id)).orderBy(asc(nominations.position));
  return { categoryId: c.id, ids: rows.map((r) => r.id) };
}

/** Parcourt récursivement une valeur et renvoie toutes ses clés. */
function allKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, keys));
  else if (value && typeof value === "object" && !(value instanceof Date)) {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      allKeys(v, keys);
    }
  }
  return keys;
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  superAdmin = await makeUser("super_admin", "sa@example.org");
  admin = await makeUser("admin", "admin@example.org");
  juryA = await makeUser("juror", "a@example.org");
  juryB = await makeUser("juror", "b@example.org");

  const c6 = await nominationIdsOf(6);
  const c2 = await nominationIdsOf(2);
  cat6 = c6.ids;
  cat2 = c2.ids;
  // A : catégories 6 et 2 ; B : catégorie 6 seulement, récusé(e) sur une nomination.
  await db.insert(juryAssignments).values([
    { userId: juryA.id, categoryId: c6.categoryId },
    { userId: juryA.id, categoryId: c2.categoryId },
    { userId: juryB.id, categoryId: c6.categoryId },
  ]);
  await db.insert(juryRecusals).values({ userId: juryB.id, nominationId: cat6[1], reason: "Lien familial" });

  await setCampaignStatus(db, superAdmin, campaign.id, "open", meta);
  await setSpecificCriterion(db, superAdmin, c6.categoryId, { label: "Critère test", description: null }, meta);
  await setSpecificCriterion(db, superAdmin, c2.categoryId, { label: "Critère test", description: null }, meta);

  const submit = (a: Actor, n: string, scores: Record<string, number> = FULL) =>
    saveEvaluation(db, a, { nominationId: n, scores, comment: null, mode: "submit" }, meta);
  await submit(juryA, cat6[0]);
  // Notes différentes : les mêmes notes partout demanderaient une justification.
  await submit(juryA, cat6[1], { impact: 3, innovation: 3, professionalism: 4, leadership: 2, specific: 3 });
  await submit(juryB, cat6[0]);
  await saveEvaluation(db, juryA, { nominationId: cat2[0], scores: { impact: 3 }, comment: null, mode: "draft" }, meta);
}, 60_000);

describe("vue d'ensemble", () => {
  it("compte les évaluations attendues, soumises et en brouillon", async () => {
    const t = (await getCampaignTracking(db, admin))!;
    // A : 2 (cat 6) + 3 (cat 2) = 5 ; B : 2 − 1 récusation = 1 → 6 attendues.
    expect(t.totals).toMatchObject({ expected: 6, submitted: 3, drafts: 1, completeCategories: 1, activeJurors: 2 });
    expect(t.totals.categoriesWithoutJury).toBe(21);
  });

  it("détaille par catégorie et par juré", async () => {
    const t = (await getCampaignTracking(db, superAdmin))!;
    const six = t.categories.find((c) => c.number === 6)!;
    expect(six).toMatchObject({ jurorCount: 2, expected: 3, submitted: 3, complete: true });
    const a = t.jurors.find((j) => j.id === juryA.id)!;
    expect(a).toMatchObject({ assignedCategories: 2, expected: 5, submitted: 2, drafts: 1 });
    expect(a.lastActivityAt).toBeInstanceOf(Date);
  });

  it("signale les membres qui ont terminé toutes leurs évaluations", async () => {
    const t = (await getCampaignTracking(db, superAdmin))!;
    const a = t.jurors.find((j) => j.id === juryA.id)!;
    const b = t.jurors.find((j) => j.id === juryB.id)!;
    // B : 1 évaluation attendue (récusation exclue), soumise → terminé.
    expect(b).toMatchObject({ complete: true, allCategories: false });
    expect(b.completedAt).toBeInstanceOf(Date);
    // A : un brouillon et une nomination non notée → pas terminé.
    expect(a).toMatchObject({ complete: false, completedAt: null });
  });

  it("réserve la liste des membres ayant terminé au Super Admin et aux présidentes", () => {
    expect(can("super_admin", "jury.viewCompleted")).toBe(true);
    expect(can("jury_president", "jury.viewCompleted")).toBe(true);
    expect(can("jury_honorary_president", "jury.viewCompleted")).toBe(true);
    expect(can("admin", "jury.viewCompleted")).toBe(false);
    expect(can("juror", "jury.viewCompleted")).toBe(false);
  });

  it("n'expose aucune note ni aucun total", async () => {
    const keys = allKeys(await getCampaignTracking(db, superAdmin));
    for (const forbidden of ["score", "scores", "totalScore", "weightedScore", "comment"]) {
      expect(keys.has(forbidden)).toBe(false);
    }
  });

  it("est refusée aux membres du jury", async () => {
    await expect(getCampaignTracking(db, juryA)).rejects.toBeInstanceOf(TrackingAccessError);
  });
});

describe("matrice d'une catégorie", () => {
  it("donne le statut de chaque paire, récusations comprises", async () => {
    const t = (await getCategoryTracking(db, superAdmin, 6))!;
    expect(t.cells[`${cat6[0]}:${juryB.id}`].status).toBe("submitted");
    expect(t.cells[`${cat6[1]}:${juryB.id}`].status).toBe("recused");
    expect(t.counts).toEqual({ expected: 3, submitted: 3, drafts: 0 });
  });

  it("fournit l'identifiant de réouverture au Super Admin seulement", async () => {
    const sa = (await getCategoryTracking(db, superAdmin, 6))!;
    expect(sa.canReopen).toBe(true);
    expect(sa.cells[`${cat6[0]}:${juryA.id}`].evaluationId).toBeTruthy();
    const ad = (await getCategoryTracking(db, admin, 6))!;
    expect(ad.canReopen).toBe(false);
    expect(Object.values(ad.cells).every((c) => c.evaluationId === null)).toBe(true);
  });

  it("n'expose aucune note", async () => {
    const keys = allKeys(await getCategoryTracking(db, superAdmin, 2));
    expect(keys.has("score")).toBe(false);
    expect(keys.has("totalScore")).toBe(false);
  });

  it("renvoie null pour une catégorie inexistante et refuse un juré", async () => {
    expect(await getCategoryTracking(db, admin, 99)).toBeNull();
    await expect(getCategoryTracking(db, juryB, 6)).rejects.toBeInstanceOf(TrackingAccessError);
  });
});

describe("affectations", () => {
  it("seul un Super Admin modifie les affectations", async () => {
    const { categoryId } = await nominationIdsOf(3);
    await expect(setCategoryAssignments(db, admin, categoryId, [juryA.id], meta)).rejects.toBeInstanceOf(AssignmentError);
  });

  it("ajoute et retire des jurés n'ayant pas commencé", async () => {
    const { categoryId } = await nominationIdsOf(3);
    expect(await setCategoryAssignments(db, superAdmin, categoryId, [juryA.id, juryB.id], meta)).toEqual({ added: 2, removed: 0 });
    expect(await setCategoryAssignments(db, superAdmin, categoryId, [juryA.id], meta)).toEqual({ added: 0, removed: 1 });
    const list = (await listAssignableJurors(db, superAdmin, categoryId))!;
    expect(list.filter((j) => j.assigned).map((j) => j.id)).toEqual([juryA.id]);
  });

  it("refuse de retirer un juré qui a déjà commencé dans la catégorie", async () => {
    const { categoryId } = await nominationIdsOf(6);
    await expect(setCategoryAssignments(db, superAdmin, categoryId, [juryB.id], meta)).rejects.toThrow(/déjà été commencées/);
  });

  it("refuse d'affecter un compte qui n'est pas juré", async () => {
    const { categoryId } = await nominationIdsOf(3);
    await expect(setCategoryAssignments(db, superAdmin, categoryId, [admin.id], meta)).rejects.toThrow(/membres du jury/);
  });
});

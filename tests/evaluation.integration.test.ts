/**
 * Recette de la notation (cahier des charges §17) sur PGlite avec les vraies migrations.
 */
import { PGlite } from "@electric-sql/pglite";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import {
  categoryProgress,
  EvaluationError,
  loadEvaluationContext,
  reopenEvaluation,
  saveEvaluation,
  setCampaignStatus,
  setSpecificCriterion,
  type Actor,
} from "@/lib/evaluation-service";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { categories, evaluationRevisions, evaluations, juryAssignments, nominations, notifications, users } = schema;
const meta = { ip: null };

let superAdmin: Actor;
let juryA: Actor;
let juryB: Actor;
let outsider: Actor; // juré non affecté à la catégorie testée
let campaignId: string;
let category: { id: string; number: number };
let nominationIds: string[];

const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 }; // = 73 en famille Influence (catégorie 06) : 25×0,8 + 10×0,6 + 15×1 + 20×0,4 + 30×0,8

async function makeUser(role: schema.UserRole, email: string): Promise<Actor> {
  const [u] = await db.insert(users).values({ email, name: email, role, status: "active" }).returning();
  return { id: u.id, role };
}

const draft = (actor: Actor, nominationId: string, scores: Record<string, unknown>) =>
  saveEvaluation(db, actor, { nominationId, scores, comment: null, mode: "draft" }, meta);
const submit = (actor: Actor, nominationId: string, scores: Record<string, unknown> = FULL) =>
  saveEvaluation(db, actor, { nominationId, scores, comment: "RAS", mode: "submit" }, meta);

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  campaignId = campaign.id;

  superAdmin = await makeUser("super_admin", "sa@example.org");
  juryA = await makeUser("juror", "a@example.org");
  juryB = await makeUser("juror", "b@example.org");
  outsider = await makeUser("juror", "c@example.org");

  // Catégorie 06 : deux nominations, idéale pour tester la complétion.
  const [cat] = await db.select().from(categories).where(eq(categories.number, 6));
  category = { id: cat.id, number: cat.number };
  nominationIds = (
    await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, cat.id)).orderBy(asc(nominations.position))
  ).map((n) => n.id);
  await db.insert(juryAssignments).values([
    { userId: juryA.id, categoryId: cat.id },
    { userId: juryB.id, categoryId: cat.id },
  ]);
}, 60_000);

const rejects = async (p: Promise<unknown>, message: RegExp) => {
  await expect(p).rejects.toBeInstanceOf(EvaluationError);
  await expect(p).rejects.toThrow(message);
};

describe("conditions d'ouverture", () => {
  it("refuse la saisie tant que la campagne n'est pas ouverte", async () => {
    await rejects(draft(juryA, nominationIds[0], { impact: 4 }), /pas ouverte/);
  });

  it("sans intitulé précisé, la catégorie reste notable avec la définition générale de la note (§ III)", async () => {
    await setCampaignStatus(db, superAdmin, campaignId, "open", meta);
    const ctx = await loadEvaluationContext(db, juryA, category.number, nominationIds[0]);
    expect(ctx?.access).toEqual({ canEvaluate: true });
    const specific = ctx!.criteria.find((c) => c.code === "specific")!;
    expect(specific).toMatchObject({ label: "Critère spécifique à la catégorie", weight: 30 });
    expect(specific.description).toContain("« Femme artiste africaine chanteuse digitale de l'année »");
    expect(specific.description).toContain("exigences particulières de sa discipline");
    await expect(draft(juryA, nominationIds[0], { impact: 4 })).resolves.toMatchObject({ status: "draft" });
  });

  it("reprend les exemples de critères spécifiques de la note explicative", async () => {
    const byNumber = async (n: number) => (await db.select().from(categories).where(eq(categories.number, n)))[0].specificCriterionLabel;
    expect(await byNumber(14)).toBe("Niveau d'innovation technologique");
    expect(await byNumber(17)).toBe("Leadership entrepreneurial digital");
    expect(await byNumber(23)).toBe("Qualité de la transformation numérique menée");
    expect(await byNumber(6)).toBeNull();
  });

  it("seul un Super Admin définit le critère spécifique", async () => {
    await rejects(
      setSpecificCriterion(db, juryA, category.id, { label: "Qualité vocale", description: null }, meta),
      /Accès refusé/,
    );
    await setSpecificCriterion(db, superAdmin, category.id, { label: "Qualité artistique et vocale", description: "Test" }, meta);
  });

  it("refuse une transition de campagne non prévue", async () => {
    await rejects(setCampaignStatus(db, superAdmin, campaignId, "results_published", meta), /pas autorisé/);
  });
});

describe("saisie et calcul", () => {
  it("enregistre un brouillon partiel sans total officiel", async () => {
    const r = await draft(juryA, nominationIds[0], { impact: 4, specific: 5 });
    expect(r).toMatchObject({ status: "draft", complete: false, total: 50 });
    const [ev] = await db.select().from(evaluations).where(eq(evaluations.jurorId, juryA.id));
    expect(ev.totalScore).toBeNull();
  });

  it("refuse une note hors échelle", async () => {
    await rejects(draft(juryA, nominationIds[0], { impact: 6 }), /entier de 1 à 5/);
    await rejects(draft(juryA, nominationIds[0], { impact: "2.5" }), /entier de 1 à 5/);
  });

  it("refuse la soumission d'une évaluation incomplète", async () => {
    await rejects(submit(juryA, nominationIds[0], { impact: 4 }), /cinq critères/);
  });

  it("soumet avec le total officiel calculé par le serveur", async () => {
    const r = await submit(juryA, nominationIds[0]);
    expect(r).toMatchObject({ status: "submitted", total: 73 });
    const [ev] = await db.select().from(evaluations).where(eq(evaluations.jurorId, juryA.id));
    expect(ev.totalScore).toBe(73);
    expect(ev.submittedAt).toBeInstanceOf(Date);
  });

  it("une double soumission ne crée pas deux évaluations et ne modifie rien", async () => {
    const r = await submit(juryA, nominationIds[0], { ...FULL, impact: 5 });
    expect(r.alreadySubmitted).toBe(true);
    const rows = await db.select().from(evaluations).where(eq(evaluations.jurorId, juryA.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].totalScore).toBe(73);
  });

  it("des soumissions simultanées ne créent qu'une évaluation", async () => {
    const results = await Promise.allSettled([submit(juryB, nominationIds[0]), submit(juryB, nominationIds[0])]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    const rows = await db
      .select()
      .from(evaluations)
      .where(and(eq(evaluations.jurorId, juryB.id), eq(evaluations.nominationId, nominationIds[0])));
    expect(rows).toHaveLength(1);
  });

  it("une évaluation soumise est verrouillée", async () => {
    await rejects(draft(juryA, nominationIds[0], { impact: 1 }), /verrouillée/);
  });
});

describe("confidentialité et périmètre", () => {
  it("le juré A ne voit que sa propre évaluation", async () => {
    const ctxA = await loadEvaluationContext(db, juryA, category.number, nominationIds[0]);
    expect(ctxA?.scores).toEqual(FULL);
    const ctxB = await loadEvaluationContext(db, juryB, category.number, nominationIds[1]);
    expect(ctxB?.evaluation).toBeNull();
    expect(ctxB?.scores).toEqual({});
  });

  it("un administrateur voit la fiche mais aucune note", async () => {
    const ctx = await loadEvaluationContext(db, superAdmin, category.number, nominationIds[0]);
    expect(ctx?.nominee.displayName).toBeTruthy();
    expect(ctx?.evaluation).toBeNull();
    expect(ctx?.scores).toEqual({});
    expect(ctx?.access).toEqual({ canEvaluate: false, reason: "not_juror" });
  });

  it("un juré non affecté ne voit pas la nomination et ne peut pas la noter", async () => {
    expect(await loadEvaluationContext(db, outsider, category.number, nominationIds[0])).toBeNull();
    await rejects(submit(outsider, nominationIds[0]), /introuvable/);
  });

  it("un numéro de catégorie incohérent avec la nomination ne révèle rien", async () => {
    expect(await loadEvaluationContext(db, juryA, 7, nominationIds[0])).toBeNull();
  });

  it("un Super Admin ne peut pas saisir de notes", async () => {
    await rejects(submit(superAdmin, nominationIds[0]), /membres du jury/);
  });
});

describe("progression et notifications", () => {
  it("la catégorie n'est terminée qu'avec toutes les évaluations attendues", async () => {
    expect(await categoryProgress(db, category.id)).toEqual({ expected: 4, submitted: 2 });
    // Notes différentes de la première nominée : sinon une justification serait exigée.
    await submit(juryA, nominationIds[1], { impact: 3, innovation: 3, professionalism: 4, leadership: 2, specific: 3 });
    const last = await submit(juryB, nominationIds[1], { impact: 3, innovation: 3, professionalism: 4, leadership: 2, specific: 3 });
    expect(last.categoryCompleted).toBe(true);
    expect(await categoryProgress(db, category.id)).toEqual({ expected: 4, submitted: 4 });
  });

  it("l'annonce de complétion ne contient aucune note", async () => {
    const rows = await db.select().from(notifications).where(eq(notifications.type, "category.completed"));
    expect(rows.length).toBeGreaterThan(0);
    for (const n of rows) expect(`${n.title} ${n.body}`).not.toMatch(/\b(73|100)\b|points/);
  });

  it("le critère spécifique est figé après une soumission", async () => {
    await rejects(
      setSpecificCriterion(db, superAdmin, category.id, { label: "Autre intitulé", description: null }, meta),
      /figé/,
    );
  });
});

describe("réouverture contrôlée", () => {
  let evaluationId: string;

  it("exige un Super Admin et un motif explicite", async () => {
    const [ev] = await db
      .select()
      .from(evaluations)
      .where(and(eq(evaluations.jurorId, juryA.id), eq(evaluations.nominationId, nominationIds[0])));
    evaluationId = ev.id;
    await rejects(reopenEvaluation(db, juryA, evaluationId, "Erreur de saisie signalée", meta), /Super Admin/);
    await rejects(reopenEvaluation(db, superAdmin, evaluationId, "court", meta), /motif/);
  });

  it("conserve l'ancienne version puis permet la correction et la resoumission", async () => {
    await reopenEvaluation(db, superAdmin, evaluationId, "Erreur de saisie signalée par le juré", meta);
    const [rev] = await db.select().from(evaluationRevisions).where(eq(evaluationRevisions.evaluationId, evaluationId));
    expect(rev.snapshot).toMatchObject({ status: "submitted", totalScore: 73 });

    await draft(juryA, nominationIds[0], { ...FULL, impact: 5 });
    const r = await submit(juryA, nominationIds[0], { ...FULL, impact: 5 });
    expect(r).toMatchObject({ status: "resubmitted", total: 78 });
  });
});

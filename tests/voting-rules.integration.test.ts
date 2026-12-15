/**
 * Règles de sérieux du vote : dossier ouvert avant de soumettre, une catégorie à la fois,
 * justification des mêmes notes partout (validée ou refusée par la direction du jury).
 */
import { PGlite } from "@electric-sql/pglite";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { DossierError, FICHE_TARGET, openDossierTarget } from "@/lib/dossier-service";
import {
  EvaluationError,
  JustificationRequiredError,
  saveEvaluation,
  setCampaignStatus,
  setSpecificCriterion,
  type Actor,
} from "@/lib/evaluation-service";
import { JustificationError, listJustifications, reviewJustification } from "@/lib/justification-service";
import { importReferential } from "@/lib/referential";
import { computeResults } from "@/lib/results-service";
import { unfinishedCategories } from "@/lib/voting-rules";

const db = drizzle(new PGlite(), { schema });
const { campaigns, categories, evaluations, juryAssignments, nominationDocuments, nominationDossiers, nominations, notifications, users } = schema;
const meta = { ip: null };
const SAME = { impact: 4, innovation: 4, professionalism: 3, leadership: 4, specific: 5 };
const OTHER = { impact: 2, innovation: 3, professionalism: 3, leadership: 2, specific: 3 };
const JUSTIFICATION = "Les trois dossiers sont d'un niveau strictement équivalent sur chaque critère.";

let superAdmin: Actor;
let president: Actor;
let honorary: Actor;
let juror: Actor;
let juror2: Actor;
let campaignId: string;
let cat6: { id: string; ids: string[] }; // 2 nominations
let cat2: { id: string; ids: string[] }; // 3 nominations
let cat3: { id: string; ids: string[] };
let docId: string;

async function makeUser(role: schema.UserRole, email: string): Promise<Actor> {
  const [u] = await db.insert(users).values({ email, name: email, role, status: "active" }).returning();
  return { id: u.id, role };
}

async function categoryOf(number: number) {
  const [c] = await db.select().from(categories).where(eq(categories.number, number));
  const rows = await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c.id)).orderBy(asc(nominations.position));
  return { id: c.id, ids: rows.map((r) => r.id) };
}

const submit = (a: Actor, nominationId: string, scores: Record<string, number>, justification?: string) =>
  saveEvaluation(db, a, { nominationId, scores, comment: null, mode: "submit", justification }, meta);
const draft = (a: Actor, nominationId: string) => saveEvaluation(db, a, { nominationId, scores: { impact: 3 }, comment: null, mode: "draft" }, meta);

async function statusOf(a: Actor, nominationId: string) {
  const [e] = await db
    .select({ status: evaluations.status })
    .from(evaluations)
    .where(and(eq(evaluations.jurorId, a.id), eq(evaluations.nominationId, nominationId)));
  return e?.status ?? null;
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  campaignId = campaign.id;
  superAdmin = await makeUser("super_admin", "sa@example.org");
  president = await makeUser("jury_president", "pres@example.org");
  honorary = await makeUser("jury_honorary_president", "hon@example.org");
  juror = await makeUser("juror", "a@example.org");
  juror2 = await makeUser("juror", "b@example.org");
  cat6 = await categoryOf(6);
  cat2 = await categoryOf(2);
  cat3 = await categoryOf(3);
  for (const j of [juror, juror2, president]) {
    await db.insert(juryAssignments).values([cat6, cat2, cat3].map((c) => ({ userId: j.id, categoryId: c.id })));
  }
  await setCampaignStatus(db, superAdmin, campaign.id, "open", meta);
  for (const c of [cat6, cat2, cat3]) await setSpecificCriterion(db, superAdmin, c.id, { label: "Critère test", description: null }, meta);

  // Première nominée de la catégorie 6 : une fiche technique et une pièce à ouvrir.
  await db.insert(nominationDossiers).values({ nominationId: cat6.ids[0], ficheDocId: "fiche-doc-0123456789" });
  const [doc] = await db
    .insert(nominationDocuments)
    .values({ nominationId: cat6.ids[0], kind: "cv", name: "CV", source: "drive", driveFileId: "cv-file-0123456789", position: 1 })
    .returning();
  docId = doc.id;
}, 60_000);

describe("dossier ouvert avant de soumettre", () => {
  it("refuse la soumission tant que la fiche et chaque pièce ne sont pas ouvertes", async () => {
    await expect(submit(juror, cat6.ids[0], OTHER)).rejects.toThrow(/Fiche technique complète.*CV|2 éléments/);
    await openDossierTarget(db, juror, cat6.ids[0], FICHE_TARGET);
    await expect(submit(juror, cat6.ids[0], OTHER)).rejects.toThrow(/« CV »/);
  });

  it("autorise le brouillon en attendant", async () => {
    await expect(draft(juror, cat6.ids[0])).resolves.toMatchObject({ status: "draft" });
  });

  it("accepte la soumission une fois tout le dossier ouvert", async () => {
    await openDossierTarget(db, juror, cat6.ids[0], docId);
    await expect(submit(juror, cat6.ids[0], OTHER)).resolves.toMatchObject({ status: "submitted" });
  });
});

describe("une catégorie à la fois", () => {
  it("bloque une autre catégorie tant que celle qui est commencée n'est pas terminée", async () => {
    expect((await unfinishedCategories(db, juror.id)).map((c) => c.id)).toEqual([cat6.id]);
    await expect(draft(juror, cat2.ids[0])).rejects.toThrow(/Terminez d'abord la catégorie 06/);
    await expect(openDossierTarget(db, juror, cat6.ids[0], FICHE_TARGET)).resolves.toBeTruthy();
  });

  it("empêche un juré d'ouvrir les pièces d'une catégorie verrouillée", async () => {
    await db.insert(nominationDossiers).values({ nominationId: cat2.ids[0], ficheDocId: "fiche-doc-cat2-0123456789" });
    await expect(openDossierTarget(db, juror, cat2.ids[0], FICHE_TARGET)).rejects.toBeInstanceOf(DossierError);
  });

  it("ouvre les autres catégories une fois la catégorie terminée", async () => {
    await submit(juror, cat6.ids[1], SAME);
    expect(await unfinishedCategories(db, juror.id)).toEqual([]);
    await expect(openDossierTarget(db, juror, cat2.ids[0], FICHE_TARGET)).resolves.toBeTruthy();
    await expect(draft(juror, cat2.ids[1])).resolves.toMatchObject({ status: "draft" });
  });
});

describe("mêmes notes à toutes les nominées", () => {
  it("demande une justification à la dernière soumission, sans rien enregistrer", async () => {
    await submit(juror, cat2.ids[0], SAME);
    await submit(juror, cat2.ids[1], SAME);
    const attempt = submit(juror, cat2.ids[2], SAME);
    await expect(attempt).rejects.toBeInstanceOf(JustificationRequiredError);
    await expect(submit(juror, cat2.ids[2], SAME, "trop court")).rejects.toBeInstanceOf(JustificationRequiredError);
    expect(await statusOf(juror, cat2.ids[2])).toBeNull();
  });

  it("ne demande rien si une note diffère", async () => {
    await submit(juror2, cat6.ids[0], SAME).catch(() => null); // dossier non ouvert : refusé
    await openDossierTarget(db, juror2, cat6.ids[0], FICHE_TARGET);
    await openDossierTarget(db, juror2, cat6.ids[0], docId);
    await submit(juror2, cat6.ids[0], SAME);
    await expect(submit(juror2, cat6.ids[1], OTHER)).resolves.toMatchObject({ justificationPending: false });
  });

  it("enregistre la justification et écarte les votes des résultats en attendant", async () => {
    const r = await submit(juror, cat2.ids[2], SAME, JUSTIFICATION);
    expect(r).toMatchObject({ status: "submitted", justificationPending: true });
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
    const results = await computeResults(db, campaign);
    const two = results.find((c) => c.number === 2)!;
    expect(two.nominations.every((n) => n.submitted === 0)).toBe(true);
    // La direction est prévenue.
    const notes = await db.select().from(notifications).where(eq(notifications.type, "justification.submitted"));
    expect(new Set(notes.map((n) => n.userId))).toEqual(new Set([superAdmin.id, president.id, honorary.id]));
  });

  it("est réservée aux Super Admins et aux présidentes", async () => {
    await expect(listJustifications(db, juror2)).rejects.toBeInstanceOf(JustificationError);
    const list = await listJustifications(db, president);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ status: "pending", canReview: true, nominationCount: 3, scores: SAME });
  });

  it("acceptée, les votes comptent", async () => {
    const [j] = await listJustifications(db, president);
    await reviewJustification(db, president, { id: j.id, decision: "approved", note: null }, meta);
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
    const two = (await computeResults(db, campaign)).find((c) => c.number === 2)!;
    expect(two.nominations.every((n) => n.submitted === 1)).toBe(true);
    await expect(reviewJustification(db, president, { id: j.id, decision: "rejected", note: "Déjà traitée ici" }, meta)).rejects.toThrow(
      /déjà été traitée/,
    );
  });

  it("refusée, les notes de la catégorie sont rouvertes et le membre prévenu", async () => {
    // La présidente vote elle aussi : mêmes notes dans la catégorie 6.
    await openDossierTarget(db, president, cat6.ids[0], FICHE_TARGET);
    await openDossierTarget(db, president, cat6.ids[0], docId);
    await submit(president, cat6.ids[0], SAME);
    await submit(president, cat6.ids[1], SAME, JUSTIFICATION);
    const pending = (await listJustifications(db, president)).find((j) => j.status === "pending")!;
    // Personne ne statue sur sa propre justification.
    expect(pending.canReview).toBe(false);
    await expect(reviewJustification(db, president, { id: pending.id, decision: "approved", note: null }, meta)).rejects.toThrow(/propre/);
    // Un refus doit être expliqué.
    await expect(reviewJustification(db, superAdmin, { id: pending.id, decision: "rejected", note: "non" }, meta)).rejects.toThrow(/10 caractères/);

    const { reopened } = await reviewJustification(
      db,
      superAdmin,
      { id: pending.id, decision: "rejected", note: "Les deux dossiers sont très différents, revoyez vos notes." },
      meta,
    );
    expect(reopened).toBe(2);
    expect(await statusOf(president, cat6.ids[0])).toBe("reopened");
    expect(await statusOf(president, cat6.ids[1])).toBe("reopened");
    const [note] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.userId, president.id), eq(notifications.type, "justification.rejected")));
    expect(note.body).toMatch(/très différents/);
    // La catégorie redevient « en cours » : elle doit être terminée avant toute autre.
    expect((await unfinishedCategories(db, president.id)).map((c) => c.id)).toEqual([cat6.id]);
  });

  it("une correction avec des notes différentes ne demande plus de justification", async () => {
    await submit(president, cat6.ids[0], OTHER);
    await expect(submit(president, cat6.ids[1], SAME)).resolves.toMatchObject({ status: "resubmitted", justificationPending: false });
  });

  it("refuse une évaluation sans les cinq notes, quoi qu'il arrive", async () => {
    await expect(submit(juror2, cat3.ids[0], { impact: 3 })).rejects.toBeInstanceOf(EvaluationError);
  });
});

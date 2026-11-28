/**
 * Dépouillement : consolidation, quorum, égalités, validation figée, publication et confidentialité.
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { saveEvaluation, setCampaignStatus, setSpecificCriterion, type Actor } from "@/lib/evaluation-service";
import { declareRecusal } from "@/lib/recusal-service";
import { importReferential } from "@/lib/referential";
import {
  computeResults,
  getCounting,
  getNominationCounting,
  getPublishedResults,
  publishResults,
  ResultsError,
  revokeValidation,
  setQuorum,
  validateResults,
} from "@/lib/results-service";

const db = drizzle(new PGlite(), { schema });
const { campaignResults, campaigns, categories, juryAssignments, nominations, users } = schema;
const meta = { ip: null };

let sa: Actor;
let admin: Actor;
let j1: Actor;
let j2: Actor;
let j3: Actor;
let campaignId: string;
let c4: string[]; // catégorie 04 : 3 nominations
let c6: string[]; // catégorie 06 : 2 nominations

const all = (n: number) => ({ impact: n, innovation: n, professionalism: n, leadership: n, specific: n });

async function makeUser(role: schema.UserRole, email: string): Promise<Actor> {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status: "active" }).returning();
  return { id: u.id, role };
}
async function ids(number: number) {
  const [c] = await db.select().from(categories).where(eq(categories.number, number));
  const rows = await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c.id)).orderBy(asc(nominations.position));
  return { categoryId: c.id, ids: rows.map((r) => r.id) };
}
const submit = (a: Actor, nominationId: string, scores: Record<string, number>) =>
  saveEvaluation(db, a, { nominationId, scores, comment: "RAS", mode: "submit" }, meta);

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  campaignId = campaign.id;
  sa = await makeUser("super_admin", "sa@example.org");
  admin = await makeUser("admin", "admin@example.org");
  j1 = await makeUser("juror", "j1@example.org");
  j2 = await makeUser("juror", "j2@example.org");
  j3 = await makeUser("juror", "j3@example.org");

  const cat4 = await ids(4);
  const cat6 = await ids(6);
  c4 = cat4.ids;
  c6 = cat6.ids;
  for (const j of [j1, j2, j3]) {
    await db.insert(juryAssignments).values([
      { userId: j.id, categoryId: cat4.categoryId },
      { userId: j.id, categoryId: cat6.categoryId },
    ]);
  }
  await setCampaignStatus(db, sa, campaign.id, "open", meta);
  await setSpecificCriterion(db, sa, cat4.categoryId, { label: "Accompagnement", description: null }, meta);
  await setSpecificCriterion(db, sa, cat6.categoryId, { label: "Voix", description: null }, meta);

  // Catégorie 04 : A = (100 + 80 + 60)/3 = 80 ; B = (80 + 80 + 80)/3 = 80 → ex æquo ; C = 3 notes de 2 → 40.
  await submit(j1, c4[0], all(5));
  await submit(j2, c4[0], all(4));
  await submit(j3, c4[0], all(3));
  for (const j of [j1, j2, j3]) await submit(j, c4[1], all(4));
  for (const j of [j1, j2, j3]) await submit(j, c4[2], all(2));
  // Catégorie 06 : nomination 1 notée par j1 seulement ; j2 récusé(e) sur la nomination 2, notée par j1 et j3.
  await submit(j1, c6[0], all(5));
  await declareRecusal(db, j2, { nominationId: c6[1], reason: "Lien familial" }, meta);
  await submit(j1, c6[1], all(3));
  await submit(j3, c6[1], all(4));
}, 90_000);

describe("accès au dépouillement", () => {
  it("est fermé tant que le dépouillement n'est pas autorisé", async () => {
    const r = await getCounting(db, sa);
    expect(r && r.allowed).toBe(false);
    await expect(getNominationCounting(db, sa, c4[0])).rejects.toThrow(/pas autorisé/);
  });

  it("est réservé au Super Admin", async () => {
    await expect(getCounting(db, admin)).rejects.toBeInstanceOf(ResultsError);
    await expect(getCounting(db, j1)).rejects.toBeInstanceOf(ResultsError);
  });

  it("une fois autorisé, la notation ne peut plus être rouverte", async () => {
    await setCampaignStatus(db, sa, campaignId, "closed", meta);
    await setCampaignStatus(db, sa, campaignId, "counting_authorized", meta);
    await expect(setCampaignStatus(db, sa, campaignId, "open", meta)).rejects.toThrow(/pas autorisé/);
  });
});

describe("consolidation", () => {
  it("calcule la moyenne des totaux et signale les égalités sans les trancher", async () => {
    const r = await getCounting(db, sa);
    if (!r || !r.allowed) throw new Error("dépouillement attendu");
    const cat = r.results.find((c) => c.number === 4)!;
    const [first, second, third] = cat.nominations;
    expect([first.average, second.average, third.average]).toEqual([80, 80, 40]);
    expect([first.rank, second.rank, third.rank]).toEqual([1, 1, 3]);
    expect(first.tied && second.tied && !third.tied).toBe(true);
    expect(cat.hasTie).toBe(true);
    // Aide au départage : moyenne du critère spécifique (30 % → 24 points pour une note moyenne de 4).
    expect(first.criterionAverages.specific).toBe(24);
  });

  it("par défaut, exige toutes les évaluations attendues (récusations exclues)", async () => {
    const r = await getCounting(db, sa);
    if (!r || !r.allowed) throw new Error();
    const cat = r.results.find((c) => c.number === 6)!;
    const n1 = cat.nominations.find((n) => n.nominationId === c6[0])!;
    const n2 = cat.nominations.find((n) => n.nominationId === c6[1])!;
    expect(n1).toMatchObject({ submitted: 1, expected: 3, quorumMet: false, rank: null });
    expect(n2).toMatchObject({ submitted: 2, expected: 2, quorumMet: true, rank: 1, average: 70 });
  });

  it("un quorum explicite change le classement", async () => {
    await setQuorum(db, sa, 1, meta);
    const r = await getCounting(db, sa);
    if (!r || !r.allowed) throw new Error();
    const cat = r.results.find((c) => c.number === 6)!;
    expect(cat.nominations.map((n) => [n.average, n.rank])).toEqual([
      [100, 1],
      [70, 2],
    ]);
    await setQuorum(db, sa, null, meta);
    await expect(setQuorum(db, sa, 0, meta)).rejects.toThrow(/quorum/);
  });

  it("le détail d'une nomination montre les notes de chaque juré au seul Super Admin", async () => {
    const d = await getNominationCounting(db, sa, c4[0]);
    expect(d?.evaluations.map((e) => e.total).sort()).toEqual([100, 60, 80].sort());
    expect(d?.evaluations[0].scores.impact).toBeDefined();
    await expect(getNominationCounting(db, admin, c4[0])).rejects.toBeInstanceOf(ResultsError);
  });
});

describe("validation et publication", () => {
  it("les jurés ne voient rien avant la publication", async () => {
    expect((await getPublishedResults(db, j1)).published).toBe(false);
  });

  it("la validation fige les résultats avec une empreinte vérifiable", async () => {
    const { fingerprint } = await validateResults(db, sa, meta);
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    const r = await getCounting(db, sa);
    if (!r || !r.allowed) throw new Error();
    expect(r.integrity).toBe(true);
    const frozen = await db.select().from(campaignResults);
    expect(frozen.length).toBe(139);
    await expect(setQuorum(db, sa, 2, meta)).rejects.toThrow(/validés/);
  });

  it("toute altération ultérieure est détectée par l'empreinte", async () => {
    const [c] = await db.select().from(campaigns);
    const results = await computeResults(db, { ...c, quorum: 1 });
    const { fingerprintOf } = await import("@/lib/results-service");
    expect(fingerprintOf({ id: c.id, quorum: 1 }, results)).not.toBe(c.resultsFingerprint);
  });

  it("l'annulation de la validation exige un motif et libère les résultats", async () => {
    await expect(revokeValidation(db, sa, "court", meta)).rejects.toThrow(/motif/);
    await revokeValidation(db, sa, "Vérification d'une égalité en catégorie 04", meta);
    expect(await db.select().from(campaignResults)).toHaveLength(0);
    await validateResults(db, sa, meta);
  });

  it("la publication montre les classements à tous, sans aucune note individuelle", async () => {
    await expect(publishResults(db, admin, meta)).rejects.toBeInstanceOf(ResultsError);
    await publishResults(db, sa, meta);
    const pub = await getPublishedResults(db, j2);
    if (!pub.published) throw new Error("publication attendue");
    const cat4 = pub.categories.find((c) => c.number === 4)!;
    expect(cat4.entries.map((e) => [e.rank, e.average, e.tied])).toEqual([
      [1, 80, true],
      [1, 80, true],
      [3, 40, false],
    ]);
    const json = JSON.stringify(pub);
    expect(json).not.toMatch(/"(score|scores|weighted|weightedScore|totalScore|comment|juror)"/);
  });

  it("des résultats publiés ne peuvent plus être annulés", async () => {
    await expect(revokeValidation(db, sa, "Tentative après publication", meta)).rejects.toThrow(/Aucune validation/);
    await expect(validateResults(db, sa, meta)).rejects.toBeInstanceOf(ResultsError);
  });
});

describe("procès-verbal", () => {
  it("contient la méthode, l'empreinte et le classement, et refuse les non-Super Admin", async () => {
    const { exportResultsCsv } = await import("@/lib/results-service");
    const csv = await exportResultsCsv(db, sa, meta);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("Moyenne des notes finales");
    const [c] = await db.select().from(campaigns);
    expect(csv).toContain(c.resultsFingerprint!);
    expect(csv).toMatch(/"04";"Incubateur africain digital de l'année";"1";"[^"]+";"80,00";"3";"3";"Ex æquo"/);
    await expect(exportResultsCsv(db, admin, meta)).rejects.toBeInstanceOf(ResultsError);
  });
});

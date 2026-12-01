/**
 * Durcissements issus de l'audit : réouverture de sa propre évaluation, affectations, pièces et affiches figées,
 * classement provisoire d'une catégorie où l'on est récusé partout, empreinte des résultats.
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { addDocumentLink, DocumentError } from "@/lib/document-admin-service";
import { reopenEvaluation, saveEvaluation, setCampaignStatus, type Actor } from "@/lib/evaluation-service";
import { removePoster, PosterError } from "@/lib/poster-service";
import { declareRecusal } from "@/lib/recusal-service";
import { importReferential } from "@/lib/referential";
import { computeResults, fingerprintOf } from "@/lib/results-service";
import { AssignmentError, setCategoryAssignments } from "@/lib/tracking-service";
import { getTrends } from "@/lib/trends-service";

const db = drizzle(new PGlite(), { schema });
const { campaigns, categories, juryAssignments, nominations, users } = schema;
const meta = { ip: null };
const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 };

let sa: Actor;
let president: Actor;
let juror: Actor;
let campaignId: string;
let cat6: { id: string; noms: string[] };
let cat9: { id: string; noms: string[] };

const makeUser = async (role: schema.UserRole, email: string): Promise<Actor> => {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status: "active" }).returning();
  return { id: u.id, role };
};
const categoryOf = async (number: number) => {
  const [c] = await db.select().from(categories).where(eq(categories.number, number));
  const noms = (await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c.id)).orderBy(asc(nominations.position))).map((n) => n.id);
  return { id: c.id, noms };
};

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  campaignId = campaign.id;
  sa = await makeUser("super_admin", "sa@example.org");
  president = await makeUser("jury_president", "pres@example.org");
  juror = await makeUser("juror", "jure@example.org");
  cat6 = await categoryOf(6);
  cat9 = await categoryOf(9);
  await db.insert(juryAssignments).values([
    { userId: president.id, categoryId: cat6.id },
    { userId: juror.id, categoryId: cat9.id },
  ]);
  await setCampaignStatus(db, sa, campaignId, "open", meta);
}, 60_000);

describe("durcissements", () => {
  it("une présidente ne rouvre pas sa propre évaluation", async () => {
    const r = await saveEvaluation(db, president, { nominationId: cat6.noms[0], scores: FULL, comment: null, mode: "submit" }, meta);
    const evaluationId = (r as { evaluationId?: string }).evaluationId
      ?? (await db.select().from(schema.evaluations).where(eq(schema.evaluations.jurorId, president.id)))[0].id;
    await expect(reopenEvaluation(db, president, evaluationId, "Correction demandée par la présidente", meta)).rejects.toThrow(/propre évaluation/);
    await reopenEvaluation(db, sa, evaluationId, "Correction demandée par la présidente", meta);
  });

  it("un juré récusé sur toute une catégorie n'en voit pas le classement provisoire", async () => {
    for (const nominationId of cat9.noms) {
      await declareRecusal(db, juror, { nominationId, reason: "Lien familial avec la nominée" }, meta);
    }
    const t = await getTrends(db, juror);
    expect(t.categories.map((c) => c.number)).not.toContain(9);
  });

  it("l'empreinte des résultats change si un nom change", async () => {
    const [c] = await db.select().from(campaigns);
    const results = await computeResults(db, c);
    const renamed = results.map((cat) => ({ ...cat, nominations: cat.nominations.map((n, i) => (i === 0 ? { ...n, nomineeName: "Autre" } : n)) }));
    expect(fingerprintOf(c, renamed)).not.toBe(fingerprintOf(c, results));
    // L'ancienne empreinte (sans les noms) ne voit pas la différence : elle n'est gardée que pour les validations passées.
    expect(fingerprintOf(c, renamed, 1)).toBe(fingerprintOf(c, results, 1));
  });

  it("après le début du dépouillement, affectations, pièces et affiches ne bougent plus", async () => {
    await db.update(campaigns).set({ status: "counting_authorized" });
    await expect(setCategoryAssignments(db, sa, cat6.id, [president.id, juror.id], meta)).rejects.toBeInstanceOf(AssignmentError);

    await db.update(campaigns).set({ status: "results_validated" });
    await expect(addDocumentLink(db, sa, cat6.noms[0], { name: "Article", kind: "other", url: "https://example.org/a" }, meta)).rejects.toBeInstanceOf(DocumentError);
    await expect(removePoster(db, sa, cat6.noms[0], meta)).rejects.toBeInstanceOf(PosterError);
    await db.update(campaigns).set({ status: "open" });
    await addDocumentLink(db, sa, cat6.noms[0], { name: "Article", kind: "other", url: "https://example.org/a" }, meta);
  });
});

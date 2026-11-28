/**
 * Intégration base de données sur PGlite (PostgreSQL en mémoire) :
 * applique les vraies migrations du dossier drizzle/ et vérifie les contraintes métier.
 */
import { PGlite } from "@electric-sql/pglite";
import { count, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { importReferential } from "@/lib/referential";

const client = new PGlite();
const db = drizzle(client, { schema });
const { auditLogs, categories, evaluationScores, evaluations, nominations, nominees, users, campaigns } = schema;

let campaignId: string;
let jurorId: string;
let nominationId: string;

/** Exécute une requête censée échouer et renvoie le message d'erreur PostgreSQL (cause incluse). */
async function pgError(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (e) {
    const err = e as { message?: string; cause?: { message?: string } };
    return `${err.message ?? ""} ${err.cause?.message ?? ""}`;
  }
  throw new Error("La requête aurait dû échouer.");
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  campaignId = campaign.id;
  const [juror] = await db
    .insert(users)
    .values({ email: "jure@example.org", name: "Juré Test", role: "juror", status: "active" })
    .returning();
  jurorId = juror.id;
  const [n] = await db.select({ id: nominations.id }).from(nominations).limit(1);
  nominationId = n.id;
}, 60_000);

describe("import du référentiel", () => {
  it("crée 23 catégories, 139 nominations et 129 nominé(e)s distinct(e)s", async () => {
    const [[c], [n], [p]] = await Promise.all([
      db.select({ n: count() }).from(categories),
      db.select({ n: count() }).from(nominations),
      db.select({ n: count() }).from(nominees),
    ]);
    expect([c.n, n.n, p.n]).toEqual([23, 139, 129]);
  });

  it("est idempotent : un second import ne crée rien", async () => {
    const { createdNominations } = await importReferential(db);
    expect(createdNominations).toBe(0);
    const [n] = await db.select({ n: count() }).from(nominations);
    expect(n.n).toBe(139);
  });

  it("fige la matrice avec la campagne (total 100)", async () => {
    const rows = await db.execute(sql`select sum(weight)::int as total from campaign_criteria where campaign_id = ${campaignId}`);
    expect(rows.rows[0]).toEqual({ total: 100 });
  });

  it("rattache Sarra MESSAN à trois catégories via une seule fiche", async () => {
    const rows = await db
      .select({ number: categories.number })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .innerJoin(categories, eq(categories.id, nominations.categoryId))
      .where(eq(nominees.displayName, "Sarra MESSAN"))
      .orderBy(categories.number);
    expect(rows.map((r) => r.number)).toEqual([7, 11, 21]);
  });
});

describe("contraintes de la base", () => {
  it("l'e-mail est unique sans tenir compte de la casse", async () => {
    const msg = await pgError(() =>
      db.insert(users).values({ email: "JURE@example.org", name: "Doublon", role: "juror" }),
    );
    expect(msg).toMatch(/users_email_unique/);
  });

  it("une note hors de l'échelle 1–5 est refusée", async () => {
    const [ev] = await db.insert(evaluations).values({ campaignId, nominationId, jurorId }).returning();
    const msg = await pgError(() =>
      db.insert(evaluationScores).values({ evaluationId: ev.id, criterionCode: "impact", score: 6, weightedScore: 30 }),
    );
    expect(msg).toMatch(/evaluation_scores_range/);
  });

  it("un juré ne peut pas avoir deux évaluations pour la même nomination", async () => {
    const msg = await pgError(() => db.insert(evaluations).values({ campaignId, nominationId, jurorId }));
    expect(msg).toMatch(/evaluations_juror_nomination_unique/);
  });

  it("une évaluation « soumise » exige un total et un horodatage", async () => {
    const msg = await pgError(() =>
      db.update(evaluations).set({ status: "submitted" }).where(eq(evaluations.jurorId, jurorId)),
    );
    expect(msg).toMatch(/evaluations_submitted_consistency/);
  });

  it("un total hors de 20–100 est refusé", async () => {
    const msg = await pgError(() =>
      db
        .update(evaluations)
        .set({ status: "submitted", submittedAt: new Date(), totalScore: 120 })
        .where(eq(evaluations.jurorId, jurorId)),
    );
    expect(msg).toMatch(/evaluations_total_range/);
  });

  it("une soumission cohérente est acceptée", async () => {
    await db
      .update(evaluations)
      .set({ status: "submitted", submittedAt: new Date(), totalScore: 74 })
      .where(eq(evaluations.jurorId, jurorId));
    const [ev] = await db.select().from(evaluations).where(eq(evaluations.jurorId, jurorId));
    expect(ev.totalScore).toBe(74);
  });
});

describe("journal d'audit", () => {
  it("refuse toute modification", async () => {
    const msg = await pgError(() => db.update(auditLogs).set({ action: "falsifié" }));
    expect(msg).toMatch(/ajout seul/);
  });

  it("refuse toute suppression", async () => {
    const msg = await pgError(() => db.delete(auditLogs));
    expect(msg).toMatch(/ajout seul/);
  });

  it("empêche de supprimer un compte présent dans le journal", async () => {
    await db.insert(auditLogs).values({ actorId: jurorId, action: "test", entityType: "user", entityId: jurorId });
    const msg = await pgError(() => db.delete(users).where(eq(users.id, jurorId)));
    expect(msg).toMatch(/foreign key|violates/i);
  });

  it("une campagne avec catégories ne peut pas être supprimée", async () => {
    const msg = await pgError(() => db.delete(campaigns).where(eq(campaigns.id, campaignId)));
    expect(msg).toMatch(/foreign key|violates/i);
  });
});

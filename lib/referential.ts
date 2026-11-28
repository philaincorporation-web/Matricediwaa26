/**
 * Import idempotent du référentiel officiel (campagne, matrice, catégories, nominé(e)s, nominations).
 * Sans dépendance à Next.js : utilisé par scripts/seed.ts et par les tests d'intégration.
 */
import { eq, inArray, sql } from "drizzle-orm";
import { CATEGORIES_2026, SOURCE_DOCUMENT, type SourceCategory } from "../data/nominations-2026";
import { buildIntegrityReport, normalizeName } from "./data-integrity";
import * as schema from "./db/schema";
import type { AnyDb } from "./db/types";
import { assertMatrixIsValid } from "./scoring/compute";
import { MATRIX_VERSION, OFFICIAL_CRITERIA } from "./scoring/matrix";

export async function importReferential(db: AnyDb, source: SourceCategory[] = CATEGORIES_2026) {
  const report = buildIntegrityReport(source);
  if (report.duplicatesWithinCategory.length > 0 || report.numberingIssues.length > 0) {
    throw new Error(
      `Référentiel invalide : ${JSON.stringify({ doublons: report.duplicatesWithinCategory, numerotation: report.numberingIssues })}`,
    );
  }
  assertMatrixIsValid();

  const { auditLogs, campaignCriteria, campaigns, categories, nominations, nominees } = schema;

  return db.transaction(async (tx) => {
    await tx
      .insert(campaigns)
      .values({ name: "DIWAA 2026 · 4ᵉ édition", year: 2026, matrixVersion: MATRIX_VERSION })
      .onConflictDoNothing({ target: campaigns.year });
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.year, 2026));

    // Matrice figée avec la campagne : jamais réécrite si elle existe déjà.
    await tx
      .insert(campaignCriteria)
      .values(
        OFFICIAL_CRITERIA.map((c, i) => ({
          campaignId: campaign.id,
          code: c.code,
          label: c.label,
          description: c.description,
          weight: c.weight,
          position: i + 1,
        })),
      )
      .onConflictDoNothing();

    // Import par lots : quelques requêtes au lieu d'une par ligne (latence réseau vers Neon).
    // L'intitulé officiel fait foi : mis à jour s'il a changé dans la source.
    const categoryRows = await tx
      .insert(categories)
      .values(source.map((cat) => ({ campaignId: campaign.id, number: cat.number, name: cat.name })))
      .onConflictDoUpdate({
        target: [categories.campaignId, categories.number],
        set: { name: sql`excluded.name` },
      })
      .returning({ id: categories.id, number: categories.number });
    const categoryIdByNumber = new Map(categoryRows.map((c) => [c.number, c.id]));

    // Une seule fiche par nominé(e), même présent(e) dans plusieurs catégories.
    const uniqueNominees = new Map<string, string>();
    for (const cat of source) {
      for (const name of cat.nominees) {
        const key = normalizeName(name);
        if (!uniqueNominees.has(key)) uniqueNominees.set(key, name);
      }
    }
    await tx
      .insert(nominees)
      .values([...uniqueNominees].map(([normalizedName, displayName]) => ({ displayName, normalizedName })))
      .onConflictDoNothing();
    const nomineeRows = await tx
      .select({ id: nominees.id, normalizedName: nominees.normalizedName })
      .from(nominees)
      .where(inArray(nominees.normalizedName, [...uniqueNominees.keys()]));
    const nomineeIdByKey = new Map(nomineeRows.map((n) => [n.normalizedName, n.id]));

    const inserted = await tx
      .insert(nominations)
      .values(
        source.flatMap((cat) =>
          cat.nominees.map((name, index) => ({
            categoryId: categoryIdByNumber.get(cat.number)!,
            nomineeId: nomineeIdByKey.get(normalizeName(name))!,
            position: index + 1,
          })),
        ),
      )
      .onConflictDoNothing()
      .returning({ id: nominations.id });
    const createdNominations = inserted.length;

    await tx.insert(auditLogs).values({
      actorId: null,
      action: "referential.imported",
      entityType: "campaign",
      entityId: campaign.id,
      metadata: {
        source: SOURCE_DOCUMENT,
        categories: report.categoryCount,
        nominations: report.nominationCount,
        uniqueNominees: report.uniqueNomineeCount,
        createdNominations,
      },
    });

    return { campaign, createdNominations, report };
  });
}

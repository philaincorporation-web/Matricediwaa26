/**
 * Import idempotent du référentiel officiel (campagne, matrice, catégories, nominé(e)s, nominations).
 * Sans dépendance à Next.js : utilisé par scripts/seed.ts et par les tests d'intégration.
 */
import { and, count, eq, inArray, isNull, sql } from "drizzle-orm";
import { officialDefinition } from "../data/category-definitions-2026";
import { CATEGORIES_2026, NAME_CORRECTIONS, SOURCE_DOCUMENT, type SourceCategory } from "../data/nominations-2026";
import { buildIntegrityReport, normalizeName } from "./data-integrity";
import * as schema from "./db/schema";
import type { AnyDb } from "./db/types";
import { assertMatrixIsValid } from "./scoring/compute";
import { MATRIX_VERSION, NOTE_SPECIFIC_EXAMPLES, OFFICIAL_CRITERIA } from "./scoring/matrix";

export async function importReferential(db: AnyDb, source: SourceCategory[] = CATEGORIES_2026) {
  const report = buildIntegrityReport(source);
  if (report.duplicatesWithinCategory.length > 0 || report.numberingIssues.length > 0) {
    throw new Error(
      `Référentiel invalide : ${JSON.stringify({ doublons: report.duplicatesWithinCategory, numerotation: report.numberingIssues })}`,
    );
  }
  assertMatrixIsValid();

  const { auditLogs, campaignCriteria, campaigns, categories, evaluations, nominations, nominees } = schema;

  return db.transaction(async (tx) => {
    await tx
      .insert(campaigns)
      .values({ name: "DIWAA 2026 · 4ᵉ édition", year: 2026, matrixVersion: MATRIX_VERSION })
      .onConflictDoNothing({ target: campaigns.year });
    const [campaign] = await tx.select().from(campaigns).where(eq(campaigns.year, 2026));

    // Matrice de la campagne. Les textes suivent la note explicative tant qu'aucune évaluation n'est soumise ;
    // ensuite elle est figée. Les pondérations ne sont jamais modifiées ici.
    const [submitted] = await tx
      .select({ n: count() })
      .from(evaluations)
      .where(and(eq(evaluations.campaignId, campaign.id), inArray(evaluations.status, ["submitted", "resubmitted"])));
    const matrixOpen = submitted.n === 0;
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
      .onConflictDoUpdate({
        target: [campaignCriteria.campaignId, campaignCriteria.code],
        set: matrixOpen ? { label: sql`excluded.label`, description: sql`excluded.description` } : { label: campaignCriteria.label },
      });

    // Import par lots : quelques requêtes au lieu d'une par ligne (latence réseau vers Neon).
    // L'intitulé officiel fait foi : mis à jour s'il a changé dans la source.
    const categoryRows = await tx
      .insert(categories)
      .values(
        source.map((cat) => ({ campaignId: campaign.id, number: cat.number, name: cat.name, description: officialDefinition(cat) })),
      )
      .onConflictDoUpdate({
        target: [categories.campaignId, categories.number],
        // La définition officielle n'influence pas les notes : elle est mise à jour à chaque import.
        set: { name: sql`excluded.name`, description: sql`excluded.description` },
      })
      .returning({ id: categories.id, number: categories.number });
    const categoryIdByNumber = new Map(categoryRows.map((c) => [c.number, c.id]));

    // Exemples de critères spécifiques de la note (§ III), sans écraser un intitulé déjà défini.
    for (const example of NOTE_SPECIFIC_EXAMPLES) {
      const categoryId = categoryIdByNumber.get(example.categoryNumber);
      if (!categoryId) continue;
      await tx
        .update(categories)
        .set({
          specificCriterionLabel: example.criterion,
          specificCriterionDescription: `Critère spécifique de la catégorie (30 %), cité en exemple par la note explicative pour « ${example.noteLabel} ».`,
        })
        .where(and(eq(categories.id, categoryId), isNull(categories.specificCriterionLabel)));
    }

    // Corrections de noms validées : on renomme la fiche existante plutôt que d'en créer une nouvelle,
    // pour que dossiers, affiches et évaluations restent rattachés.
    let renamedNominees = 0;
    for (const [from, to] of Object.entries(NAME_CORRECTIONS)) {
      const [target] = await tx.select({ id: nominees.id }).from(nominees).where(eq(nominees.normalizedName, normalizeName(to)));
      if (target) continue;
      const renamed = await tx
        .update(nominees)
        .set({ displayName: to, normalizedName: normalizeName(to) })
        .where(eq(nominees.normalizedName, normalizeName(from)))
        .returning({ id: nominees.id });
      renamedNominees += renamed.length;
    }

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
        ...(renamedNominees > 0 && { renamedNominees, corrections: NAME_CORRECTIONS }),
      },
    });

    return { campaign, createdNominations, report };
  });
}

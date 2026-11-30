/**
 * Import (re-jouable) des dossiers de candidature depuis le Drive public de l'organisation.
 * Rapproche chaque dossier d'une nomination officielle ; n'invente rien et ne crée aucune nomination.
 */
import { and, eq, notInArray, sql } from "drizzle-orm";
import { normalizeName } from "./data-integrity";
import { officialCode } from "./nomination-code";
import { auditLogs, campaigns, categories, nominationDocuments, nominationDossiers, nominations, nominees } from "./db/schema";
import type { AnyDb } from "./db/types";
import {
  classifyDocument,
  crawlFolder,
  exportDocText,
  familyFromTitle,
  parseFiche,
  candidateNames,
  type Fetcher,
} from "./drive-import";

export type DossierImportReport = {
  family: string;
  categories: { number: number | null; name: string; dossiers: number; matched: number }[];
  imported: number;
  unmatchedFolders: string[];
  nominationsWithoutDossier: string[];
  withoutDocuments: string[];
  ficheProblems: string[];
  structureMismatches: string[];
};

const PIECES = "Pièces justificatives";

export async function importDossiersFromDrive(db: AnyDb, fetcher: Fetcher, familyFolderId: string): Promise<DossierImportReport> {
  const root = await crawlFolder(fetcher, familyFolderId, 4);
  const family = familyFromTitle(root.title);
  const [campaign] = await db.select().from(campaigns).orderBy(sql`${campaigns.year} desc`).limit(1);
  if (!campaign) throw new Error("Aucune campagne : importez d'abord le référentiel.");

  const officialCats = await db.select().from(categories).where(eq(categories.campaignId, campaign.id));
  const report: DossierImportReport = {
    family: family.label,
    categories: [],
    imported: 0,
    unmatchedFolders: [],
    nominationsWithoutDossier: [],
    withoutDocuments: [],
    ficheProblems: [],
    structureMismatches: [],
  };
  const structuresByNominee = new Map<string, Set<string>>();

  for (const catFolder of root.items.filter((i) => i.kind === "folder")) {
    const category = officialCats.find((c) => normalizeName(c.name) === normalizeName(catFolder.name));
    if (!category) {
      report.unmatchedFolders.push(`Catégorie inconnue : « ${catFolder.name} »`);
      continue;
    }
    await db.update(categories).set({ family: family.label, familyOrder: family.order }).where(eq(categories.id, category.id));

    const noms = await db
      .select({
        id: nominations.id,
        name: nominees.displayName,
        key: nominees.normalizedName,
        nomineeId: nominees.id,
        photoUrl: nominees.photoUrl,
      })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .where(eq(nominations.categoryId, category.id));
    // Nom affiché (éventuellement modifié par un Super Admin) et nom d'origine de la liste officielle.
    const byKey = new Map(noms.flatMap((n) => [[n.key, n] as const, [normalizeName(n.name), n] as const]));
    const seen = new Set<string>();
    const dossierFolders = (catFolder.children ?? []).filter((c) => c.kind === "folder" && !/^00\b/.test(c.name));
    let matched = 0;

    for (const folder of dossierFolders) {
      // Le nom complet d'abord (une parenthèse peut faire partie du nom officiel), puis sans les parenthèses finales.
      const nomination = candidateNames(folder.name)
        .map((name) => byKey.get(normalizeName(name)))
        .find(Boolean);
      const label = `${String(category.number).padStart(2, "0")} · ${folder.name}`;
      if (!nomination) {
        report.unmatchedFolders.push(`${label} (aucune nomination officielle correspondante)`);
        continue;
      }
      seen.add(nomination.id);
      matched++;

      const children = folder.children ?? [];
      const ficheDoc = children.find((c) => c.kind === "google-document" && /^FICHE TECHNIQUE/i.test(c.name));
      const fiche = ficheDoc?.id ? parseFiche(await exportDocText(fetcher, ficheDoc.id)) : null;
      if (!ficheDoc) report.ficheProblems.push(`${label} : fiche technique absente`);
      else if (fiche?.status && !/compl[eè]te/i.test(fiche.status)) report.ficheProblems.push(`${label} : fiche « ${fiche.status} »`);

      // Pièces : le sous-dossier dédié, plus tout autre sous-dossier (ex. portfolio rangé à part).
      const documents: { nominationId: string; kind: "cv" | "photo" | "portfolio" | "other"; name: string; driveFileId: string; position: number }[] = [];
      for (const sub of children.filter((c) => c.kind === "folder")) {
        for (const file of sub.children ?? []) {
          if (file.kind === "folder" || !file.id) continue;
          documents.push({
            nominationId: nomination.id,
            kind: sub.name === PIECES ? classifyDocument(file.name) : "portfolio",
            name: file.name,
            driveFileId: file.id,
            position: documents.length + 1,
          });
        }
      }
      if (documents.length === 0) report.withoutDocuments.push(label);

      await db.transaction(async (tx) => {
        await tx
          .insert(nominationDossiers)
          .values({
            nominationId: nomination.id,
            driveFolderId: folder.id!,
            ficheDocId: ficheDoc?.id ?? null,
            country: fiche?.country ?? null,
            structure: fiche?.structure ?? null,
            domain: fiche?.domain ?? null,
            ficheStatus: fiche?.status ?? null,
            presentation: fiche?.presentation ?? null,
            fields: fiche?.fields ?? [],
            sources: fiche?.sources ?? [],
            syncedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: nominationDossiers.nominationId,
            // Une fiche complétée dans l'application garde son contenu : seuls les liens vers le Drive sont mis à jour.
            set: {
              driveFolderId: folder.id!,
              ficheDocId: ficheDoc?.id ?? null,
              country: sql`case when ${nominationDossiers.editedAt} is null then ${fiche?.country ?? null} else ${nominationDossiers.country} end`,
              structure: sql`case when ${nominationDossiers.editedAt} is null then ${fiche?.structure ?? null} else ${nominationDossiers.structure} end`,
              domain: sql`case when ${nominationDossiers.editedAt} is null then ${fiche?.domain ?? null} else ${nominationDossiers.domain} end`,
              ficheStatus: sql`case when ${nominationDossiers.editedAt} is null then ${fiche?.status ?? null} else ${nominationDossiers.ficheStatus} end`,
              presentation: sql`case when ${nominationDossiers.editedAt} is null then ${fiche?.presentation ?? null} else ${nominationDossiers.presentation} end`,
              fields: sql`case when ${nominationDossiers.editedAt} is null then ${JSON.stringify(fiche?.fields ?? [])}::jsonb else ${nominationDossiers.fields} end`,
              sources: sql`case when ${nominationDossiers.editedAt} is null then ${JSON.stringify(fiche?.sources ?? [])}::jsonb else ${nominationDossiers.sources} end`,
              syncedAt: new Date(),
            },
          });

        // Documents : synchronisation exacte avec le Drive (ajouts, renommages, retraits).
        const keepIds = documents.map((d) => d.driveFileId);
        await tx
          .delete(nominationDocuments)
          .where(
            and(
              eq(nominationDocuments.nominationId, nomination.id),
              // Seules les pièces venues du Drive suivent le Drive : celles ajoutées à la main restent.
              eq(nominationDocuments.source, "drive"),
              keepIds.length ? notInArray(nominationDocuments.driveFileId, keepIds) : undefined,
            ),
          );
        for (const d of documents) {
          await tx
            .insert(nominationDocuments)
            .values(d)
            .onConflictDoUpdate({
              target: [nominationDocuments.nominationId, nominationDocuments.driveFileId],
              set: { kind: d.kind, name: d.name, position: d.position },
            });
        }

        // Code public de nomination et photo officielle (sans écraser une photo déjà renseignée ailleurs).
        // Seul un code au format officiel est repris (jamais « À confirmer ») ; un code déjà officiel n'est pas remplacé par rien.
        const code = officialCode(fiche?.code);
        if (code) await tx.update(nominations).set({ externalCode: code }).where(eq(nominations.id, nomination.id));
        const photo = documents.find((d) => d.kind === "photo");
        if (photo && !nomination.photoUrl) {
          await tx
            .update(nominees)
            .set({ photoUrl: `https://drive.google.com/thumbnail?id=${photo.driveFileId}&sz=w400` })
            .where(eq(nominees.id, nomination.nomineeId));
          nomination.photoUrl = "set";
        }
      });

      if (fiche?.structure) {
        const key = normalizeName(nomination.name);
        if (!structuresByNominee.has(key)) structuresByNominee.set(key, new Set());
        structuresByNominee.get(key)!.add(fiche.structure);
      }
      report.imported++;
    }

    for (const n of noms) {
      if (!seen.has(n.id)) report.nominationsWithoutDossier.push(`${String(category.number).padStart(2, "0")} · ${n.name}`);
    }
    report.categories.push({ number: category.number, name: category.name, dossiers: dossierFolders.length, matched });
  }

  for (const [key, set] of structuresByNominee) {
    if (set.size > 1) report.structureMismatches.push(`${key} : ${[...set].map((s) => `« ${s} »`).join(" / ")}`);
  }
  report.categories.sort((a, b) => (a.number ?? 0) - (b.number ?? 0));

  await db.insert(auditLogs).values({
    actorId: null,
    action: "dossiers.imported",
    entityType: "campaign",
    entityId: campaign.id,
    metadata: {
      family: family.label,
      folderId: familyFolderId,
      imported: report.imported,
      withoutDocuments: report.withoutDocuments.length,
      unmatched: report.unmatchedFolders.length,
    },
  });
  return report;
}

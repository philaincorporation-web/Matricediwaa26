/**
 * Consultation des dossiers de candidature — sans dépendance à Next.js (testé sur PGlite).
 * Toute la fiche et chaque pièce doivent avoir été ouvertes avant de soumettre un vote (voir voting-rules).
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { can } from "./auth/permissions";
import { categories, dossierViews, juryAssignments, nominationDocuments, nominationDossiers, nominations } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor } from "./evaluation-service";
import { cleanFicheStatus, cleanFicheText, juryVisibleSources } from "./fiche-cleanup";
import { inCurrentCampaign } from "./nomination-filters";
import { categoryLock, lockMessage } from "./voting-rules";

export class DossierError extends Error {}

export const FICHE_TARGET = "fiche";

const DRIVE_ID = /^[\w-]{10,}$/;

/** Le juré doit être affecté à la catégorie ; l'organisation voit tout. Même réponse qu'une nomination inexistante. */
export async function assertCanSeeNomination(db: AnyDb, actor: Actor, nominationId: string) {
  if (!can(actor.role, "nominees.view")) throw new DossierError("Accès refusé.");
  const [row] = await db
    .select({ categoryId: nominations.categoryId, withdrawnAt: nominations.withdrawnAt })
    .from(nominations)
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .where(and(eq(nominations.id, nominationId), inCurrentCampaign()));
  if (!row || (row.withdrawnAt && !can(actor.role, "nominations.manage"))) throw new DossierError("Dossier introuvable.");
  await assertJurorAssigned(db, actor, row);
  return row;
}

/** Comme assertCanSeeNomination, et un juré ne consulte pas une autre catégorie tant que la sienne n'est pas terminée. */
async function assertCanOpenDossier(db: AnyDb, actor: Actor, nominationId: string) {
  const row = await assertCanSeeNomination(db, actor, nominationId);
  if (actor.role === "juror") {
    const lock = await categoryLock(db, actor.id, row.categoryId);
    if (lock) throw new DossierError(lockMessage(lock));
  }
}

async function assertJurorAssigned(db: AnyDb, actor: Actor, row: { categoryId: string }) {
  if (actor.role === "juror") {
    const [a] = await db
      .select({ u: juryAssignments.userId })
      .from(juryAssignments)
      .where(and(eq(juryAssignments.userId, actor.id), eq(juryAssignments.categoryId, row.categoryId)));
    if (!a) throw new DossierError("Dossier introuvable.");
  }
}

export type DossierField = { section: string; label: string; value: string };

export async function getDossier(db: AnyDb, actor: Actor, nominationId: string) {
  await assertCanSeeNomination(db, actor, nominationId);
  const [dossier] = await db.select().from(nominationDossiers).where(eq(nominationDossiers.nominationId, nominationId));
  const [documents, views] = await Promise.all([
    db
      .select()
      .from(nominationDocuments)
      .where(eq(nominationDocuments.nominationId, nominationId))
      .orderBy(asc(nominationDocuments.position)),
    db
      .select({ target: dossierViews.target })
      .from(dossierViews)
      .where(and(eq(dossierViews.userId, actor.id), eq(dossierViews.nominationId, nominationId))),
  ]);
  // Ni fiche du Drive ni pièce ajoutée : pas de dossier.
  if (!dossier && documents.length === 0) return null;
  const opened = new Set(views.map((v) => v.target));
  return {
    country: dossier?.country ?? null,
    structure: dossier?.structure ?? null,
    domain: dossier?.domain ?? null,
    // Les mentions de travail (« À compléter », « À vérifier »…) ne sont jamais montrées au jury.
    ficheStatus: cleanFicheStatus(dossier?.ficheStatus),
    presentation: cleanFicheText(dossier?.presentation),
    fields: ((dossier?.fields ?? []) as DossierField[]).flatMap((f) => {
      const value = cleanFicheText(f.value);
      return value ? [{ ...f, value }] : [];
    }),
    sources: juryVisibleSources((dossier?.sources ?? []) as string[]),
    hasFiche: Boolean(dossier?.ficheDocId),
    ficheOpened: opened.has(FICHE_TARGET),
    syncedAt: dossier?.syncedAt ?? null,
    // La photo est déjà affichée dans le profil : seules les pièces à examiner sont listées.
    documents: documents
      .filter((d) => d.kind !== "photo")
      .map((d) => ({
        id: d.id,
        kind: d.kind,
        name: d.name,
        source: d.source as "drive" | "link" | "upload",
        opened: opened.has(d.id),
      })),
  };
}

/**
 * Enregistre l'ouverture de la fiche complète ou d'une pièce, et renvoie l'adresse Drive à ouvrir.
 * L'adresse est toujours reconstruite à partir de la base, jamais reprise de la requête.
 */
export async function openDossierTarget(
  db: AnyDb,
  actor: Actor,
  nominationId: string,
  target: string,
  /** false : l'ouverture vient d'un autre site, elle n'est pas comptée comme une consultation du juré. */
  record = true,
): Promise<string> {
  await assertCanOpenDossier(db, actor, nominationId);
  let url: string;
  if (target === FICHE_TARGET) {
    const [d] = await db
      .select({ ficheDocId: nominationDossiers.ficheDocId })
      .from(nominationDossiers)
      .where(eq(nominationDossiers.nominationId, nominationId));
    if (!d?.ficheDocId || !DRIVE_ID.test(d.ficheDocId)) throw new DossierError("Fiche introuvable.");
    url = `https://docs.google.com/document/d/${d.ficheDocId}/preview`;
  } else {
    const [doc] = await db
      .select({ source: nominationDocuments.source, driveFileId: nominationDocuments.driveFileId, url: nominationDocuments.url })
      .from(nominationDocuments)
      .where(and(eq(nominationDocuments.id, target), eq(nominationDocuments.nominationId, nominationId)));
    if (!doc) throw new DossierError("Pièce introuvable.");
    url = documentUrl(nominationId, target, doc);
  }

  if (!record) return url;
  await db
    .insert(dossierViews)
    .values({ userId: actor.id, nominationId, target })
    .onConflictDoUpdate({
      target: [dossierViews.userId, dossierViews.nominationId, dossierViews.target],
      set: { lastViewedAt: new Date(), count: sql`${dossierViews.count} + 1` },
    });
  return url;
}

/** Adresse d'une pièce selon son origine ; un lien n'est suivi que s'il est en HTTPS. */
function documentUrl(nominationId: string, documentId: string, doc: { source: string; driveFileId: string | null; url: string | null }) {
  if (doc.source === "drive" && doc.driveFileId && DRIVE_ID.test(doc.driveFileId)) {
    return `https://drive.google.com/file/d/${doc.driveFileId}/view`;
  }
  if (doc.source === "link" && doc.url?.startsWith("https://")) return doc.url;
  if (doc.source === "upload") return `/api/dossiers/${nominationId}/pieces/${documentId}`;
  throw new DossierError("Pièce introuvable.");
}

/** Nombre de pièces à examiner (hors photo) et combien ont été ouvertes par l'utilisateur. */
export function consultationSummary(dossier: Awaited<ReturnType<typeof getDossier>>) {
  if (!dossier) return { available: false, total: 0, opened: 0, ficheOpened: false, consulted: false };
  const opened = dossier.documents.filter((d) => d.opened).length;
  return {
    available: true,
    total: dossier.documents.length,
    opened,
    ficheOpened: dossier.ficheOpened,
    consulted: dossier.ficheOpened || opened > 0,
  };
}

/** Pour le suivi : paires (nomination, juré) ayant ouvert au moins un élément du dossier. */
export async function consultedPairs(db: AnyDb, categoryId: string) {
  const rows = await db
    .selectDistinct({ nominationId: dossierViews.nominationId, userId: dossierViews.userId })
    .from(dossierViews)
    .innerJoin(nominations, eq(nominations.id, dossierViews.nominationId))
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .where(eq(nominations.categoryId, categoryId));
  return new Set(rows.map((r) => `${r.nominationId}:${r.userId}`));
}

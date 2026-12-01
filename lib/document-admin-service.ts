/**
 * Pièces justificatives ajoutées à la main par la direction du jury (Super Admins, présidentes).
 * - Fichier (PDF ou image, 4 Mo au plus) : conservé en base, servi aux seuls utilisateurs autorisés.
 * - Lien (Drive ou autre, en HTTPS) : pour les fichiers plus lourds ou les vidéos.
 * L'import du Drive ne touche jamais à ces pièces. Sans dépendance à Next.js (testé sur PGlite).
 */
import { and, eq, sql } from "drizzle-orm";
import { can } from "./auth/permissions";
import { auditLogs, dossierViews, nominationDocumentFiles, nominationDocuments, nominations, nominees } from "./db/schema";
import type { AnyDb, AnyTx } from "./db/types";
import { assertCanSeeNomination } from "./dossier-service";
import type { Actor, RequestMeta } from "./evaluation-service";
import { resultsFrozen } from "./results-freeze";

export class DocumentError extends Error {}

export const DOCUMENT_MAX_BYTES = 4_000_000;
export const DOCUMENT_KINDS = ["cv", "portfolio", "other"] as const;
export type DocumentKindInput = (typeof DOCUMENT_KINDS)[number];
const NAME_MAX = 160;

type FileMime = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

/** Type réel d'après le contenu (jamais d'après le nom ou le type annoncé par le navigateur). */
export function sniffDocument(b: Uint8Array): FileMime | null {
  if (b.length < 12) return null;
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

function assertCanManage(actor: Actor) {
  if (!can(actor.role, "nominations.manage")) throw new DocumentError("Seule la direction du jury peut gérer les pièces.");
}

function cleanName(raw: unknown) {
  const name = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (name.length < 2) throw new DocumentError("Donnez un titre à la pièce.");
  if (name.length > NAME_MAX) throw new DocumentError(`Titre : ${NAME_MAX} caractères au maximum.`);
  return name;
}

function cleanKind(raw: unknown): DocumentKindInput {
  return (DOCUMENT_KINDS as readonly string[]).includes(raw as string) ? (raw as DocumentKindInput) : "other";
}

/**
 * Nomination verrouillée le temps de l'ajout (deux pièces simultanées ne prennent pas la même place),
 * refusée une fois les résultats validés : le dossier vu par le jury ne change plus.
 */
async function nominationForChange(tx: AnyTx, nominationId: string) {
  const [row] = await tx
    .select({ name: nominees.displayName })
    .from(nominations)
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .where(eq(nominations.id, nominationId))
    .for("update", { of: nominations });
  if (!row) throw new DocumentError("Nomination introuvable.");
  if (await resultsFrozen(tx)) throw new DocumentError(FROZEN_DOCUMENTS);
  return row.name;
}

const FROZEN_DOCUMENTS = "Les résultats sont validés : les pièces ne peuvent plus changer.";

async function nextPosition(db: AnyDb | AnyTx, nominationId: string) {
  const [{ next }] = await db
    .select({ next: sql<number>`coalesce(max(${nominationDocuments.position}), 0) + 1`.mapWith(Number) })
    .from(nominationDocuments)
    .where(eq(nominationDocuments.nominationId, nominationId));
  return next;
}

export async function addDocumentLink(
  db: AnyDb,
  actor: Actor,
  nominationId: string,
  input: { name: unknown; kind: unknown; url: unknown },
  meta: RequestMeta,
) {
  assertCanManage(actor);
  const name = cleanName(input.name);
  const kind = cleanKind(input.kind);
  let url: URL;
  try {
    url = new URL(String(input.url ?? "").trim());
  } catch {
    throw new DocumentError("Adresse invalide.");
  }
  if (url.protocol !== "https:" || url.href.length > 2000) throw new DocumentError("Le lien doit commencer par https://.");
  return db.transaction(async (tx) => {
    const nominee = await nominationForChange(tx, nominationId);
    const [doc] = await tx
      .insert(nominationDocuments)
      .values({ nominationId, kind, name, source: "link", url: url.href, position: await nextPosition(tx, nominationId), addedBy: actor.id })
      .returning({ id: nominationDocuments.id });
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "document.added",
      entityType: "nomination",
      entityId: nominationId,
      metadata: { nominee, name, kind: "lien", host: url.hostname },
      ip: meta.ip,
    });
    return doc;
  });
}

export async function addDocumentFile(
  db: AnyDb,
  actor: Actor,
  nominationId: string,
  input: { name: unknown; kind: unknown; bytes: Uint8Array },
  meta: RequestMeta,
) {
  assertCanManage(actor);
  const name = cleanName(input.name);
  const kind = cleanKind(input.kind);
  if (input.bytes.length === 0) throw new DocumentError("Fichier vide.");
  if (input.bytes.length > DOCUMENT_MAX_BYTES) throw new DocumentError("Fichier trop lourd (4 Mo au maximum). Pour un fichier plus lourd, ajoutez plutôt un lien.");
  const mime = sniffDocument(input.bytes);
  if (!mime) throw new DocumentError("Format non accepté : PDF, JPEG, PNG ou WebP.");
  return db.transaction(async (tx) => {
    const nominee = await nominationForChange(tx, nominationId);
    const [doc] = await tx
      .insert(nominationDocuments)
      .values({ nominationId, kind, name, source: "upload", position: await nextPosition(tx, nominationId), addedBy: actor.id })
      .returning({ id: nominationDocuments.id });
    await tx.insert(nominationDocumentFiles).values({ documentId: doc.id, mime, data: input.bytes });
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "document.added",
      entityType: "nomination",
      entityId: nominationId,
      metadata: { nominee, name, kind: mime === "application/pdf" ? "PDF" : "image", bytes: input.bytes.length },
      ip: meta.ip,
    });
    return doc;
  });
}

/** Supprime une pièce ajoutée à la main (les pièces du Drive se gèrent dans le Drive). */
export async function removeDocument(db: AnyDb, actor: Actor, documentId: string, meta: RequestMeta) {
  assertCanManage(actor);
  await db.transaction(async (tx) => {
    const [doc] = await tx.select().from(nominationDocuments).where(eq(nominationDocuments.id, documentId));
    if (!doc) throw new DocumentError("Pièce introuvable.");
    if (doc.source === "drive") throw new DocumentError("Cette pièce vient du Drive : retirez-la du Drive, puis relancez l'import.");
    if (await resultsFrozen(tx)) throw new DocumentError(FROZEN_DOCUMENTS);
    // Les consultations de la pièce disparaissent avec elle : le journal garde qui l'avait ouverte.
    const viewers = await tx
      .select({ userId: dossierViews.userId })
      .from(dossierViews)
      .where(and(eq(dossierViews.nominationId, doc.nominationId), eq(dossierViews.target, doc.id)));
    await tx.delete(dossierViews).where(and(eq(dossierViews.nominationId, doc.nominationId), eq(dossierViews.target, doc.id)));
    await tx.delete(nominationDocuments).where(eq(nominationDocuments.id, documentId));
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "document.removed",
      entityType: "nomination",
      entityId: doc.nominationId,
      metadata: { name: doc.name, viewedBy: viewers.map((v) => v.userId) },
      ip: meta.ip,
    });
  });
}

/** Contenu d'une pièce envoyée, pour qui a le droit de voir la nomination. */
export async function getDocumentFile(db: AnyDb, actor: Actor, nominationId: string, documentId: string) {
  await assertCanSeeNomination(db, actor, nominationId);
  const [row] = await db
    .select({ name: nominationDocuments.name, mime: nominationDocumentFiles.mime, data: nominationDocumentFiles.data })
    .from(nominationDocumentFiles)
    .innerJoin(nominationDocuments, eq(nominationDocuments.id, nominationDocumentFiles.documentId))
    .where(and(eq(nominationDocuments.id, documentId), eq(nominationDocuments.nominationId, nominationId)));
  if (!row) throw new DocumentError("Pièce introuvable.");
  return row;
}

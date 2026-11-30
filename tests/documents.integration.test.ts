/**
 * Pièces justificatives ajoutées à la main par la direction du jury (fichier ou lien).
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { addDocumentFile, addDocumentLink, DOCUMENT_MAX_BYTES, DocumentError, getDocumentFile, removeDocument, sniffDocument } from "@/lib/document-admin-service";
import { consultationSummary, DossierError, getDossier, openDossierTarget } from "@/lib/dossier-service";
import type { Actor } from "@/lib/evaluation-service";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { auditLogs, categories, juryAssignments, nominationDocuments, nominations, users } = schema;
const meta = { ip: null };
const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj << >> endobj\n%%EOF");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const HTML = new TextEncoder().encode("<html><script>alert(1)</script></html>");

let president: Actor;
let juror: Actor;
let outsider: Actor;
let nominationId: string;

const makeUser = async (role: schema.UserRole, email: string): Promise<Actor> => {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status: "active" }).returning();
  return { id: u.id, role };
};

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await importReferential(db);
  president = await makeUser("jury_president", "pres@example.org");
  juror = await makeUser("juror", "jure@example.org");
  outsider = await makeUser("juror", "autre@example.org");
  const [c] = await db.select().from(categories).where(eq(categories.number, 3));
  [{ id: nominationId }] = await db
    .select({ id: nominations.id })
    .from(nominations)
    .where(eq(nominations.categoryId, c.id))
    .orderBy(asc(nominations.position))
    .limit(1);
  await db.insert(juryAssignments).values({ userId: juror.id, categoryId: c.id });
}, 60_000);

describe("ajout de pièces", () => {
  it("reconnaît le type réel des fichiers", () => {
    expect(sniffDocument(PDF)).toBe("application/pdf");
    expect(sniffDocument(PNG)).toBe("image/png");
    expect(sniffDocument(HTML)).toBeNull();
  });

  it("est réservé à la direction et contrôle titre, lien, format et taille", async () => {
    const link = (name: string, url: string) => ({ name, kind: "other", url });
    await expect(addDocumentLink(db, juror, nominationId, link("Lien", "https://exemple.test"), meta)).rejects.toBeInstanceOf(DocumentError);
    await expect(addDocumentLink(db, president, nominationId, link("x", "https://exemple.test"), meta)).rejects.toThrow(/titre/);
    await expect(addDocumentLink(db, president, nominationId, link("Lien", "http://exemple.test"), meta)).rejects.toThrow(/https/);
    await expect(addDocumentLink(db, president, nominationId, link("Lien", "javascript:alert(1)"), meta)).rejects.toThrow(/https/);
    await expect(addDocumentFile(db, president, nominationId, { name: "Page", kind: "other", bytes: HTML }, meta)).rejects.toThrow(/Format/);
    await expect(
      addDocumentFile(db, president, nominationId, { name: "Énorme", kind: "other", bytes: new Uint8Array(DOCUMENT_MAX_BYTES + 1) }, meta),
    ).rejects.toThrow(/trop lourd/);
  });

  it("donne au jury un dossier, même sans fiche du Drive, et trace les ouvertures", async () => {
    expect(await getDossier(db, juror, nominationId)).toBeNull();
    const link = await addDocumentLink(db, president, nominationId, { name: "Vidéo de présentation", kind: "portfolio", url: "https://exemple.test/video" }, meta);
    const file = await addDocumentFile(db, president, nominationId, { name: "Attestation 2025", kind: "bizarre", bytes: PDF }, meta);

    const dossier = (await getDossier(db, juror, nominationId))!;
    expect(dossier.hasFiche).toBe(false);
    expect(dossier.documents.map((d) => [d.name, d.kind, d.source])).toEqual([
      ["Vidéo de présentation", "portfolio", "link"],
      ["Attestation 2025", "other", "upload"],
    ]);
    expect(await openDossierTarget(db, juror, nominationId, link.id)).toBe("https://exemple.test/video");
    expect(await openDossierTarget(db, juror, nominationId, file.id)).toBe("/api/dossiers/" + nominationId + "/pieces/" + file.id);
    expect(consultationSummary(await getDossier(db, juror, nominationId))).toMatchObject({ total: 2, opened: 2, consulted: true });

    const served = await getDocumentFile(db, juror, nominationId, file.id);
    expect(served.mime).toBe("application/pdf");
    expect(Buffer.from(served.data).equals(Buffer.from(PDF))).toBe(true);
    // Un juré d'une autre catégorie n'y a pas accès.
    await expect(getDocumentFile(db, outsider, nominationId, file.id)).rejects.toBeInstanceOf(DossierError);

    expect(await db.select().from(auditLogs).where(eq(auditLogs.action, "document.added"))).toHaveLength(2);
  });

  it("supprime une pièce ajoutée à la main, jamais une pièce du Drive", async () => {
    const [drive] = await db
      .insert(nominationDocuments)
      .values({ nominationId, kind: "cv", name: "CV du Drive", source: "drive", driveFileId: "FILEDRIVE00001", position: 50 })
      .returning();
    await expect(removeDocument(db, president, drive.id, meta)).rejects.toThrow(/Drive/);

    const manual = (await getDossier(db, juror, nominationId))!.documents.find((d) => d.source === "upload")!;
    await expect(removeDocument(db, juror, manual.id, meta)).rejects.toBeInstanceOf(DocumentError);
    await removeDocument(db, president, manual.id, meta);
    expect((await getDossier(db, juror, nominationId))!.documents.map((d) => d.name)).toEqual(["Vidéo de présentation", "CV du Drive"]);
    expect(await db.select().from(schema.nominationDocumentFiles)).toHaveLength(0);
  });
});

/**
 * Import des dossiers depuis le Drive : un faux Drive (pages HTML et fiches au format réel,
 * contenus fictifs) remplace le réseau. Aucune donnée réelle de candidature n'est utilisée.
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { importDossiersFromDrive } from "@/lib/dossier-import";
import { classifyDocument, familyFromTitle, parseFiche, parseFolderListing, stripStructure, type Fetcher } from "@/lib/drive-import";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { categories, nominationDocuments, nominationDossiers, nominations, nominees } = schema;

/* ───── Faux Drive ───── */

type FakeItem = { name: string; id: string; type: "folder" | "file" | "doc" };
const listing = (title: string, items: FakeItem[]) =>
  `<html><head><title>${title}</title></head><body>${items
    .map((i) => {
      const href =
        i.type === "folder"
          ? `https://drive.google.com/drive/folders/${i.id}`
          : i.type === "doc"
            ? `https://docs.google.com/document/d/${i.id}/edit?usp=drive_web`
            : `https://drive.google.com/file/d/${i.id}/view?usp=drive_web`;
      return `<div class="flip-entry"><a href="${href}" target="_blank"><div class="flip-entry-info"><div class="flip-entry-title">${i.name.replace(/'/g, "&#39;")}</div><div class="flip-entry-last-modified"><div>Nov 9</div></div></div></a></div>`;
    })
    .join("")}</body></html>`;

const fiche = (opts: { first: string; rest: string; code: string; status: string; competences?: string; links?: string[] }) =>
  [
    "﻿" + opts.first,
    opts.rest,
    "FEMME AFRICAINE DÉVELOPPEUSE DE L'ANNÉE",
    "\t  ",
    "",
    "Scanner pour voter",
    "\t",
    "",
    "Pays",
    "Pays-Test",
    "\tCode de nomination",
    opts.code,
    "\tGrande famille",
    "Technique",
    "\tStatut",
    "Nominé(e) — DIWAA 2026",
    "\t ",
    "■ IDENTIFICATION",
    "ÉVÉNEMENT",
    "DIGIeWOMEN Awards Africa — DIWAA 2026 (4e édition)",
    "CATÉGORIE OFFICIELLE",
    "Femme africaine Développeuse de l'année",
    "NOM COMPLET",
    `${opts.first} ${opts.rest}`,
    "STRUCTURE / MARQUE (LISTE OFFICIELLE)",
    "Structure Fictive",
    "DOMAINE D'ACTIVITÉ",
    "Développement",
    "________________",
    "■ LIENS",
    "PAGE DE VOTE",
    `digiewomenawards.com/vote/${opts.code}`,
    "PIÈCES JUSTIFICATIVES",
    "Sous-dossier « Pièces justificatives »",
    "________________",
    "■ ÉTAT DE LA FICHE",
    "AVANCEMENT",
    opts.status,
    "Aucune information n'est inventée : les mentions [À compléter] restent à renseigner.",
    "\t■ PROFIL",
    "Présentation transmise par la candidate : « Texte fictif de présentation. »",
    "________________",
    "■ EXPERTISE TECHNIQUE",
    "PROFESSION / SPÉCIALITÉ",
    "Développeuse",
    "COMPÉTENCES PRINCIPALES",
    opts.competences ?? "[À compléter]",
    "EXPÉRIENCES ET RÉALISATIONS",
    "",
    "",
    "CV",
    "CV transmis lors de la candidature (PDF) — copie dans « Pièces justificatives »",
    "PORTFOLIO",
    "[À compléter]",
    "PROJETS ET CRÉATIONS (LIENS)",
    ...(opts.links ?? ["[À compléter]"]),
    "CERTIFICATIONS ET DISTINCTIONS",
    "",
    "________________",
    "■ SOURCES ET VÉRIFICATION",
    "Pays, profession — Dossier de candidature — Déclaré (09/11/2026)",
    "Nom, catégorie, code — Page officielle de vote — Confirmé (09/11/2026)",
  ].join("\r\n");

const FOLDERS: Record<string, string> = {
  FAMILY0000001: listing("02 — CATÉGORIES TECHNIQUES", [
    { name: "Femme africaine Développeuse de l'année", id: "CATDEV000001", type: "folder" },
    { name: "Catégorie inconnue de test", id: "CATXXX000001", type: "folder" },
  ]),
  CATDEV000001: listing("Femme africaine Développeuse de l'année", [
    { name: "00 — LISTE DES NOMINÉS", id: "LIST00000001", type: "folder" },
    { name: "Audrey MENGUE", id: "NOMAUD000001", type: "folder" },
    { name: "Blandine RUFINO (Structure Fictive)", id: "NOMBLA000001", type: "folder" },
    { name: "Personne Hors Liste", id: "NOMHOR000001", type: "folder" },
  ]),
  CATXXX000001: listing("Catégorie inconnue de test", []),
  LIST00000001: listing("00 — LISTE DES NOMINÉS", [{ name: "LISTE DES NOMINÉS", id: "DOCLIST00001", type: "doc" }]),
  NOMAUD000001: listing("Audrey MENGUE", [
    { name: "Pièces justificatives", id: "PIEAUD000001", type: "folder" },
    { name: "FICHE TECHNIQUE DIWAA 2026 — Audrey MENGUE", id: "FICHEAUD0001", type: "doc" },
  ]),
  PIEAUD000001: listing("Pièces justificatives", []),
  NOMBLA000001: listing("Blandine RUFINO (Structure Fictive)", [
    { name: "Pièces justificatives", id: "PIEBLA000001", type: "folder" },
    { name: "PORTFOLIO-RUFINO", id: "PORBLA000001", type: "folder" },
    { name: "FICHE TECHNIQUE DIWAA 2026 — Blandine RUFINO (Structure Fictive)", id: "FICHEBLA0001", type: "doc" },
  ]),
  PIEBLA000001: listing("Pièces justificatives", [
    { name: "CV — Blandine RUFINO (Structure Fictive).pdf", id: "FILECVBLA001", type: "file" },
    { name: "Photo officielle — Blandine RUFINO (Structure Fictive).jpeg", id: "FILEPHBLA001", type: "file" },
  ]),
  PORBLA000001: listing("PORTFOLIO-RUFINO", [{ name: "Portfolio.pdf", id: "FILEPOBLA001", type: "file" }]),
  NOMHOR000001: listing("Personne Hors Liste", []),
};
const DOCS: Record<string, string> = {
  FICHEAUD0001: fiche({ first: "AUDREY", rest: "MENGUE", code: "TEST01-1", status: "En cours" }),
  FICHEBLA0001: fiche({
    first: "BLANDINE",
    rest: "RUFINO",
    code: "TEST02-1",
    status: "Complète",
    competences: "Compétence fictive A",
    links: ["Présence en ligne déclarée :", "LinkedIn : linkedin.com/in/exemple-fictif"],
  }),
};

const fakeFetch: Fetcher = async (url) => {
  const folder = url.match(/embeddedfolderview\?id=([\w-]+)/)?.[1];
  const doc = url.match(/document\/d\/([\w-]+)\/export/)?.[1];
  const body = folder ? FOLDERS[folder] : doc ? DOCS[doc] : undefined;
  return { ok: body !== undefined, status: body !== undefined ? 200 : 404, text: async () => body ?? "" };
};

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await importReferential(db);
}, 60_000);

describe("analyse", () => {
  it("lit une page de dossier Drive (dossiers, fichiers, Google Docs)", () => {
    const { title, items } = parseFolderListing(FOLDERS.NOMBLA000001);
    expect(title).toBe("Blandine RUFINO (Structure Fictive)");
    expect(items.map((i) => [i.name, i.kind, i.id])).toEqual([
      ["Pièces justificatives", "folder", "PIEBLA000001"],
      ["PORTFOLIO-RUFINO", "folder", "PORBLA000001"],
      ["FICHE TECHNIQUE DIWAA 2026 — Blandine RUFINO (Structure Fictive)", "google-document", "FICHEBLA0001"],
    ]);
  });

  it("extrait la fiche technique sans les mentions « [À compléter] » ni les rubriques vides", () => {
    const f = parseFiche(DOCS.FICHEBLA0001);
    expect(f).toMatchObject({
      country: "Pays-Test",
      code: "TEST02-1",
      family: "Technique",
      status: "Complète",
      structure: "Structure Fictive",
      domain: "Développement",
      presentation: "Présentation transmise par la candidate : « Texte fictif de présentation. »",
      votePage: "digiewomenawards.com/vote/TEST02-1",
    });
    expect(f.fields.map((x) => x.label)).toEqual(["PROFESSION / SPÉCIALITÉ", "COMPÉTENCES PRINCIPALES", "PROJETS ET CRÉATIONS (LIENS)"]);
    expect(f.fields[2].value).toBe("Présence en ligne déclarée :\nLinkedIn : linkedin.com/in/exemple-fictif");
    expect(f.sources).toHaveLength(2);
    expect(JSON.stringify(f)).not.toMatch(/À compléter|copie dans/);
  });

  it("normalise les noms de famille, de dossier et de pièces", () => {
    expect(familyFromTitle("02 — CATÉGORIES TECHNIQUES")).toEqual({ order: 2, label: "Catégories techniques" });
    expect(stripStructure("Nassrine GUALBERT AMADOU (Nita Transfert d'Argent)")).toBe("Nassrine GUALBERT AMADOU");
    expect(classifyDocument("CV — X.pdf")).toBe("cv");
    expect(classifyDocument("Photo officielle — X.jpeg")).toBe("photo");
  });
});

describe("import", () => {
  it("rattache les dossiers aux nominations officielles et signale les écarts", async () => {
    const r = await importDossiersFromDrive(db, fakeFetch, "FAMILY0000001");
    expect(r.family).toBe("Catégories techniques");
    expect(r.imported).toBe(2);
    expect([...r.unmatchedFolders].sort()).toEqual([
      "18 · Personne Hors Liste (aucune nomination officielle correspondante)",
      "Catégorie inconnue : « Catégorie inconnue de test »",
    ]);
    expect(r.nominationsWithoutDossier).toHaveLength(4); // 6 nominations officielles en catégorie 18
    expect(r.withoutDocuments).toEqual(["18 · Audrey MENGUE"]);
    expect(r.ficheProblems).toEqual(["18 · Audrey MENGUE : fiche « En cours »"]);
  });

  it("enregistre la famille, la fiche, les pièces (portfolio compris), le code et la photo", async () => {
    const [cat] = await db.select().from(categories).where(eq(categories.number, 18));
    expect(cat).toMatchObject({ family: "Catégories techniques", familyOrder: 2 });
    const [blandine] = await db
      .select({ id: nominations.id, code: nominations.externalCode, photo: nominees.photoUrl })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .where(eq(nominees.displayName, "Blandine RUFINO"));
    expect(blandine.code).toBe("TEST02-1");
    expect(blandine.photo).toBe("https://drive.google.com/thumbnail?id=FILEPHBLA001&sz=w400");
    const docs = await db.select().from(nominationDocuments).where(eq(nominationDocuments.nominationId, blandine.id)).orderBy(asc(nominationDocuments.position));
    expect(docs.map((d) => [d.kind, d.driveFileId])).toEqual([
      ["cv", "FILECVBLA001"],
      ["photo", "FILEPHBLA001"],
      ["portfolio", "FILEPOBLA001"],
    ]);
    const [dossier] = await db.select().from(nominationDossiers).where(eq(nominationDossiers.nominationId, blandine.id));
    expect(dossier).toMatchObject({ country: "Pays-Test", ficheStatus: "Complète", ficheDocId: "FICHEBLA0001" });
  });

  it("est re-jouable : un fichier retiré du Drive disparaît, rien n'est dupliqué", async () => {
    FOLDERS.PORBLA000001 = listing("PORTFOLIO-RUFINO", []);
    // Une pièce ajoutée à la main par la direction n'est pas concernée par le Drive.
    const [blandine] = await db
      .select({ id: nominations.id })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .where(eq(nominees.displayName, "Blandine RUFINO"));
    await db
      .insert(nominationDocuments)
      .values({ nominationId: blandine.id, kind: "other", name: "Ajout manuel", source: "link", url: "https://exemple.test/piece", position: 99 });
    const r = await importDossiersFromDrive(db, fakeFetch, "FAMILY0000001");
    expect(r.imported).toBe(2);
    const all = await db.select().from(nominationDocuments);
    expect(all.filter((d) => d.source === "drive").map((d) => d.driveFileId).sort()).toEqual(["FILECVBLA001", "FILEPHBLA001"]);
    expect(all.filter((d) => d.source === "link").map((d) => d.name)).toEqual(["Ajout manuel"]);
    await db.delete(nominationDocuments).where(eq(nominationDocuments.source, "link"));
    expect(await db.select().from(nominationDossiers)).toHaveLength(2);
  });

  it("ne réécrit pas une fiche complétée dans l'application", async () => {
    const [blandine] = await db
      .select({ id: nominations.id })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .where(eq(nominees.displayName, "Blandine RUFINO"));
    await db
      .update(nominationDossiers)
      .set({ presentation: "Texte complété par la direction.", country: "Gabon", editedAt: new Date() })
      .where(eq(nominationDossiers.nominationId, blandine.id));
    await importDossiersFromDrive(db, fakeFetch, "FAMILY0000001");
    const [d] = await db.select().from(nominationDossiers).where(eq(nominationDossiers.nominationId, blandine.id));
    expect(d).toMatchObject({ presentation: "Texte complété par la direction.", country: "Gabon", ficheDocId: "FICHEBLA0001" });
    // Les pièces du Drive restent synchronisées.
    expect((await db.select().from(nominationDocuments).where(eq(nominationDocuments.nominationId, blandine.id))).length).toBeGreaterThan(0);
  });

  it("refuse un dossier racine inaccessible avec un message clair", async () => {
    await expect(importDossiersFromDrive(db, fakeFetch, "INCONNU00001")).rejects.toThrow(/partagé/);
  });
});

describe("consultation du dossier", () => {
  it("respecte le périmètre, trace les ouvertures et alimente le suivi", async () => {
    const { consultationSummary, DossierError, getDossier, openDossierTarget, consultedPairs, FICHE_TARGET } = await import("@/lib/dossier-service");
    const { juryAssignments, users, dossierViews } = schema;
    const mk = async (email: string, role: schema.UserRole) =>
      (await db.insert(users).values({ email, name: email, role, status: "active" }).returning())[0];
    const juror = await mk("jure-dossier@example.org", "juror");
    const outsider = await mk("autre-dossier@example.org", "juror");
    const admin = await mk("admin-dossier@example.org", "admin");
    const [cat] = await db.select().from(categories).where(eq(categories.number, 18));
    await db.insert(juryAssignments).values({ userId: juror.id, categoryId: cat.id });
    const [blandine] = await db
      .select({ id: nominations.id })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .where(eq(nominees.displayName, "Blandine RUFINO"));
    const asJuror = { id: juror.id, role: "juror" as const };

    // Hors périmètre : même réponse qu'un dossier inexistant.
    await expect(getDossier(db, { id: outsider.id, role: "juror" }, blandine.id)).rejects.toBeInstanceOf(DossierError);
    expect((await getDossier(db, { id: admin.id, role: "admin" }, blandine.id))?.documents).toHaveLength(1);

    const before = await getDossier(db, asJuror, blandine.id);
    expect(before?.documents.map((d) => d.kind)).toEqual(["cv"]); // la photo n'est pas une pièce à examiner
    expect(consultationSummary(before)).toMatchObject({ available: true, total: 1, opened: 0, consulted: false });

    const cvUrl = await openDossierTarget(db, asJuror, blandine.id, before!.documents[0].id);
    expect(cvUrl).toBe("https://drive.google.com/file/d/FILECVBLA001/view");
    expect(await openDossierTarget(db, asJuror, blandine.id, FICHE_TARGET)).toBe("https://docs.google.com/document/d/FICHEBLA0001/preview");
    await openDossierTarget(db, asJuror, blandine.id, FICHE_TARGET);
    const views = await db.select().from(dossierViews).where(eq(dossierViews.userId, juror.id));
    expect(views.find((v) => v.target === FICHE_TARGET)?.count).toBe(2);

    expect(consultationSummary(await getDossier(db, asJuror, blandine.id))).toMatchObject({ opened: 1, ficheOpened: true, consulted: true });
    expect((await consultedPairs(db, cat.id)).has(`${blandine.id}:${juror.id}`)).toBe(true);

    // Une pièce d'une autre nomination ne peut pas être ouverte par ce biais.
    await expect(openDossierTarget(db, asJuror, blandine.id, "00000000-0000-0000-0000-000000000000")).rejects.toThrow(/introuvable/);
  });
});

describe("rapprochement des noms de dossier", () => {
  it("garde une parenthèse qui fait partie du nom et retire plusieurs parenthèses finales", async () => {
    const { candidateNames } = await import("@/lib/drive-import");
    expect(candidateNames("Le Reflet (Nathalie ZEMO)(Réseau des femmes lève-toi)")).toEqual([
      "Le Reflet (Nathalie ZEMO)(Réseau des femmes lève-toi)",
      "Le Reflet (Nathalie ZEMO)",
      "Le Reflet",
    ]);
    expect(candidateNames("Association X (AFPDD)")[0]).toBe("Association X (AFPDD)");
    expect(candidateNames("Audrey MENGUE")).toEqual(["Audrey MENGUE"]);
  });
});

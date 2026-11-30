/**
 * Lecture des dossiers de candidature publiés par l'organisation sur Google Drive (lecture seule)
 * et analyse des fiches techniques. Sans dépendance à Next.js.
 *
 * Organisation attendue (constatée sur le Drive « 02 — CATÉGORIES TECHNIQUES ») :
 *   <NN — FAMILLE> / <Catégorie officielle> / <Nom (Structure)> / FICHE TECHNIQUE DIWAA 2026 — … (Google Docs)
 *                                                               / Pièces justificatives / CV — ….pdf, Photo officielle — ….jpg
 *                                                               / (éventuel dossier de portfolio)
 */

import { cleanFicheText } from "./fiche-cleanup";

export type DriveItem = {
  name: string;
  kind: "folder" | "file" | "google-document" | "google-spreadsheets" | "google-presentation" | "unknown";
  id: string | null;
  children?: DriveItem[];
};

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");

/** Analyse la page « embeddedfolderview » d'un dossier public. */
export function parseFolderListing(html: string): { title: string; items: DriveItem[] } {
  const title = decode((html.match(/<title>([^<]*)<\/title>/) ?? [])[1] ?? "").trim();
  const items: DriveItem[] = [];
  const re = /<a href="([^"]+)"[^>]*>[\s\S]*?<div class="flip-entry-title">([^<]*)<\/div>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const href = decode(m[1]);
    const folder = href.match(/\/folders\/([\w-]+)/);
    const doc = href.match(/\/(file|document|spreadsheets|presentation)\/d\/([\w-]+)/);
    items.push({
      name: decode(m[2]).trim(),
      kind: folder ? "folder" : doc ? (doc[1] === "file" ? "file" : (`google-${doc[1]}` as DriveItem["kind"])) : "unknown",
      id: folder ? folder[1] : doc ? doc[2] : null,
    });
  }
  return { title, items };
}

export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

const DRIVE_ID = /^[\w-]{10,}$/;

export async function listFolder(fetcher: Fetcher, id: string) {
  if (!DRIVE_ID.test(id)) throw new Error(`Identifiant Drive invalide : ${id}`);
  const res = await fetcher(`https://drive.google.com/embeddedfolderview?id=${id}`);
  if (!res.ok) throw new Error(`Dossier Drive inaccessible (${res.status}) : vérifiez qu'il est partagé « tous les utilisateurs disposant du lien ».`);
  return parseFolderListing(await res.text());
}

/** Parcours récursif (profondeur limitée) avec un nombre de requêtes simultanées borné. */
export async function crawlFolder(fetcher: Fetcher, id: string, maxDepth = 4): Promise<{ title: string; items: DriveItem[] }> {
  const root = await listFolder(fetcher, id);
  async function expand(items: DriveItem[], depth: number) {
    const folders = items.filter((i) => i.kind === "folder" && i.id);
    for (let i = 0; i < folders.length; i += 6) {
      await Promise.all(
        folders.slice(i, i + 6).map(async (f) => {
          f.children = (await listFolder(fetcher, f.id!)).items;
          if (depth + 1 < maxDepth) await expand(f.children, depth + 1);
        }),
      );
    }
  }
  await expand(root.items, 0);
  return root;
}

export async function exportDocText(fetcher: Fetcher, docId: string) {
  if (!DRIVE_ID.test(docId)) throw new Error(`Identifiant de document invalide : ${docId}`);
  const res = await fetcher(`https://docs.google.com/document/d/${docId}/export?format=txt`);
  if (!res.ok) throw new Error(`Fiche inaccessible (${res.status}).`);
  return res.text();
}

/** « 02 — CATÉGORIES TECHNIQUES » → { order: 2, label: "Catégories techniques" }. */
export function familyFromTitle(title: string): { order: number | null; label: string } {
  const m = title.match(/^\s*(\d{1,2})\s*[—–-]\s*(.+)$/);
  const raw = (m ? m[2] : title).trim();
  const label = raw.charAt(0).toUpperCase() + raw.slice(1).toLocaleLowerCase("fr");
  return { order: m ? Number(m[1]) : null, label };
}

/** « Ernestine PEMBA NZOKOU (EBOTA Concept) » → nom sans la structure entre parenthèses finales. */
export function stripStructure(folderName: string) {
  return folderName.replace(/\s*\([^()]*\)\s*$/, "").trim();
}

/**
 * Noms possibles d'un dossier, du plus fidèle au plus réduit : le nom complet (une parenthèse peut faire partie
 * du nom officiel, ex. « … (AFPDD) »), puis en retirant une à une les parenthèses finales
 * (ex. « Le Reflet (Nathalie ZEMO)(Réseau des femmes lève-toi) » → « Le Reflet »).
 */
export function candidateNames(folderName: string): string[] {
  const names = [folderName.trim()];
  let current = folderName.trim();
  for (;;) {
    const next = stripStructure(current);
    if (next === current || next.length === 0) break;
    names.push(next);
    current = next;
  }
  return names;
}

export function classifyDocument(name: string): "cv" | "photo" | "portfolio" | "other" {
  const n = name.toLocaleLowerCase("fr");
  if (/^cv\b/.test(n)) return "cv";
  if (/^photo/.test(n)) return "photo";
  if (/portfolio|porfolio|book/.test(n)) return "portfolio";
  return "other";
}

/* ───────────── Fiche technique ───────────── */

/** Libellés du modèle de fiche DIWAA 2026 (liste fermée : tout le reste est une valeur). */
const LABELS = new Set([
  "ÉVÉNEMENT",
  "CATÉGORIE OFFICIELLE",
  "GRANDE FAMILLE",
  "NOM COMPLET",
  "STRUCTURE / MARQUE (LISTE OFFICIELLE)",
  "DOMAINE D'ACTIVITÉ",
  "AUTRE NOMINATION DIWAA 2026",
  "VISUEL DE NOMINATION",
  "PHOTO OFFICIELLE",
  "PAGE DE VOTE",
  "PIÈCES JUSTIFICATIVES",
  "AVANCEMENT",
  "PROFESSION / SPÉCIALITÉ",
  "COMPÉTENCES PRINCIPALES",
  "EXPÉRIENCES ET RÉALISATIONS",
  "CV",
  "PORTFOLIO",
  "SITE WEB PROFESSIONNEL",
  "PROJETS ET CRÉATIONS (LIENS)",
  "CERTIFICATIONS ET DISTINCTIONS",
]);

/** Rubriques utiles au jury, dans l'ordre d'affichage. Les autres (visuels, liens internes…) sont ignorées. */
export const JURY_FIELDS = [
  "PROFESSION / SPÉCIALITÉ",
  "COMPÉTENCES PRINCIPALES",
  "EXPÉRIENCES ET RÉALISATIONS",
  "PORTFOLIO",
  "SITE WEB PROFESSIONNEL",
  "PROJETS ET CRÉATIONS (LIENS)",
  "CERTIFICATIONS ET DISTINCTIONS",
  "AUTRE NOMINATION DIWAA 2026",
] as const;

const PLACEHOLDER = /^\[?\s*à compléter\s*\]?$/i;
/** Mentions types du modèle qui renvoient aux pièces : elles n'apportent rien au jury. */
const BOILERPLATE = /copie dans « Pièces justificatives »|^Sous-dossier « Pièces justificatives »$/;

export type ParsedFiche = {
  country: string | null;
  code: string | null;
  family: string | null;
  status: string | null;
  structure: string | null;
  domain: string | null;
  presentation: string | null;
  votePage: string | null;
  fields: { section: string; label: string; value: string }[];
  sources: string[];
};

export function parseFiche(text: string): ParsedFiche {
  const lines = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\t/g, " ").trim());

  // En-tête : couples « libellé / valeur » sur deux lignes.
  const headerValue = (label: string) => {
    const i = lines.findIndex((l) => l === label);
    if (i < 0) return null;
    const v = lines.slice(i + 1).find((l) => l.length > 0);
    return v && !PLACEHOLDER.test(v) ? v : null;
  };

  const values = new Map<string, { section: string; lines: string[] }>();
  const sources: string[] = [];
  let presentation: string | null = null;
  let section = "";
  let label: string | null = null;

  for (const line of lines) {
    if (line.startsWith("■")) {
      section = line.replace(/^■\s*/, "").trim();
      label = null;
      continue;
    }
    if (!section || line === "" || /^_{4,}$/.test(line)) continue;
    if (section === "SOURCES ET VÉRIFICATION") {
      sources.push(line);
      continue;
    }
    if (section === "PROFIL") {
      presentation = presentation ? `${presentation}\n${line}` : line;
      continue;
    }
    if (LABELS.has(line)) {
      label = line;
      if (!values.has(label)) values.set(label, { section, lines: [] });
      continue;
    }
    if (label) values.get(label)!.lines.push(line);
  }

  const clean = (key: string) => {
    const v = values.get(key)?.lines.filter((l) => !PLACEHOLDER.test(l) && !BOILERPLATE.test(l)) ?? [];
    return cleanFicheText(v.join("\n"));
  };

  return {
    country: headerValue("Pays"),
    code: headerValue("Code de nomination"),
    family: headerValue("Grande famille"),
    status: values.get("AVANCEMENT")?.lines[0] ?? null,
    structure: clean("STRUCTURE / MARQUE (LISTE OFFICIELLE)"),
    domain: clean("DOMAINE D'ACTIVITÉ"),
    presentation: cleanFicheText(presentation),
    votePage: clean("PAGE DE VOTE"),
    fields: JURY_FIELDS.flatMap((key) => {
      const value = clean(key);
      return value ? [{ section: values.get(key)!.section, label: key, value }] : [];
    }),
    sources,
  };
}

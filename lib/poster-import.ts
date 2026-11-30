/**
 * Import (re-jouable) des affiches officielles des nominations depuis le site public de vote.
 *
 * Le site n'est pas toujours à jour (nominations retirées, intitulés différents) : la liste officielle
 * reste celle de l'application. On ne crée rien ; on rattache une affiche à une nomination existante,
 * par le code de nomination d'abord, puis par le nom dans la même catégorie.
 * Sans dépendance à Next.js.
 */
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { DRIVE_NAME_ALIASES } from "../data/nominations-2026";
import { normalizeName } from "./data-integrity";
import { auditLogs, campaigns, categories, nominationPosters, nominations, nominees } from "./db/schema";
import type { AnyDb } from "./db/types";
import { candidateNames } from "./drive-import";

export const VOTE_PAGE_URL = "https://digiewomenawards.com/vote";
/** Seul hôte depuis lequel une image est téléchargée. */
const IMAGE_HOST = "zekin.me";
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const CONCURRENCY = 4;

export type SiteNominee = { siteId: string; pseudo: string; code: string; imageUrl: string; categoryName: string };

/** Extrait les nominations publiées dans la page de vote (données embarquées par le site). */
export function parseVotePage(html: string): SiteNominee[] {
  // Les données sont dans des chaînes JavaScript : on retire l'échappement des guillemets avant d'analyser.
  const text = html.replace(/\\"/g, '"');
  const re =
    /\{"id":"([0-9a-f-]{36})","pseudo":"(?:[^"\\]|\\.)*","keyword":"(?:[^"\\]|\\.)*","imageUrl":"(?:[^"\\]|\\.)*","category":\{"id":"[0-9a-f-]{36}","name":"(?:[^"\\]|\\.)*"\}/g;
  const found = new Map<string, SiteNominee>();
  for (const m of text.matchAll(re)) {
    try {
      const o = JSON.parse(`${m[0]}}`) as { id: string; pseudo: string; keyword: string; imageUrl: string; category: { name: string } };
      found.set(o.id, { siteId: o.id, pseudo: o.pseudo.trim(), code: o.keyword.trim(), imageUrl: o.imageUrl, categoryName: o.category.name });
    } catch {
      // Fragment illisible : ignoré, il apparaîtra comme « sans affiche » dans le rapport.
    }
  }
  return [...found.values()];
}

const comparable = (s: string) => normalizeName(s.replace(/[’‘]/g, "'"));

type OfficialNomination = { id: string; code: string | null; name: string; categoryNumber: number; categoryName: string };

/** Rattache chaque nomination officielle à au plus une entrée du site (et inversement). */
export function matchPosters(official: OfficialNomination[], site: SiteNominee[]) {
  const matches = new Map<string, SiteNominee>();
  const used = new Set<string>();
  const byCode = new Map<string, SiteNominee[]>();
  for (const s of site) {
    const k = s.code.toUpperCase();
    byCode.set(k, [...(byCode.get(k) ?? []), s]);
  }
  // 1. Code de nomination identique (et catégorie concordante).
  for (const n of official) {
    const hits = n.code ? (byCode.get(n.code.trim().toUpperCase()) ?? []) : [];
    const hit = hits.length === 1 && comparable(hits[0].categoryName) === comparable(n.categoryName) ? hits[0] : null;
    if (hit && !used.has(hit.siteId)) {
      matches.set(n.id, hit);
      used.add(hit.siteId);
    }
  }
  // 2. Même catégorie et même nom (le site ajoute souvent la structure entre parenthèses).
  for (const n of official) {
    if (matches.has(n.id)) continue;
    const target = comparable(n.name);
    const candidates = site.filter(
      (s) =>
        !used.has(s.siteId) &&
        comparable(s.categoryName) === comparable(n.categoryName) &&
        candidateNames(s.pseudo)
          .flatMap((name) => [name, DRIVE_NAME_ALIASES[name]].filter((x): x is string => Boolean(x)))
          .some((name) => comparable(name) === target),
    );
    if (candidates.length === 1) {
      matches.set(n.id, candidates[0]);
      used.add(candidates[0].siteId);
    }
  }
  return { matches, unusedSite: site.filter((s) => !used.has(s.siteId)) };
}

/**
 * Toutes les affiches suivent le même gabarit carré : la photo est dans le cadre de gauche.
 * Proportions mesurées sur les affiches 2026 (3000 × 3000 px).
 */
const PHOTO_FRAME = { left: 0.118, top: 0.445, size: 0.281 };

export async function renderPoster(source: Uint8Array) {
  const image = sharp(source, { limitInputPixels: 50_000_000 });
  const meta = await image.metadata();
  if (!meta.width || !meta.height) throw new Error("Image illisible.");
  const side = Math.min(meta.width, meta.height);
  const crop = {
    left: Math.round(side * PHOTO_FRAME.left),
    top: Math.round(side * PHOTO_FRAME.top),
    width: Math.round(side * PHOTO_FRAME.size),
    height: Math.round(side * PHOTO_FRAME.size),
  };
  const square = meta.width === meta.height;
  const thumb = await sharp(source)
    .rotate()
    .extract(square ? crop : { left: 0, top: 0, width: side, height: side })
    .resize(256, 256)
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  const poster = await sharp(source)
    .rotate()
    .resize(1400, 1400, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();
  return { thumb: new Uint8Array(thumb), poster: new Uint8Array(poster) };
}

export type BinaryFetcher = (url: string) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export type PosterImportReport = {
  published: number;
  matched: number;
  updated: number;
  unchanged: number;
  withoutPoster: string[];
  notInOfficialList: string[];
  failures: string[];
};

export async function importPostersFromSite(db: AnyDb, fetcher: BinaryFetcher, pageUrl = VOTE_PAGE_URL): Promise<PosterImportReport> {
  const page = await fetcher(pageUrl);
  if (!page.ok) throw new Error(`Page de vote inaccessible (${page.status}).`);
  const site = parseVotePage(await page.text());
  if (site.length === 0) throw new Error("Aucune nomination trouvée sur la page de vote : le format du site a peut-être changé.");

  const [campaign] = await db.select().from(campaigns).orderBy(sql`${campaigns.year} desc`).limit(1);
  if (!campaign) throw new Error("Aucune campagne : importez d'abord le référentiel.");
  const official = await db
    .select({
      id: nominations.id,
      code: nominations.externalCode,
      name: nominees.displayName,
      categoryNumber: categories.number,
      categoryName: categories.name,
    })
    .from(nominations)
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .where(eq(categories.campaignId, campaign.id))
    .orderBy(categories.number, nominations.position);

  const { matches, unusedSite } = matchPosters(official, site);
  const existing = new Map(
    (await db.select({ id: nominationPosters.nominationId, url: nominationPosters.sourceUrl }).from(nominationPosters)).map((p) => [p.id, p.url]),
  );
  const label = (n: OfficialNomination) => `${String(n.categoryNumber).padStart(2, "0")} · ${n.name}`;
  const report: PosterImportReport = {
    published: site.length,
    matched: matches.size,
    updated: 0,
    unchanged: 0,
    withoutPoster: official.filter((n) => !matches.has(n.id)).map(label),
    notInOfficialList: unusedSite.map((s) => `${s.pseudo} (${s.code}) · ${s.categoryName}`),
    failures: [],
  };

  const pending = official.filter((n) => {
    const s = matches.get(n.id);
    if (!s) return false;
    if (existing.get(n.id) === s.imageUrl) {
      report.unchanged++;
      return false;
    }
    return true;
  });

  // Quelques téléchargements en parallèle (les affiches source pèsent ~4 Mo) : l'import reste court.
  const importOne = async (n: OfficialNomination) => {
    const s = matches.get(n.id)!;
    try {
      const url = new URL(s.imageUrl);
      if (url.protocol !== "https:" || url.hostname !== IMAGE_HOST) throw new Error(`hôte d'image non autorisé (${url.hostname})`);
      const res = await fetcher(url.toString());
      if (!res.ok) throw new Error(`téléchargement impossible (${res.status})`);
      if (!(res.headers.get("content-type") ?? "").startsWith("image/")) throw new Error("le fichier n'est pas une image");
      const source = new Uint8Array(await res.arrayBuffer());
      if (source.length > MAX_SOURCE_BYTES) throw new Error("image trop lourde");
      const { thumb, poster } = await renderPoster(source);
      const values = {
        thumb,
        poster,
        sourceHash: createHash("sha256").update(source).digest("hex"),
        sourceUrl: s.imageUrl,
        sourceCode: s.code,
        syncedAt: new Date(),
      };
      await db
        .insert(nominationPosters)
        .values({ nominationId: n.id, ...values })
        .onConflictDoUpdate({ target: nominationPosters.nominationId, set: values });
      report.updated++;
    } catch (error) {
      report.failures.push(`${label(n)} : ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  for (let i = 0; i < pending.length; i += CONCURRENCY) {
    await Promise.all(pending.slice(i, i + CONCURRENCY).map(importOne));
  }

  await db.insert(auditLogs).values({
    actorId: null,
    action: "posters.imported",
    entityType: "campaign",
    entityId: campaign.id,
    metadata: { published: report.published, matched: report.matched, updated: report.updated, withoutPoster: report.withoutPoster.length },
  });
  return report;
}

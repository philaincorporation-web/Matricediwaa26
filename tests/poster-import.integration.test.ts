/**
 * Import des affiches officielles : un faux site de vote (même format de données embarquées que le vrai,
 * contenus fictifs) et des images synthétiques remplacent le réseau.
 */
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { importPostersFromSite, matchPosters, parseVotePage, VOTE_PAGE_URL, type BinaryFetcher } from "@/lib/poster-import";
import { getPoster, PosterError, posterUrls, removePoster, saveUploadedPoster } from "@/lib/poster-service";
import { MANUAL_POSTER_SOURCE, thumbnailCrop } from "@/lib/poster-frame";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { categories, nominationPosters, nominations, nominees } = schema;

const CAT4 = "Incubateur africain digital de l'année";
const CAT6 = "Femme artiste africaine chanteuse digitale de l'année";
const entry = (id: number, pseudo: string, keyword: string, imageUrl: string, category: string) => ({
  id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
  pseudo,
  keyword,
  imageUrl,
  category: { id: `10000000-0000-4000-8000-${category.length.toString().padStart(12, "0")}`, name: category },
  voteCount: 12,
});
const SITE = [
  entry(1, "ActivSpaces", "TST01-1", "https://zekin.me/public/nominees/images/a.png", CAT4),
  // Code différent, nom suivi d'une structure : rattaché par le nom dans la même catégorie.
  entry(2, "CTIC Dakar (Structure fictive)", "ctic-dakar", "https://zekin.me/public/nominees/images/b.png", CAT4),
  // Absente de la liste officielle : ignorée.
  entry(3, "Nominée retirée", "TST09-1", "https://zekin.me/public/nominees/images/c.png", CAT4),
  // Bon code mais autre catégorie : jamais rattachée.
  entry(4, "DigiFemmes CI", "TST03-1", "https://zekin.me/public/nominees/images/d.png", CAT6),
  // Hôte d'image non autorisé.
  entry(5, "Espoir La Tigresse", "TST04-1", "https://autre-site.example/e.png", CAT6),
];
// Comme sur le vrai site : les données sont une chaîne JavaScript (guillemets échappés, « & » en \u0026).
const page = (items: unknown[]) =>
  `<html><body><script>self.__next_f.push([1,${JSON.stringify(JSON.stringify({ nominees: items })).replace(/&/g, "\\u0026")}])</script></body></html>`;

/** Affiche synthétique 600 × 600 : fond sombre, carré rouge dans le cadre photo du gabarit officiel. */
async function syntheticPoster() {
  const red = await sharp({ create: { width: 150, height: 150, channels: 3, background: "#e00000" } }).png().toBuffer();
  return sharp({ create: { width: 600, height: 600, channels: 3, background: "#072e30" } })
    .composite([{ input: red, left: 80, top: 278 }])
    .png()
    .toBuffer();
}

let image: Buffer;
let downloads: string[] = [];
const fetcher: BinaryFetcher = async (url) => {
  const isPage = url === VOTE_PAGE_URL;
  if (!isPage) downloads.push(url);
  const body = isPage ? Buffer.from(page(SITE)) : image;
  return {
    ok: true,
    status: 200,
    headers: { get: (n: string) => (n.toLowerCase() === "content-type" ? (isPage ? "text/html" : "image/png") : null) },
    text: async () => body.toString("utf8"),
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer,
  };
};

const nominationOf = async (categoryNumber: number, name: string) => {
  const [row] = await db
    .select({ id: nominations.id })
    .from(nominations)
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .where(and(eq(categories.number, categoryNumber), eq(nominees.displayName, name)));
  return row.id;
};

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await importReferential(db);
  image = await syntheticPoster();
  await db.update(nominations).set({ externalCode: "TST01-1" }).where(eq(nominations.id, await nominationOf(4, "ActivSpaces")));
  await db.update(nominations).set({ externalCode: "TST03-1" }).where(eq(nominations.id, await nominationOf(4, "DigiFemmes CI")));
  await db.update(nominations).set({ externalCode: "TST04-1" }).where(eq(nominations.id, await nominationOf(6, "Espoir La Tigresse")));
}, 60_000);

describe("lecture de la page de vote", () => {
  it("retrouve les nominations embarquées et décode les caractères échappés", () => {
    const parsed = parseVotePage(page([entry(7, "A & B", "X1", "https://zekin.me/i.png", "IA, cybersécurité & Data")]));
    expect(parsed).toEqual([
      { siteId: expect.any(String), pseudo: "A & B", code: "X1", imageUrl: "https://zekin.me/i.png", categoryName: "IA, cybersécurité & Data" },
    ]);
  });

  it("ne rattache jamais deux nominations à la même affiche", () => {
    const official = [
      { id: "n1", code: "C1", name: "Awa", categoryNumber: 1, categoryName: "Cat" },
      { id: "n2", code: null, name: "Awa", categoryNumber: 1, categoryName: "Cat" },
    ];
    const site = [{ siteId: "s1", pseudo: "Awa", code: "C1", imageUrl: "", categoryName: "Cat" }];
    const { matches } = matchPosters(official, site);
    expect([...matches.keys()]).toEqual(["n1"]);
  });
});

describe("import des affiches", () => {
  it("rattache par code puis par nom, ignore ce qui n'est pas dans la liste officielle", async () => {
    const r = await importPostersFromSite(db, fetcher);
    expect(r.published).toBe(5);
    expect(r.matched).toBe(3);
    expect(r.updated).toBe(2);
    expect(r.notInOfficialList).toEqual([
      `Nominée retirée (TST09-1) · ${CAT4}`,
      `DigiFemmes CI (TST03-1) · ${CAT6}`,
    ]);
    expect(r.withoutPoster).toContain("04 · DigiFemmes CI");
    expect(r.withoutPoster).toContain("06 · Syntyche Esther MABIKA");
    expect(r.failures).toEqual(["06 · Espoir La Tigresse : hôte d'image non autorisé (autre-site.example)"]);
    expect(downloads.every((u) => u.startsWith("https://zekin.me/"))).toBe(true);
  });

  it("recadre la vignette sur la photo et réduit l'affiche", async () => {
    const id = await nominationOf(4, "ActivSpaces");
    const thumb = await getPoster(db, id, "thumb");
    const full = await getPoster(db, id, "full");
    const t = await sharp(Buffer.from(thumb!.data)).metadata();
    expect([t.width, t.height, t.format]).toEqual([256, 256, "jpeg"]);
    const { data } = await sharp(Buffer.from(thumb!.data)).extract({ left: 128, top: 128, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(200); // rouge : le centre de la vignette est bien dans le cadre photo
    expect(data[1]).toBeLessThan(60);
    expect((await sharp(Buffer.from(full!.data)).metadata()).width).toBe(600); // jamais agrandie
    expect(posterUrls(id, thumb!.hash)?.thumb).toMatch(new RegExp(`^/api/posters/${id}\\?taille=vignette&v=[0-9a-f]{12}$`));
  });

  it("est re-jouable sans retélécharger les affiches inchangées", async () => {
    downloads = [];
    const r = await importPostersFromSite(db, fetcher);
    expect(r).toMatchObject({ matched: 3, updated: 0, unchanged: 2 });
    expect(downloads).toEqual([]);
    expect((await db.select().from(nominationPosters)).length).toBe(2);
  });
});

describe("affiche envoyée à la main", () => {
  const jpeg = async (w: number, h: number) =>
    new Uint8Array(await sharp({ create: { width: w, height: h, channels: 3, background: "#123456" } }).jpeg().toBuffer());
  const meta = { ip: null };
  let sa: { id: string; role: "super_admin" };
  let juror: { id: string; role: "juror" };

  beforeAll(async () => {
    const [a] = await db.insert(schema.users).values({ email: "sa-aff@example.org", name: "SA", role: "super_admin", status: "active" }).returning();
    const [j] = await db.insert(schema.users).values({ email: "jure-aff@example.org", name: "Juré", role: "juror", status: "active" }).returning();
    sa = { id: a.id, role: "super_admin" };
    juror = { id: j.id, role: "juror" };
  });

  it("cadre la pastille sur la photo d'une affiche carrée, sinon vers le haut de l'image", () => {
    expect(thumbnailCrop(3000, 3000)).toEqual({ left: 354, top: 1335, size: 843 });
    expect(thumbnailCrop(1000, 2000)).toEqual({ left: 0, top: 150, size: 1000 });
    expect(thumbnailCrop(2000, 1000)).toEqual({ left: 500, top: 0, size: 1000 });
  });

  it("est réservée à la direction, en JPEG uniquement", async () => {
    const id = await nominationOf(4, "ActivSpaces");
    const files = { thumb: await jpeg(256, 256), poster: await jpeg(1400, 1400) };
    await expect(saveUploadedPoster(db, juror, id, files, meta)).rejects.toBeInstanceOf(PosterError);
    const png = new Uint8Array(await sharp({ create: { width: 10, height: 10, channels: 3, background: "#fff" } }).png().toBuffer());
    await expect(saveUploadedPoster(db, sa, id, { thumb: png, poster: files.poster }, meta)).rejects.toThrow(/JPEG/);
  });

  it("remplace l'affiche importée et n'est pas écrasée par un nouvel import", async () => {
    const id = await nominationOf(4, "ActivSpaces");
    const poster = await jpeg(1400, 1400);
    await saveUploadedPoster(db, sa, id, { thumb: await jpeg(256, 256), poster }, meta);
    const [row] = await db.select().from(nominationPosters).where(eq(nominationPosters.nominationId, id));
    expect(row.sourceUrl).toBe(MANUAL_POSTER_SOURCE);
    expect(Buffer.from(row.poster).equals(Buffer.from(poster))).toBe(true);

    downloads = [];
    const r = await importPostersFromSite(db, fetcher);
    expect(r.keptManual).toBe(1);
    const [after] = await db.select().from(nominationPosters).where(eq(nominationPosters.nominationId, id));
    expect(after.sourceUrl).toBe(MANUAL_POSTER_SOURCE);
    const actions = (await db.select({ a: schema.auditLogs.action }).from(schema.auditLogs)).map((l) => l.a);
    expect(actions).toContain("poster.uploaded");
  });

  it("peut être retirée", async () => {
    const id = await nominationOf(4, "ActivSpaces");
    await removePoster(db, sa, id, meta);
    expect(await getPoster(db, id, "thumb")).toBeNull();
    await expect(removePoster(db, sa, id, meta)).rejects.toThrow(/pas d'affiche/);
  });
});

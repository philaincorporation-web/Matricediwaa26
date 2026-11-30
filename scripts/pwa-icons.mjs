/**
 * Génère les icônes de l'application installable (PWA) à partir du logo officiel.
 * Usage : node scripts/pwa-icons.mjs   (à relancer seulement si le logo change)
 * Le mot « DIWAA » (avec son étoile) est extrait du logo : le logo complet serait illisible à 60 px.
 */
import { mkdirSync } from "node:fs";
import sharp from "sharp";

const NIGHT = "#072e30";
const OUT = "public/pwa";
mkdirSync(OUT, { recursive: true });

const word = await sharp("public/brand/diwaa-logo.png").extract({ left: 12, top: 182, width: 516, height: 94 }).trim().toBuffer();

/** Mot doré centré sur fond nuit ; `ratio` = largeur du mot / côté de l'icône. */
async function icon(file, side, ratio) {
  const mark = await sharp(word).resize(Math.round(side * ratio)).toBuffer();
  await sharp({ create: { width: side, height: side, channels: 4, background: NIGHT } })
    .composite([{ input: mark, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toFile(`${OUT}/${file}`);
}

await icon("icon-192.png", 192, 0.78);
await icon("icon-512.png", 512, 0.78);
// Android découpe l'icône (cercle, goutte…) : le mot reste dans la zone sûre (80 % central).
await icon("maskable-512.png", 512, 0.6);
await icon("apple-touch-icon.png", 180, 0.74);

// Badge de la barre d'état Android : silhouette blanche sur fond transparent.
const alpha = await sharp(word).resize(84).extractChannel("alpha").toBuffer();
const { width, height } = await sharp(alpha).metadata();
const white = await sharp({ create: { width, height, channels: 3, background: "#ffffff" } }).joinChannel(alpha).png().toBuffer();
await sharp({ create: { width: 96, height: 96, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: white, gravity: "center" }])
  .png({ compressionLevel: 9 })
  .toFile(`${OUT}/badge-96.png`);

console.log("✔ Icônes générées dans", OUT);

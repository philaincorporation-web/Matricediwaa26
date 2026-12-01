/**
 * Import (re-jouable) des affiches officielles depuis le site public de vote.
 * Usage : npm run db:import-posters
 * Ne crée aucune nomination : seules les nominations de la liste officielle reçoivent une affiche.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../lib/db/schema";
import { importPostersFromSite, type BinaryFetcher } from "../lib/poster-import";

const fetcher: BinaryFetcher = (url) => fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (DIWAA jury import)" },
    // Pas de redirection : seul le site officiel vérifié est lu.
    redirect: "error",
  });

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante.");
  // keepAlive : la connexion reste ouverte pendant les téléchargements (plusieurs minutes).
  const pool = new Pool({ connectionString: url, max: 1, keepAlive: true });
  pool.on("error", (e) => console.error("Connexion à la base interrompue :", e.message));
  const db = drizzle(pool, { schema });

  const r = await importPostersFromSite(db, fetcher);
  console.log(`✔ ${r.matched} affiche(s) rattachée(s) sur ${r.published} publiée(s) · ${r.updated} mise(s) à jour · ${r.unchanged} inchangée(s)${r.keptManual ? ` · ${r.keptManual} envoyée(s) à la main, conservée(s)` : ""}`);
  const section = (title: string, list: string[]) => {
    if (list.length === 0) return;
    console.log(`\n${title} (${list.length})`);
    for (const l of list) console.log(`  · ${l}`);
  };
  section("⚠ Nominations officielles sans affiche sur le site", r.withoutPoster);
  section("ℹ Publiées sur le site mais absentes de la liste officielle (ignorées)", r.notInOfficialList);
  section("⚠ Échecs", r.failures);
  await pool.end();
  if (r.failures.length > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

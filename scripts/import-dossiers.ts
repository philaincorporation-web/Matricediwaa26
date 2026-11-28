/**
 * Import (re-jouable) des dossiers de candidature depuis le Drive public de l'organisation.
 * Usage : npm run db:import-dossiers -- <idDossierFamille> [<idDossierFamille> …]
 * Exemple : « 02 — CATÉGORIES TECHNIQUES » = 1u7P8eVDvJfawYShOa0HrNAClz9uuWuno
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../lib/db/schema";
import { importDossiersFromDrive } from "../lib/dossier-import";
import type { Fetcher } from "../lib/drive-import";

const fetcher: Fetcher = (url) => fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (DIWAA jury import)" } });

async function main() {
  const ids = process.argv.slice(2);
  if (ids.length === 0) throw new Error("Indiquez au moins un identifiant de dossier Drive.");
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante.");
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });

  for (const id of ids) {
    const r = await importDossiersFromDrive(db, fetcher, id);
    console.log(`\n══ ${r.family} — ${r.imported} dossier(s) importé(s)`);
    for (const c of r.categories) console.log(`  ${String(c.number).padStart(2, "0")} ${c.name} : ${c.matched}/${c.dossiers}`);
    const section = (title: string, list: string[]) => {
      if (list.length === 0) return;
      console.log(`\n  ${title} (${list.length})`);
      for (const l of list) console.log(`    · ${l}`);
    };
    section("⚠ Dossiers non rattachés", r.unmatchedFolders);
    section("⚠ Nominations sans dossier dans ce Drive", r.nominationsWithoutDossier);
    section("ℹ Dossiers sans pièce justificative", r.withoutDocuments);
    section("ℹ Fiches incomplètes", r.ficheProblems);
    section("⚠ Structure différente selon la catégorie", r.structureMismatches);
  }
  await pool.end();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

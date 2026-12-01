/**
 * Applique la grille par famille aux évaluations déjà enregistrées de la dernière campagne.
 *   npm run db:apply-matrix -- --dry-run   (aperçu, rien n'est écrit)
 *   npm run db:apply-matrix
 */
import { desc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../lib/db/schema";
import { applyFamilyMatrix } from "../lib/matrix-update";

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL_UNPOOLED manquant.");
  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });
  try {
    const [campaign] = await db.select().from(schema.campaigns).orderBy(desc(schema.campaigns.year)).limit(1);
    const report = await applyFamilyMatrix(db, campaign.id, { dryRun: process.argv.includes("--dry-run") });
    console.log(JSON.stringify({ campaign: campaign.name, status: campaign.status, ...report }));
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

/**
 * DÉVELOPPEMENT UNIQUEMENT : crée des comptes de test actifs (Super Admin, juré et présidente affectés à toutes
 * les catégories) et une session pour chacun, afin de vérifier les pages connectées.
 * Refuse de s'exécuter si DATABASE_URL ne pointe pas vers la branche de dev déclarée.
 * Écrit les jetons dans le fichier passé en argument (jamais affichés).
 */
import { writeFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { SESSION_TTL_MS } from "../../lib/auth/constants";
import { generateToken, hashToken } from "../../lib/auth/tokens";
import * as schema from "../../lib/db/schema";

const { users, sessions, categories, juryAssignments } = schema;

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("Usage : tsx scripts/dev/test-sessions.ts <fichier-de-sortie>");
  const devHost = process.env.DEV_DB_HOST_GUARD;
  const url = process.env.DATABASE_URL_UNPOOLED ?? "";
  // Comparaison exacte du nom d'hôte : une adresse qui contiendrait seulement ce texte est refusée.
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  // Nom d'hôte complet, ou identifiant du point d'accès Neon (premier élément du nom d'hôte).
  const endpoint = host.split(".")[0].replace(/-pooler$/, "");
  if (!devHost || (host !== devHost && endpoint !== devHost)) throw new Error("Garde : base de dev non confirmée.");

  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });
  const accounts = [
    { email: "superadmin.test@example.invalid", name: "Test Super Admin (dev)", role: "super_admin" as const },
    { email: "jure.test@example.invalid", name: "Test Juré (dev)", role: "juror" as const },
    { email: "presidente.test@example.invalid", name: "Test Présidente (dev)", role: "jury_president" as const },
  ];
  const tokens: Record<string, string> = {};
  for (const a of accounts) {
    await db.insert(users).values({ ...a, status: "active" }).onConflictDoNothing();
    const [u] = await db.select().from(users).where(sql`lower(${users.email}) = ${a.email}`);
    if (a.role !== "super_admin") {
      const cats = await db.select({ id: categories.id }).from(categories);
      await db.insert(juryAssignments).values(cats.map((c) => ({ userId: u.id, categoryId: c.id }))).onConflictDoNothing();
    }
    await db.delete(sessions).where(eq(sessions.userId, u.id));
    const token = generateToken();
    await db.insert(sessions).values({ tokenHash: hashToken(token), userId: u.id, expiresAt: new Date(Date.now() + SESSION_TTL_MS) });
    tokens[a.role] = token;
  }
  writeFileSync(out, JSON.stringify(tokens));
  console.log("✔ Comptes et sessions de test prêts.");
  await pool.end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });

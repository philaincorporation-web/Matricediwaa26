/**
 * Import idempotent du référentiel officiel DIWAA 2026 + création du premier Super Admin.
 * Usage : npm run db:seed
 * Variables : DATABASE_URL, SEED_SUPERADMIN_EMAIL, SEED_SUPERADMIN_NAME, APP_URL (facultatif).
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { ANNOUNCED_TOTAL } from "../data/nominations-2026";
import { ACTIVATION_TTL_MS } from "../lib/auth/constants";
import { generateToken, hashToken } from "../lib/auth/tokens";
import * as schema from "../lib/db/schema";
import { importReferential } from "../lib/referential";

const { accountTokens, auditLogs, users } = schema;

async function main() {
  const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL manquante.");

  const pool = new Pool({ connectionString: url, max: 1 });
  const db = drizzle(pool, { schema });

  const { campaign, createdNominations, report } = await importReferential(db);
  console.log(`✔ ${campaign.name} — ${createdNominations} nomination(s) créée(s) lors de cet import.`);

  // Premier Super Admin
  const email = process.env.SEED_SUPERADMIN_EMAIL?.trim().toLowerCase();
  const name = process.env.SEED_SUPERADMIN_NAME?.trim();
  if (email && name) {
    const [existing] = await db.select().from(users).where(sql`lower(${users.email}) = ${email}`);
    if (existing?.status === "active") {
      console.log(`✔ Super Admin déjà actif : ${email}`);
    } else {
      const userId =
        existing?.id ??
        (await db.insert(users).values({ email, name, role: "super_admin", status: "invited" }).returning({ id: users.id }))[0]
          .id;
      await db
        .update(accountTokens)
        .set({ usedAt: new Date() })
        .where(and(eq(accountTokens.userId, userId), isNull(accountTokens.usedAt)));
      const token = generateToken();
      await db.insert(accountTokens).values({
        tokenHash: hashToken(token),
        userId,
        purpose: "activation",
        expiresAt: new Date(Date.now() + ACTIVATION_TTL_MS),
      });
      await db
        .insert(auditLogs)
        .values({ actorId: null, action: "account.bootstrap_super_admin", entityType: "user", entityId: userId });
      const origin = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
      console.log(`✔ Lien d'activation du Super Admin (${email}), valable 72 h :\n  ${origin}/activation/${token}`);
    }
  } else {
    console.log("ℹ SEED_SUPERADMIN_EMAIL / SEED_SUPERADMIN_NAME absents : aucun Super Admin créé.");
  }

  console.log("\n── Rapport d'intégrité du référentiel ──");
  console.log(`Catégories : ${report.categoryCount}`);
  console.log(`Nominations transcrites : ${report.nominationCount} (annoncé dans la source : ${ANNOUNCED_TOTAL})`);
  console.log(`Nominé(e)s distinct(e)s : ${report.uniqueNomineeCount}`);
  if (report.nominationCount !== ANNOUNCED_TOTAL) {
    console.log(
      `⚠ Écart de ${report.nominationCount - ANNOUNCED_TOTAL} avec le total annoncé : à faire confirmer par l'organisation.`,
    );
  }
  console.log("Présent(e)s dans plusieurs catégories :");
  for (const n of report.multiCategoryNominees) console.log(`  · ${n.name} → ${n.categories.join(", ")}`);

  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * Corrections de noms validées : la fiche existante est renommée, jamais dupliquée.
 */
import { PGlite } from "@electric-sql/pglite";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { normalizeName } from "@/lib/data-integrity";
import * as schema from "@/lib/db/schema";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { nominations, nominees } = schema;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await importReferential(db);
}, 60_000);

describe("corrections de noms", () => {
  it("renomme la fiche d'une base importée avant la correction, sans en créer une autre", async () => {
    // Situation d'une base importée avec l'ancienne orthographe.
    const [fiche] = await db
      .update(nominees)
      .set({ displayName: "Bussine MBADING", normalizedName: normalizeName("Bussine MBADING") })
      .where(eq(nominees.normalizedName, normalizeName("Bussine MBADINGA")))
      .returning();
    const before = (await db.select({ n: count() }).from(nominations))[0].n;

    await importReferential(db);

    const [after] = await db.select().from(nominees).where(eq(nominees.id, fiche.id));
    expect(after.displayName).toBe("Bussine MBADINGA");
    expect((await db.select().from(nominees).where(eq(nominees.normalizedName, normalizeName("Bussine MBADING")))).length).toBe(0);
    expect((await db.select({ n: count() }).from(nominations))[0].n).toBe(before);
    expect((await db.select().from(nominees).where(eq(nominees.displayName, "Deborah LUKALU"))).length).toBe(1);
  });
});

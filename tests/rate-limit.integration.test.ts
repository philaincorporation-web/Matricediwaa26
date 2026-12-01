/**
 * Limitation des tentatives de connexion et d'activation : comptage avant la vérification du mot de passe,
 * adresse IP inconnue comptée elle aussi, ménage des anciennes tentatives.
 */
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/lib/db/schema";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const s = await import("@/lib/db/schema");
  return { db: drizzle(new PGlite(), { schema: s }) };
});

const { ACTIVATION_KEY, ACTIVATION_LIMITS, LOGIN_LIMITS, markAttemptSucceeded, pruneLoginAttempts, reserveAttempt } = await import("@/lib/auth/rate-limit");
const db = (await import("@/lib/db")).db as unknown as import("drizzle-orm/pglite").PgliteDatabase<typeof schema>;
const { loginAttempts } = schema;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
}, 60_000);

describe("limitation des tentatives", () => {
  it("des tentatives simultanées sur une même adresse ne dépassent pas la limite", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => reserveAttempt("cible@example.org", "203.0.113.5")));
    expect(results.filter((r) => r !== null)).toHaveLength(LOGIN_LIMITS.perKey);
  });

  it("une connexion réussie ne compte pas comme un échec", async () => {
    const id = await reserveAttempt("ok@example.org", "203.0.113.6");
    await markAttemptSucceeded(id!);
    for (let i = 0; i < LOGIN_LIMITS.perKey; i++) expect(await reserveAttempt("ok@example.org", "203.0.113.6")).not.toBeNull();
    expect(await reserveAttempt("ok@example.org", "203.0.113.6")).toBeNull();
  });

  it("une même adresse IP est limitée, quel que soit l'e-mail essayé", async () => {
    const ip = "198.51.100.7";
    const results = await Promise.all(Array.from({ length: LOGIN_LIMITS.perIp + 5 }, (_, i) => reserveAttempt(`x${i}@example.org`, ip)));
    expect(results.filter((r) => r !== null)).toHaveLength(LOGIN_LIMITS.perIp);
  });

  it("sans adresse IP, les tentatives passent par un compteur commun", async () => {
    const results = [];
    for (let i = 0; i < LOGIN_LIMITS.withoutIp + 3; i++) results.push(await reserveAttempt(`sans-ip-${i}@example.org`, null));
    expect(results.filter((r) => r !== null)).toHaveLength(LOGIN_LIMITS.withoutIp);
  });

  it("les liens d'activation sont limités par adresse IP", async () => {
    const results = [];
    for (let i = 0; i < ACTIVATION_LIMITS.perIp + 2; i++) results.push(await reserveAttempt(ACTIVATION_KEY, "192.0.2.9", ACTIVATION_LIMITS));
    expect(results.filter((r) => r !== null)).toHaveLength(ACTIVATION_LIMITS.perIp);
  });

  it("les tentatives de plus de 30 jours sont supprimées", async () => {
    const [old] = await db.insert(loginAttempts).values({ email: "ancien@example.org", ip: null, success: false, createdAt: new Date(Date.now() - 31 * 86_400_000) }).returning();
    await pruneLoginAttempts();
    expect(await db.select().from(loginAttempts).where(eq(loginAttempts.id, old.id))).toEqual([]);
    expect((await db.select().from(loginAttempts)).length).toBeGreaterThan(0);
  });
});

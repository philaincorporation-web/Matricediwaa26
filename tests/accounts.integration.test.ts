/**
 * Statut des comptes (suspension, révocation, réactivation). Le module dépend de Next (session, en-têtes) :
 * ces dépendances sont remplacées par une base PGlite et des doublures.
 */
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as schema from "@/lib/db/schema";

const { revoked } = vi.hoisted(() => ({ revoked: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/db", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const s = await import("@/lib/db/schema");
  return { db: drizzle(new PGlite(), { schema: s }) };
});
vi.mock("@/lib/request-meta", () => ({ getRequestMeta: async () => ({ ip: null }) }));
vi.mock("@/lib/auth/session", () => ({ revokeAllSessions: async (id: string) => void revoked.push(id) }));

const { AccountError, setAccountStatus } = await import("@/lib/accounts");
const db = (await import("@/lib/db")).db as unknown as import("drizzle-orm/pglite").PgliteDatabase<typeof schema>;
const { auditLogs, users } = schema;

type Actor = Parameters<typeof setAccountStatus>[0];
let sa: Actor;
let president: Actor;

async function makeUser(role: schema.UserRole, email: string, status: schema.AccountStatus, withPassword = true) {
  const [u] = await db
    .insert(users)
    .values({ email, name: email.split("@")[0], role, status, passwordHash: withPassword ? "hash-de-test" : null })
    .returning();
  return u;
}
const asActor = (u: typeof users.$inferSelect) => ({ id: u.id, role: u.role, name: u.name, email: u.email, avatarUrl: null }) as unknown as Actor;
const statusOf = async (id: string) => (await db.select({ s: users.status }).from(users).where(eq(users.id, id)))[0].s;

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  sa = asActor(await makeUser("super_admin", "sa@example.org", "active"));
  president = asActor(await makeUser("jury_president", "pres@example.org", "active"));
}, 60_000);

describe("réactivation d'un compte révoqué", () => {
  it("rend l'accès à un compte qui avait déjà été activé", async () => {
    const juror = await makeUser("juror", "jure@example.org", "active");
    await setAccountStatus(sa, juror.id, "revoked");
    expect(await statusOf(juror.id)).toBe("revoked");
    expect(revoked).toContain(juror.id);

    await setAccountStatus(president, juror.id, "active");
    expect(await statusOf(juror.id)).toBe("active");
    const logs = await db.select().from(auditLogs).where(eq(auditLogs.entityId, juror.id));
    expect(logs.at(-1)).toMatchObject({ action: "account.active", actorId: president.id, metadata: { from: "revoked", to: "active" } });
  });

  it("remet en « invité » un compte révoqué avant d'avoir été activé", async () => {
    const invited = await makeUser("juror", "invite@example.org", "revoked", false);
    await setAccountStatus(sa, invited.id, "active");
    expect(await statusOf(invited.id)).toBe("invited");
  });

  it("un compte révoqué ne peut qu'être réactivé", async () => {
    const r = await makeUser("juror", "rev@example.org", "revoked");
    await expect(setAccountStatus(sa, r.id, "suspended")).rejects.toThrow(/déjà révoqué/);
    await expect(setAccountStatus(sa, r.id, "revoked")).rejects.toBeInstanceOf(AccountError);
  });

  it("seul un Super Admin réactive un Super Admin", async () => {
    const other = await makeUser("super_admin", "sa2@example.org", "revoked");
    await expect(setAccountStatus(president, other.id, "active")).rejects.toThrow(/Super Admin/);
    await setAccountStatus(sa, other.id, "active");
    expect(await statusOf(other.id)).toBe("active");
  });
});

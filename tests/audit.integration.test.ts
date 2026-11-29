import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { AUDIT_ACTIONS, csvCell, describeDetails } from "@/lib/audit-labels";
import {
  AuditAccessError,
  countAuditLogs,
  exportAuditCsv,
  failedLoginSummary,
  listAuditLogs,
} from "@/lib/audit-service";
import * as schema from "@/lib/db/schema";
import { reopenEvaluation, saveEvaluation, setCampaignStatus, setSpecificCriterion, type Actor } from "@/lib/evaluation-service";
import { declareRecusal } from "@/lib/recusal-service";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { auditLogs, categories, evaluations, juryAssignments, loginAttempts, nominations, users } = schema;
const meta = { ip: "203.0.113.7" };
const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 };

let sa: Actor;
let admin: Actor;
let juror: Actor;

async function makeUser(role: schema.UserRole, email: string, name: string): Promise<Actor> {
  const [u] = await db.insert(users).values({ email, name, role, status: "active" }).returning();
  return { id: u.id, role };
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  sa = await makeUser("super_admin", "sa@example.org", "Awa Super");
  admin = await makeUser("admin", "admin@example.org", "Binta Admin");
  juror = await makeUser("juror", "j@example.org", "Chloé Juré");

  const [cat] = await db.select().from(categories).where(eq(categories.number, 4));
  const ids = (await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, cat.id)).orderBy(asc(nominations.position))).map((n) => n.id);
  await db.insert(juryAssignments).values({ userId: juror.id, categoryId: cat.id });
  await setCampaignStatus(db, sa, campaign.id, "open", meta);
  await setSpecificCriterion(db, sa, cat.id, { label: "Accompagnement des startups", description: null }, meta);
  await saveEvaluation(db, juror, { nominationId: ids[0], scores: FULL, comment: null, mode: "submit" }, meta);
  const [ev] = await db.select().from(evaluations).where(eq(evaluations.jurorId, juror.id));
  await reopenEvaluation(db, sa, ev.id, "Erreur de saisie signalée par la jurée", meta);
  await declareRecusal(db, juror, { nominationId: ids[1], reason: "Ancienne collaboratrice" }, meta);

  await db.insert(loginAttempts).values([
    { email: "inconnu@example.org", success: false },
    { email: "inconnu@example.org", success: false },
    { email: "j@example.org", success: false },
    { email: "j@example.org", success: true },
  ]);
}, 60_000);

describe("accès", () => {
  it("est réservé au Super Admin", async () => {
    await expect(listAuditLogs(db, admin)).rejects.toBeInstanceOf(AuditAccessError);
    await expect(listAuditLogs(db, juror)).rejects.toBeInstanceOf(AuditAccessError);
    await expect(exportAuditCsv(db, admin, {}, meta)).rejects.toBeInstanceOf(AuditAccessError);
  });
});

describe("lecture", () => {
  it("présente les entrées en clair, de la plus récente à la plus ancienne", async () => {
    const { entries } = await listAuditLogs(db, sa);
    expect(entries[0]).toMatchObject({
      action: "jury.recusal_declared",
      actionLabel: "Récusation déclarée",
      actor: { name: "Chloé Juré" },
    });
    expect(entries[0].entityLabel).toMatch(/\(catégorie 04\)$/);
    expect(entries[0].details).toContain("motif : Ancienne collaboratrice");
    for (let i = 1; i < entries.length; i++) expect(entries[i].id).toBeLessThan(entries[i - 1].id);
  });

  it("décrit une réouverture avec la nominée, le juré et le motif, sans note", async () => {
    const { entries } = await listAuditLogs(db, sa, { group: "evaluations" });
    const reopened = entries.find((e) => e.action === "evaluation.reopened")!;
    expect(reopened.sensitive).toBe(true);
    expect(reopened.entityLabel).toMatch(/— juré : Chloé Juré$/);
    expect(reopened.details).toBe("Motif : Erreur de saisie signalée par la jurée");
    expect(JSON.stringify(entries)).not.toMatch(/"(score|totalScore|weightedScore)"/);
  });

  it("filtre par groupe, par auteur et par période", async () => {
    const campagne = await listAuditLogs(db, sa, { group: "campagne" });
    expect(campagne.entries.map((e) => e.action).sort()).toEqual(["campaign.status_changed", "category.specific_criterion_set", "referential.imported"]);
    const byJuror = await listAuditLogs(db, sa, { actorId: juror.id });
    expect(byJuror.entries.every((e) => e.actor?.id === juror.id)).toBe(true);
    const future = await listAuditLogs(db, sa, { from: new Date(Date.now() + 86_400_000) });
    expect(future.entries).toHaveLength(0);
  });

  it("pagine avec un curseur sans doublon ni oubli", async () => {
    const total = await countAuditLogs(db, sa);
    const seen: number[] = [];
    let cursor: number | undefined;
    do {
      const page = await listAuditLogs(db, sa, { before: cursor }, 2);
      seen.push(...page.entries.map((e) => e.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
  });

  it("résume les connexions échouées par adresse saisie", async () => {
    const s = await failedLoginSummary(db, sa);
    expect(s.total).toBe(3);
    expect(s.byEmail[0]).toMatchObject({ email: "inconnu@example.org", attempts: 2 });
  });
});

describe("export CSV", () => {
  it("produit un CSV lisible par Excel et journalise l'export", async () => {
    const before = await countAuditLogs(db, sa);
    const { csv, rows } = await exportAuditCsv(db, sa, { group: "jury" }, meta);
    expect(csv.startsWith("﻿\"Identifiant\";")).toBe(true);
    expect(rows).toBeGreaterThan(0);
    expect(csv).toContain("Récusation déclarée");
    expect(await countAuditLogs(db, sa)).toBe(before + 1);
    const [last] = await db.select().from(auditLogs).orderBy(asc(auditLogs.id)).then((r) => r.slice(-1));
    expect(last).toMatchObject({ action: "audit.exported", actorId: sa.id });
  });

  it("neutralise les formules et échappe les guillemets", () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell("+33 6")).toBe(`"'+33 6"`);
    expect(csvCell("Dit « bonjour »")).toBe(`"Dit « bonjour »"`);
    expect(csvCell(null)).toBe(`""`);
  });
});

describe("catalogue", () => {
  it("toutes les actions écrites par le code ont un libellé", () => {
    const used = [
      "auth.login", "auth.logout", "account.created", "account.bootstrap_super_admin", "account.activation_link_regenerated",
      "account.activated", "account.active", "account.suspended", "account.revoked", "account.role_changed",
      "evaluation.submitted", "evaluation.resubmitted", "evaluation.reopened", "jury.assigned_all", "jury.assignments_changed",
      "jury.recusal_declared", "jury.recusal_lifted", "campaign.status_changed", "category.specific_criterion_set",
      "referential.imported", "profile.avatar_updated", "profile.avatar_deleted", "audit.exported",
      "results.quorum_changed", "results.detail_viewed", "results.validated", "results.validation_revoked",
      "results.published", "results.exported", "votes.reset", "dossiers.imported",
    ];
    for (const code of used) expect(AUDIT_ACTIONS[code], code).toBeDefined();
  });

  it("met en phrases les changements de rôle et de campagne", () => {
    expect(describeDetails("account.role_changed", { from: "juror", to: "admin" })).toBe("Membre du jury → Administrateur");
    expect(describeDetails("campaign.status_changed", { from: "preparation", to: "open" })).toBe("En préparation → Ouverte");
  });
});

describe("filtres d'URL", () => {
  it("ignore les valeurs invalides et interprète les dates à l'heure de Libreville", async () => {
    const { parseAuditFilters } = await import("@/lib/audit-filters");
    const { filters, clean } = parseAuditFilters({ groupe: "inconnu", auteur: "1 or 1=1", du: "2026-12-01", au: "2026-12-01", avant: "-3" });
    expect(clean).toEqual({ du: "2026-12-01", au: "2026-12-01" });
    expect(filters.from?.toISOString()).toBe("2026-11-30T23:00:00.000Z");
    expect(filters.to?.toISOString()).toBe("2026-12-01T23:00:00.000Z");
    expect(filters.group).toBeUndefined();
    expect(filters.actorId).toBeUndefined();
    expect(filters.before).toBeUndefined();
  });
});

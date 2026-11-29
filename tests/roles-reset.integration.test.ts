/**
 * Présidentes du jury, notifications de vote et réinitialisation des votes.
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { can } from "@/lib/auth/permissions";
import * as schema from "@/lib/db/schema";
import { loadEvaluationContext, reopenEvaluation, saveEvaluation, setCampaignStatus, type Actor } from "@/lib/evaluation-service";
import { listNotifications } from "@/lib/notification-service";
import { importReferential } from "@/lib/referential";
import { resetAllVotes, ResetError, votesSummary } from "@/lib/reset-service";
import { validateResults } from "@/lib/results-service";
import { getCategoryTracking } from "@/lib/tracking-service";

const db = drizzle(new PGlite(), { schema });
const { auditLogs, campaigns, categories, evaluations, evaluationScores, juryAssignments, nominations, users } = schema;
const meta = { ip: null };
const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 };

let sa: Actor;
let president: Actor;
let honorary: Actor;
let admin: Actor;
let juror: Actor;
let other: Actor;
let campaignId: string;
let c6: string[];
let c4: string[];

async function makeUser(role: schema.UserRole, email: string, name: string): Promise<Actor> {
  const [u] = await db.insert(users).values({ email, name, role, status: "active" }).returning();
  return { id: u.id, role };
}
const submit = (a: Actor, n: string) => saveEvaluation(db, a, { nominationId: n, scores: FULL, comment: null, mode: "submit" }, meta);

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  campaignId = campaign.id;
  sa = await makeUser("super_admin", "sa@example.org", "Abou Super");
  president = await makeUser("jury_president", "pres@example.org", "Awa Présidente");
  honorary = await makeUser("jury_honorary_president", "hon@example.org", "Binta Honoraire");
  admin = await makeUser("admin", "admin@example.org", "Chris Admin");
  juror = await makeUser("juror", "jure@example.org", "Luc Koumba");
  other = await makeUser("juror", "autre@example.org", "Dina Jurée");

  const ids = async (n: number) => {
    const [c] = await db.select().from(categories).where(eq(categories.number, n));
    return { id: c.id, noms: (await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c.id)).orderBy(asc(nominations.position))).map((r) => r.id) };
  };
  const cat6 = await ids(6);
  const cat4 = await ids(4);
  c6 = cat6.noms;
  c4 = cat4.noms;
  await db.insert(juryAssignments).values([
    { userId: juror.id, categoryId: cat6.id },
    { userId: other.id, categoryId: cat6.id },
    { userId: president.id, categoryId: cat6.id },
  ]);
  await setCampaignStatus(db, sa, campaign.id, "open", meta);
}, 60_000);

describe("présidentes du jury", () => {
  it("ont les droits d'organisation, sauf réinitialiser les votes et gérer les Super Admins", () => {
    for (const role of ["jury_president", "jury_honorary_president"] as const) {
      expect(can(role, "evaluations.submit")).toBe(true);
      expect(can(role, "accounts.manage")).toBe(true);
      expect(can(role, "campaign.manage")).toBe(true);
      expect(can(role, "results.view")).toBe(true);
      expect(can(role, "audit.view")).toBe(true);
      expect(can(role, "evaluations.reopen")).toBe(true);
      expect(can(role, "votes.reset")).toBe(false);
      expect(can(role, "roles.grantSuperAdmin")).toBe(false);
    }
    expect(can("super_admin", "votes.reset")).toBe(true);
    expect(can("super_admin", "evaluations.submit")).toBe(false);
  });

  it("votent dans les catégories affectées et voient les autres sans pouvoir y noter", async () => {
    await submit(president, c6[0]);
    const ctx = await loadEvaluationContext(db, honorary, 4, c4[0]);
    expect(ctx).not.toBeNull();
    expect(ctx?.access).toMatchObject({ canEvaluate: false, reason: "not_assigned" });
    await expect(submit(honorary, c4[0])).rejects.toThrow(/introuvable/);
  });

  it("comptent dans les évaluations attendues et le suivi", async () => {
    const t = (await getCategoryTracking(db, president, 6))!;
    expect(t.jurors.map((j) => j.name).sort()).toEqual(["Awa Présidente", "Dina Jurée", "Luc Koumba"]);
    expect(t.counts.expected).toBe(2 * 3);
  });

  it("peuvent rouvrir une évaluation", async () => {
    await submit(juror, c6[1]);
    const [ev] = await db.select().from(evaluations).where(eq(evaluations.jurorId, juror.id));
    await reopenEvaluation(db, honorary, ev.id, "Correction demandée par la présidente honoraire", meta);
    const [after] = await db.select().from(evaluations).where(eq(evaluations.id, ev.id));
    expect(after.status).toBe("reopened");
    await submit(juror, c6[1]);
  });
});

describe("notifications de vote", () => {
  it("la direction est prévenue avec la nomination, les jurés avec la catégorie, sans note", async () => {
    await submit(other, c6[0]);
    const forSa = (await listNotifications(db, sa)).find((n) => n.type === "evaluation.cast" && n.title.startsWith("Dina Jurée"))!;
    expect(forSa.title).toBe("Dina Jurée a soumis une évaluation.");
    expect(forSa.body).toMatch(/· catégorie 06$/);
    expect(forSa.href).toBe("/admin/suivi/6");
    const forPresident = (await listNotifications(db, president)).find((n) => n.title.startsWith("Dina Jurée"));
    expect(forPresident?.href).toBe("/admin/suivi/6");
    const forJuror = (await listNotifications(db, juror)).find((n) => n.title.startsWith("Dina Jurée"))!;
    expect(forJuror.title).toBe("Dina Jurée a voté.");
    expect(forJuror.body).toBe("Catégorie 06 · Femme artiste africaine chanteuse digitale de l'année");
    // Le votant ne reçoit pas sa propre annonce ; aucune note nulle part.
    expect((await listNotifications(db, other)).some((n) => n.type === "evaluation.cast" && n.title.startsWith("Dina"))).toBe(false);
    for (const n of [forSa, forJuror]) expect(`${n.title} ${n.body}`).not.toMatch(/\/100|\/5|points|\b74\b/);
  });
});

describe("réinitialisation des votes", () => {
  it("est réservée au Super Admin, avec motif et mot de confirmation", async () => {
    await expect(resetAllVotes(db, president, { reason: "Fin de la phase de test", confirmation: "REINITIALISER" }, meta)).rejects.toBeInstanceOf(ResetError);
    await expect(votesSummary(db, honorary)).rejects.toBeInstanceOf(ResetError);
    await expect(resetAllVotes(db, sa, { reason: "court", confirmation: "REINITIALISER" }, meta)).rejects.toThrow(/motif/);
    await expect(resetAllVotes(db, sa, { reason: "Fin de la phase de test", confirmation: "oui" }, meta)).rejects.toThrow(/REINITIALISER/);
  });

  it("efface tous les votes et résultats, remet la campagne en préparation et trace l'opération", async () => {
    await saveEvaluation(db, juror, { nominationId: c6[0], scores: { impact: 2 }, comment: null, mode: "draft" }, meta);
    await setCampaignStatus(db, sa, campaignId, "closed", meta);
    await setCampaignStatus(db, sa, campaignId, "counting_authorized", meta);
    await validateResults(db, sa, meta);
    expect(await votesSummary(db, sa)).toMatchObject({ submitted: 3, drafts: 1 });

    const r = await resetAllVotes(db, sa, { reason: "Fin de la phase de test du jury", confirmation: "reinitialiser" }, meta);
    expect(r).toMatchObject({ evaluations: 4, submitted: 3, previousStatus: "results_validated", newStatus: "preparation" });

    expect((await db.select({ n: count() }).from(evaluations))[0].n).toBe(0);
    expect((await db.select({ n: count() }).from(evaluationScores))[0].n).toBe(0);
    expect((await db.select({ n: count() }).from(schema.campaignResults))[0].n).toBe(0);
    const [c] = await db.select().from(campaigns);
    expect(c).toMatchObject({ status: "preparation", resultsFingerprint: null });

    // Les anciennes annonces de vote disparaissent ; chacun est prévenu de la réinitialisation.
    const notes = await listNotifications(db, juror);
    expect(notes.some((n) => n.type === "evaluation.cast" || n.type === "evaluation.submitted")).toBe(false);
    expect(notes[0]).toMatchObject({ type: "votes.reset", body: "Motif : Fin de la phase de test du jury" });

    // Le journal conserve l'historique et trace la réinitialisation.
    const logs = await db.select().from(auditLogs).orderBy(asc(auditLogs.id));
    expect(logs.some((l) => l.action === "evaluation.submitted")).toBe(true);
    expect(logs.at(-1)).toMatchObject({ action: "votes.reset", actorId: sa.id });

    // Les affectations sont conservées : on peut revoter après réouverture.
    await setCampaignStatus(db, sa, campaignId, "open", meta);
    await expect(submit(juror, c6[0])).resolves.toMatchObject({ status: "submitted" });
  });
});

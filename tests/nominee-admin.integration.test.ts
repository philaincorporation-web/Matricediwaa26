/**
 * Gestion des nominées par les Super Admins : modification, retrait et rétablissement d'une nomination.
 */
import { PGlite } from "@electric-sql/pglite";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { categoryProgress, loadEvaluationContext, saveEvaluation, setCampaignStatus, type Actor } from "@/lib/evaluation-service";
import { addNomination, NomineeAdminError, restoreNomination, updateFiche, updateNominee, withdrawNomination } from "@/lib/nominee-admin-service";
import { listNotifications } from "@/lib/notification-service";
import { importReferential } from "@/lib/referential";
import { computeResults } from "@/lib/results-service";
import { getCategoryTracking } from "@/lib/tracking-service";

const db = drizzle(new PGlite(), { schema });
const { auditLogs, campaigns, categories, juryAssignments, nominations, nominees, users } = schema;
const meta = { ip: null };
const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 };

let sa: Actor;
let president: Actor;
let admin: Actor;
let juror: Actor;
let cat6: { id: string; noms: { id: string; nomineeId: string }[] };

const makeUser = async (role: schema.UserRole, email: string): Promise<Actor> => {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status: "active" }).returning();
  return { id: u.id, role };
};

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  sa = await makeUser("super_admin", "sa@example.org");
  president = await makeUser("jury_president", "pres@example.org");
  admin = await makeUser("admin", "admin@example.org");
  juror = await makeUser("juror", "jure@example.org");
  const [c] = await db.select().from(categories).where(eq(categories.number, 6));
  const noms = await db
    .select({ id: nominations.id, nomineeId: nominations.nomineeId })
    .from(nominations)
    .where(eq(nominations.categoryId, c.id))
    .orderBy(asc(nominations.position));
  cat6 = { id: c.id, noms };
  await db.insert(juryAssignments).values({ userId: juror.id, categoryId: c.id });
  await setCampaignStatus(db, sa, campaign.id, "open", meta);
}, 60_000);

describe("droits", () => {
  it("ni un juré ni un administrateur ne peuvent modifier, retirer ou rétablir", async () => {
    const n = cat6.noms[0];
    await expect(updateNominee(db, admin, n.nomineeId, { displayName: "X Y", headline: null, organization: null, bio: null }, meta)).rejects.toBeInstanceOf(NomineeAdminError);
    await expect(withdrawNomination(db, juror, n.id, "Motif suffisant", meta)).rejects.toBeInstanceOf(NomineeAdminError);
    await expect(restoreNomination(db, admin, n.id, meta)).rejects.toBeInstanceOf(NomineeAdminError);
  });

  it("les présidentes du jury peuvent retirer et rétablir une nomination", async () => {
    const n = cat6.noms[2] ?? cat6.noms[1];
    await withdrawNomination(db, president, n.id, "Essai par la présidente", meta);
    expect((await loadEvaluationContext(db, president, 6, n.id))?.withdrawn).toMatchObject({ reason: "Essai par la présidente" });
    await restoreNomination(db, president, n.id, meta);
    expect((await loadEvaluationContext(db, juror, 6, n.id))?.withdrawn).toBeNull();
  });
});

describe("modification", () => {
  it("met à jour la fiche, garde la clé d'origine et n'est pas annulée par un nouvel import", async () => {
    const n = cat6.noms[0];
    const [before] = await db.select().from(nominees).where(eq(nominees.id, n.nomineeId));
    await expect(updateNominee(db, sa, n.nomineeId, { displayName: " ", headline: null, organization: null, bio: null }, meta)).rejects.toThrow(/nom est obligatoire/);

    const r = await updateNominee(db, sa, n.nomineeId, { displayName: "  Nom   corrigé ", headline: "Chanteuse", organization: null, bio: "Présentation." }, meta);
    expect(r.changed.sort()).toEqual(["bio", "displayName", "headline"]);
    const [after] = await db.select().from(nominees).where(eq(nominees.id, n.nomineeId));
    expect(after).toMatchObject({ displayName: "Nom corrigé", headline: "Chanteuse", bio: "Présentation.", normalizedName: before.normalizedName });

    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.action, "nominee.updated"));
    expect(log).toMatchObject({ actorId: sa.id, metadata: { from: before.displayName, to: "Nom corrigé" } });

    const count = (await db.select().from(nominees)).length;
    await importReferential(db);
    expect((await db.select().from(nominees)).length).toBe(count);
    expect((await db.select().from(nominees).where(eq(nominees.id, n.nomineeId)))[0].displayName).toBe("Nom corrigé");

    // Sans changement : rien n'est journalisé.
    expect((await updateNominee(db, sa, n.nomineeId, { displayName: "Nom corrigé", headline: "Chanteuse", organization: null, bio: "Présentation." }, meta)).changed).toEqual([]);
  });
});

describe("retrait et rétablissement", () => {
  it("exige un motif", async () => {
    await expect(withdrawNomination(db, sa, cat6.noms[1].id, "  ", meta)).rejects.toThrow(/motif/);
  });

  it("retire la nomination du jury, des décomptes et des résultats, sans rien effacer", async () => {
    const [kept, removed] = cat6.noms;
    await saveEvaluation(db, juror, { nominationId: removed.id, scores: FULL, comment: null, mode: "submit" }, meta);
    const before = await categoryProgress(db, cat6.id);

    await withdrawNomination(db, sa, removed.id, "Candidature retirée par l'organisation", meta);

    expect(await loadEvaluationContext(db, juror, 6, removed.id)).toBeNull();
    await expect(saveEvaluation(db, juror, { nominationId: removed.id, scores: FULL, comment: null, mode: "submit" }, meta)).rejects.toThrow(/introuvable/);
    expect(await categoryProgress(db, cat6.id)).toEqual({ expected: before.expected - 1, submitted: before.submitted - 1 });

    const tracking = (await getCategoryTracking(db, sa, 6))!;
    expect(JSON.stringify(tracking)).not.toContain(removed.id);

    const [campaign] = await db.select().from(campaigns);
    const results = await computeResults(db, campaign);
    const c6 = results.find((c) => c.number === 6)!;
    expect(c6.nominations.map((x) => x.nominationId)).toEqual([kept.id]);

    // Le Super Admin la voit encore, avec le motif ; l'évaluation est conservée.
    const ctx = await loadEvaluationContext(db, sa, 6, removed.id);
    expect(ctx?.withdrawn).toMatchObject({ reason: "Candidature retirée par l'organisation" });
    expect((await db.select().from(schema.evaluations).where(eq(schema.evaluations.nominationId, removed.id))).length).toBe(1);
    await expect(withdrawNomination(db, sa, removed.id, "Encore une fois", meta)).rejects.toThrow(/déjà retirée/);
  });

  it("le rétablissement la remet en jeu, avec ses évaluations", async () => {
    const removed = cat6.noms[1];
    await restoreNomination(db, sa, removed.id, meta);
    expect(await loadEvaluationContext(db, juror, 6, removed.id)).not.toBeNull();
    const [campaign] = await db.select().from(campaigns);
    const c6 = (await computeResults(db, campaign)).find((c) => c.number === 6)!;
    expect(c6.nominations.map((x) => x.nominationId).sort()).toEqual(cat6.noms.map((n) => n.id).sort());
    const actions = (await db.select({ a: auditLogs.action }).from(auditLogs)).map((l) => l.a);
    expect(actions).toEqual(expect.arrayContaining(["nomination.withdrawn", "nomination.restored"]));
  });

  it("plus rien ne change une fois les résultats validés", async () => {
    await db.update(campaigns).set({ status: "results_validated" });
    await expect(withdrawNomination(db, sa, cat6.noms[0].id, "Trop tard pour retirer", meta)).rejects.toThrow(/résultats sont validés/);
    // Le classement figé doit garder les noms et codes validés.
    const n = cat6.noms[0];
    const [before] = await db.select().from(nominees).where(eq(nominees.id, n.nomineeId));
    await expect(updateNominee(db, president, n.nomineeId, { displayName: "Nom Échangé", headline: null, organization: null, bio: null }, meta)).rejects.toThrow(/nom et le code/);
    const fiche = { displayName: before.displayName, code: null, country: null, structure: null, domain: null, presentation: null, status: null, fields: {} };
    await expect(updateFiche(db, president, n.id, { ...fiche, displayName: "Nom Échangé" }, meta)).rejects.toThrow(/nom et le code/);
    await expect(updateFiche(db, sa, n.id, { ...fiche, code: "FACMA99" }, meta)).rejects.toThrow(/nom et le code/);
    // Le reste de la fiche (profession, textes) reste modifiable.
    await updateNominee(db, president, n.nomineeId, { displayName: before.displayName, headline: "Artiste", organization: null, bio: null }, meta);
    await db.update(campaigns).set({ status: "results_published" });
    await expect(updateNominee(db, sa, n.nomineeId, { displayName: "Nom Échangé", headline: null, organization: null, bio: null }, meta)).rejects.toThrow(/nom et le code/);
    expect((await db.select().from(nominees).where(eq(nominees.id, n.nomineeId)))[0].displayName).toBe(before.displayName);
    await db.update(campaigns).set({ status: "open" });
    // Un retrait n'affecte que sa catégorie.
    const other = await db.select().from(nominations).where(and(eq(nominations.categoryId, cat6.id)));
    expect(other.every((n) => n.withdrawnAt === null)).toBe(true);
  });
});

describe("ajout d'une nomination", () => {
  const empty = { headline: null, organization: null, bio: null, externalCode: null };

  it("crée une nouvelle nominée en fin de liste et prévient les jurés de la catégorie", async () => {
    await expect(addNomination(db, juror, cat6.id, { displayName: "Nouvelle Artiste", ...empty }, meta)).rejects.toBeInstanceOf(NomineeAdminError);
    await expect(addNomination(db, sa, cat6.id, { displayName: " ", ...empty }, meta)).rejects.toThrow(/nom est obligatoire/);

    const r = await addNomination(db, president, cat6.id, { displayName: "Nouvelle  Artiste", headline: "Chanteuse", organization: null, bio: null, externalCode: "TEST06-9" }, meta);
    expect(r).toMatchObject({ categoryNumber: 6, reusedNominee: false });
    const [n] = await db.select().from(nominations).where(eq(nominations.id, r.nominationId));
    expect(n).toMatchObject({ position: cat6.noms.length + 1, externalCode: "TEST06-9", withdrawnAt: null });
    const [fiche] = await db.select().from(nominees).where(eq(nominees.id, n.nomineeId));
    expect(fiche).toMatchObject({ displayName: "Nouvelle Artiste", headline: "Chanteuse" });

    // Elle entre dans les décomptes et le juré la voit.
    expect(await loadEvaluationContext(db, juror, 6, r.nominationId)).not.toBeNull();
    const note = (await listNotifications(db, juror)).find((x) => x.type === "nomination.added")!;
    expect(note).toMatchObject({ title: "Nouvelle nomination à évaluer : Nouvelle Artiste", href: `/categories/6/${r.nominationId}` });
    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.action, "nomination.created"));
    expect(log).toMatchObject({ actorId: president.id, metadata: { nominee: "Nouvelle Artiste", category: 6, reusedNominee: false } });
  });

  it("réutilise la fiche d'une personne déjà nommée ailleurs, sans doublon", async () => {
    const [other] = await db
      .select({ name: nominees.displayName, id: nominees.id })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .innerJoin(categories, eq(categories.id, nominations.categoryId))
      .where(eq(categories.number, 4))
      .limit(1);
    const before = (await db.select().from(nominees)).length;
    const r = await addNomination(db, sa, cat6.id, { displayName: other.name.toUpperCase(), ...empty }, meta);
    expect(r.reusedNominee).toBe(true);
    expect((await db.select().from(nominees)).length).toBe(before);
    const [n] = await db.select().from(nominations).where(eq(nominations.id, r.nominationId));
    expect(n.nomineeId).toBe(other.id);
  });

  it("refuse un doublon dans la catégorie, et renvoie vers le rétablissement si elle avait été retirée", async () => {
    const [first] = await db.select().from(nominees).where(eq(nominees.id, cat6.noms[0].nomineeId));
    await expect(addNomination(db, sa, cat6.id, { displayName: first.displayName, ...empty }, meta)).rejects.toThrow(/déjà nommée/);
    await withdrawNomination(db, sa, cat6.noms[0].id, "Retrait pour le test", meta);
    await expect(addNomination(db, sa, cat6.id, { displayName: first.displayName, ...empty }, meta)).rejects.toThrow(/rétablissez/);
    await restoreNomination(db, sa, cat6.noms[0].id, meta);
  });
});

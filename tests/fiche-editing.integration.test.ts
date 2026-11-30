/**
 * Fiche technique complétée dans l'application, et code de nomination (lu sur l'affiche ou saisi).
 */
import { PGlite } from "@electric-sql/pglite";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { getDossier } from "@/lib/dossier-service";
import type { Actor } from "@/lib/evaluation-service";
import { codeFromPosterQr, mergeCode, officialCode } from "@/lib/nomination-code";
import { NomineeAdminError, updateFiche } from "@/lib/nominee-admin-service";
import { PosterError, saveUploadedPoster } from "@/lib/poster-service";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { auditLogs, categories, juryAssignments, nominationDossiers, nominations, nominees, users } = schema;
const meta = { ip: null };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0]);

let sa: Actor;
let juror: Actor;
let nominationId: string;

const makeUser = async (role: schema.UserRole, email: string): Promise<Actor> => {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status: "active" }).returning();
  return { id: u.id, role };
};
const empty = { country: null, structure: null, domain: null, presentation: null, status: null, fields: {} };

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await importReferential(db);
  sa = await makeUser("super_admin", "sa@example.org");
  juror = await makeUser("juror", "jure@example.org");
  const [c] = await db.select().from(categories).where(eq(categories.number, 6));
  [{ id: nominationId }] = await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c.id)).orderBy(asc(nominations.position)).limit(1);
  await db.insert(juryAssignments).values({ userId: juror.id, categoryId: c.id });
}, 60_000);

describe("code de nomination", () => {
  it("reconnaît le format officiel et le lit dans l'adresse du QR code", () => {
    expect(officialCode(" faesda03-3 ")).toBe("FAESDA03-3");
    expect(officialCode("À confirmer")).toBeNull();
    expect(officialCode("syntyche-esther-mabika")).toBeNull();
    expect(codeFromPosterQr("https://zekin.me/diwaa26/FAESDA03")).toBe("FAESDA03");
    expect(codeFromPosterQr("https://exemple.test/autre")).toBeNull();
    // Le QR code donne la forme courte : la forme longue déjà connue est gardée.
    expect(mergeCode("FAECA05-3", "FAECA05")).toBe("FAECA05-3");
    expect(mergeCode("À confirmer", "FAECA05")).toBe("FAECA05");
    expect(mergeCode("FAECA06-2", "FAECA05")).toBe("FAECA05");
  });

  it("est enregistré avec l'affiche envoyée, et refusé s'il n'est pas au bon format", async () => {
    await db.update(nominations).set({ externalCode: "À confirmer" }).where(eq(nominations.id, nominationId));
    await expect(saveUploadedPoster(db, sa, nominationId, { thumb: JPEG, poster: JPEG }, meta, "pas-un-code")).rejects.toBeInstanceOf(PosterError);
    await saveUploadedPoster(db, sa, nominationId, { thumb: JPEG, poster: JPEG }, meta, "facma01");
    expect((await db.select().from(nominations).where(eq(nominations.id, nominationId)))[0].externalCode).toBe("FACMA01");
    await db.update(nominations).set({ externalCode: "FACMA01-3" }).where(eq(nominations.id, nominationId));
    await saveUploadedPoster(db, sa, nominationId, { thumb: JPEG, poster: JPEG }, meta, "FACMA01");
    expect((await db.select().from(nominations).where(eq(nominations.id, nominationId)))[0].externalCode).toBe("FACMA01-3");
  });
});

describe("fiche technique complétée dans l'application", () => {
  it("crée la fiche, l'affiche au jury et la marque comme modifiée", async () => {
    await expect(updateFiche(db, juror, nominationId, { displayName: "X Y", code: null, ...empty }, meta)).rejects.toBeInstanceOf(NomineeAdminError);
    await expect(updateFiche(db, sa, nominationId, { displayName: "X Y", code: "À confirmer", ...empty }, meta)).rejects.toThrow(/Code/);

    await updateFiche(
      db,
      sa,
      nominationId,
      {
        displayName: "Espoir La Tigresse",
        code: "FACMA02",
        country: "Gabon",
        structure: "Studio Tigresse",
        domain: "Musique",
        presentation: "Chanteuse gabonaise.",
        status: "Complète",
        fields: { profession: "Chanteuse", competences: "Chant\nScène", site: "https://exemple.test" },
      },
      meta,
    );
    const dossier = (await getDossier(db, juror, nominationId))!;
    expect(dossier).toMatchObject({ country: "Gabon", structure: "Studio Tigresse", domain: "Musique", presentation: "Chanteuse gabonaise.", ficheStatus: "Complète" });
    expect(dossier.fields.map((f) => [f.label, f.value])).toEqual([
      ["PROFESSION / SPÉCIALITÉ", "Chanteuse"],
      ["COMPÉTENCES PRINCIPALES", "Chant\nScène"],
      ["SITE WEB PROFESSIONNEL", "https://exemple.test"],
    ]);
    const [row] = await db.select().from(nominationDossiers).where(eq(nominationDossiers.nominationId, nominationId));
    expect(row).toMatchObject({ driveFolderId: null, editedBy: sa.id });
    expect(row.editedAt).toBeInstanceOf(Date);
    expect((await db.select().from(nominations).where(eq(nominations.id, nominationId)))[0].externalCode).toBe("FACMA02");
    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.action, "fiche.updated"));
    expect(log.metadata).toMatchObject({ status: "Complète", fields: 3, code: "FACMA02" });
  });

  it("garde les rubriques hors formulaire, vide celles qu'on efface, et renomme la nominée", async () => {
    await db
      .update(nominationDossiers)
      .set({ fields: [{ section: "LIENS", label: "AUTRE NOMINATION DIWAA 2026", value: "Catégorie 05" }, { section: "X", label: "PROFESSION / SPÉCIALITÉ", value: "Ancienne" }] })
      .where(eq(nominationDossiers.nominationId, nominationId));
    await updateFiche(db, sa, nominationId, { displayName: "Espoir LA TIGRESSE", code: "", ...empty, fields: { profession: "Autrice-compositrice" } }, meta);
    const dossier = (await getDossier(db, juror, nominationId))!;
    expect(dossier.fields.map((f) => [f.label, f.value])).toEqual([
      ["PROFESSION / SPÉCIALITÉ", "Autrice-compositrice"],
      ["AUTRE NOMINATION DIWAA 2026", "Catégorie 05"],
    ]);
    expect(dossier.country).toBeNull();
    expect(dossier.ficheStatus).toBe("En cours");
    const [n] = await db.select({ name: nominees.displayName }).from(nominations).innerJoin(nominees, eq(nominees.id, nominations.nomineeId)).where(eq(nominations.id, nominationId));
    expect(n.name).toBe("Espoir LA TIGRESSE");
  });
});

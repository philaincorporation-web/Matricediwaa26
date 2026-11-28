import { describe, expect, it } from "vitest";
import {
  ANNOUNCED_CATEGORY_COUNT,
  CATEGORIES_2026,
} from "@/data/nominations-2026";
import { buildIntegrityReport, normalizeName } from "@/lib/data-integrity";

const report = buildIntegrityReport(CATEGORIES_2026);

describe("référentiel DIWAA 2026", () => {
  it("contient les 23 catégories numérotées de 1 à 23", () => {
    expect(report.categoryCount).toBe(ANNOUNCED_CATEGORY_COUNT);
    expect(report.numberingIssues).toEqual([]);
  });

  it("aucun doublon à l'intérieur d'une catégorie", () => {
    expect(report.duplicatesWithinCategory).toEqual([]);
  });

  it("chaque catégorie a au moins deux nominations", () => {
    for (const c of report.perCategory) expect(c.count).toBeGreaterThanOrEqual(2);
  });

  it("compte transcrit du document source (139 lignes, à confirmer : 137 annoncées)", () => {
    expect(report.nominationCount).toBe(139);
  });

  it("détecte les nominées présentes dans plusieurs catégories", () => {
    const sarra = report.multiCategoryNominees.find((n) => n.name === "Sarra MESSAN");
    expect(sarra?.categories).toEqual([7, 11, 21]);
  });
});

describe("normalisation", () => {
  it("ignore casse, accents et espaces multiples", () => {
    expect(normalizeName("  Séraphine   EKOA ")).toBe(normalizeName("seraphine ekoa"));
  });
});

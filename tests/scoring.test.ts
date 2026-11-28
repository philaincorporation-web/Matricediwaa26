import { describe, expect, it } from "vitest";
import {
  assertMatrixIsValid,
  computeEvaluation,
  formatPoints,
  isValidScore,
  weightedScore,
} from "@/lib/scoring/compute";
import { OFFICIAL_CRITERIA } from "@/lib/scoring/matrix";

describe("matrice officielle", () => {
  it("les cinq pondérations totalisent 100", () => {
    expect(OFFICIAL_CRITERIA.reduce((s, c) => s + c.weight, 0)).toBe(100);
    expect(() => assertMatrixIsValid()).not.toThrow();
  });

  it("refuse une matrice dont le total n'est pas 100", () => {
    const broken = OFFICIAL_CRITERIA.map((c) => (c.code === "impact" ? { ...c, weight: 20 } : c));
    expect(() => assertMatrixIsValid(broken)).toThrow(/95/);
  });
});

describe("échelle de notation", () => {
  it.each([1, 2, 3, 4, 5])("accepte %i", (n) => expect(isValidScore(n)).toBe(true));
  it.each([0, 6, 2.5, -1, Number.NaN, "4", null, undefined])("refuse %s", (n) =>
    expect(isValidScore(n)).toBe(false),
  );
  it("lève une erreur pour une note hors échelle", () => {
    expect(() => weightedScore(6, 25)).toThrow(RangeError);
  });
});

describe("formule officielle", () => {
  it("exemple de la note : 4/5 en Impact = 20 points", () => {
    expect(weightedScore(4, 25)).toBe(20);
  });

  it("total maximal = 100, minimal = 20", () => {
    const all = (n: number) =>
      computeEvaluation({ impact: n, innovation: n, professionalism: n, leadership: n, specific: n });
    expect(all(5).total).toBe(100);
    expect(all(1).total).toBe(20);
  });

  it("calcule un cas mixte critère par critère", () => {
    const r = computeEvaluation({ impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 });
    expect(r.lines.map((l) => l.weighted)).toEqual([20, 9, 15, 6, 24]);
    expect(r.total).toBe(74);
    expect(r.complete).toBe(true);
  });

  it("une évaluation incomplète est signalée comme telle", () => {
    const r = computeEvaluation({ impact: 4, specific: 5 });
    expect(r.complete).toBe(false);
    expect(r.missing).toEqual(["innovation", "professionalism", "leadership"]);
    expect(r.total).toBe(50);
  });

  it("toutes les combinaisons restent entre 20 et 100", () => {
    for (let a = 1; a <= 5; a++)
      for (let b = 1; b <= 5; b++)
        for (let c = 1; c <= 5; c++) {
          const { total } = computeEvaluation({ impact: a, innovation: b, professionalism: c, leadership: b, specific: a });
          expect(total).toBeGreaterThanOrEqual(20);
          expect(total).toBeLessThanOrEqual(100);
        }
  });

  it("affichage arrondi uniforme en français", () => {
    expect(formatPoints(74)).toBe("74");
    expect(formatPoints(73.456)).toBe("73,46");
  });
});

import { describe, expect, it } from "vitest";
import { CATEGORY_DEFINITIONS_2026, officialDefinition } from "@/data/category-definitions-2026";
import { CATEGORIES_2026 } from "@/data/nominations-2026";

describe("définitions officielles des catégories", () => {
  it("chaque catégorie de la liste officielle a sa définition, rattachée par son intitulé", () => {
    for (const c of CATEGORIES_2026) {
      expect(officialDefinition(c), `catégorie ${c.number}`).toMatch(/^Distinction (attribuée|décernée|récompensant) /);
    }
    const sourceNumbers = Object.values(CATEGORY_DEFINITIONS_2026).map((d) => d.sourceNumber).sort((a, b) => a - b);
    expect(sourceNumbers).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
  });

  it("n'attribue aucune définition à un intitulé qui ne correspond pas", () => {
    expect(officialDefinition({ number: 1, name: "Autre catégorie" })).toBeNull();
    expect(officialDefinition({ number: 99, name: "ONG/Association africaine digitale de l'année" })).toBeNull();
  });
});

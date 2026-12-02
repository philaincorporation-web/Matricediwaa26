import { describe, expect, it } from "vitest";
import { matchesConfirmWord } from "@/lib/confirm-word";

describe("mot de confirmation", () => {
  it("accepte majuscules, minuscules, accents et mots autour", () => {
    for (const ok of ["DEPOUILLER", "depouiller", "Dépouiller", "  dépouiller ", "DEPOUILLER POUR CONFIRMER", "je confirme : dépouiller."]) {
      expect(matchesConfirmWord(ok, "DEPOUILLER")).toBe(true);
    }
    expect(matchesConfirmWord("réinitialiser", "REINITIALISER")).toBe(true);
  });

  it("refuse un autre mot, un mot incomplet ou vide", () => {
    for (const ko of ["", "DEPOUILLE", "DEPOUILLERS", "VALIDER", "oui", null, undefined]) {
      expect(matchesConfirmWord(ko, "DEPOUILLER")).toBe(false);
    }
  });
});

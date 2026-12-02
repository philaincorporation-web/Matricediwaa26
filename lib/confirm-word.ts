/**
 * Mot de confirmation des opérations engageantes (dépouillement, validation, publication, remise à zéro).
 * Saisie tolérante : majuscules ou minuscules, avec ou sans accents, et le mot peut être entouré d'autres mots
 * (« Dépouiller pour confirmer » est accepté). Fonction pure, utilisée par l'écran et par le serveur.
 */
const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase();

export function matchesConfirmWord(input: unknown, word: string): boolean {
  if (typeof input !== "string") return false;
  return normalize(input).split(/[^A-Z0-9]+/).includes(normalize(word));
}

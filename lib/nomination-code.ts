/**
 * Codes de nomination DIWAA 2026 (ex. « FACMA01 », « FAESDA03-3 »), tels qu'imprimés sur les affiches
 * et utilisés pour le vote du public (zekin.me/diwaa26/FACMA01).
 */
const OFFICIAL_CODE = /^[A-Z]{3,10}\d{2}(-\d{1,2})?$/;

/** Code au format officiel (après mise en majuscules) ; null sinon. */
export function officialCode(raw: string | null | undefined): string | null {
  const code = (raw ?? "").trim().toUpperCase();
  return OFFICIAL_CODE.test(code) ? code : null;
}

/**
 * Code à enregistrer : le QR code donne la forme courte (« FAECA05 ») ; si la nomination a déjà la forme
 * longue du même code (« FAECA05-3 »), on la garde.
 */
export function mergeCode(current: string | null | undefined, incoming: string): string {
  const existing = officialCode(current);
  return existing && existing.startsWith(`${incoming}-`) ? existing : incoming;
}

/** Code contenu dans le QR code d'une affiche officielle (adresse de vote « …/diwaa26/CODE »). */
export function codeFromPosterQr(text: string | null | undefined): string | null {
  const m = (text ?? "").match(/diwaa26\/([A-Za-z]{3,10}\d{2}(?:-\d{1,2})?)\b/i);
  return m ? officialCode(m[1]) : null;
}

/** Règles du chat partagées entre le serveur et le navigateur (aucune dépendance). */

export const MESSAGE_MAX = 2000;

/**
 * Détecte un message qui ressemble à une note (« 4/5 », « 78/100 », « 85 points »…).
 * Sert à un avertissement avant envoi : le chat ne doit pas devenir un canal de publication des notes.
 */
export function looksLikeScore(body: string): boolean {
  return /\b[1-5]\s*\/\s*5\b|\b\d{1,3}(?:[.,]\d+)?\s*\/\s*100\b|\b\d{1,3}(?:[.,]\d+)?\s*(?:pts?|points?)\b/i.test(body);
}

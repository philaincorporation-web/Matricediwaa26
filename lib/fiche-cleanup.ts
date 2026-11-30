/**
 * Nettoyage des mentions de travail laissées dans les fiches techniques (« [À compléter] », « À vérifier »…).
 * Elles servent à l'équipe qui prépare les dossiers, pas au jury : on ne les montre jamais.
 */

/** Ligne de gabarit : « [À compléter] », éventuellement suivie d'une consigne de rédaction. */
const TEMPLATE_LINE = /^\[?\s*à\s+compl[eé]ter\s*\]?(\s|$)/i;

/** Annotation de vérification en fin de source : « — À vérifier (09/11/2026) », « — rôle … à confirmer »… */
// (Pas de \b : en JavaScript, il ne reconnaît pas « À » comme une lettre.)
const SOURCE_NOTE = /\s+[—–-]\s+(?:[^—–]*[\s,(])?(?:à|a)\s+(?:vérifier|verifier|confirmer)[^—–]*$/i;

/** Texte sans les lignes de gabarit ; null s'il ne reste rien. */
export function cleanFicheText(text: string | null | undefined): string | null {
  if (!text) return null;
  const kept = text
    .split("\n")
    .filter((line) => !TEMPLATE_LINE.test(line.trim()))
    .join("\n")
    .trim();
  return kept.length ? kept : null;
}

/** Statut d'avancement présenté au jury : « En cours » plutôt qu'une consigne de travail. */
export function cleanFicheStatus(status: string | null | undefined): string | null {
  if (!status) return null;
  if (/compl[eé]ter|valider|v[ée]rifier/i.test(status)) return "En cours";
  return status;
}

export function cleanFicheSource(source: string): string {
  return source.replace(SOURCE_NOTE, "").trim();
}

/** Notes de travail de l'équipe qui prépare les dossiers (vérifications, rapprochements) : jamais montrées au jury. */
const WORK_NOTE = /^(point\s+(à|a)\s+v[ée]rifier|rapprochement\s+candidature)/i;

/** Sources présentées au jury : sans notes de travail ni annotations de vérification. */
export function juryVisibleSources(sources: string[]): string[] {
  return sources.filter((s) => !WORK_NOTE.test(s.trim())).map(cleanFicheSource).filter(Boolean);
}

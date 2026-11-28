/**
 * Calcul officiel : score pondéré = (note / 5) × pondération.
 * Fonctions pures, sans dépendance : utilisées par le serveur (source officielle)
 * et par la prévisualisation de l'interface (indicative), pour garantir des résultats identiques.
 */
import {
  CRITERION_CODES,
  OFFICIAL_CRITERIA,
  SCORE_MAX,
  SCORE_MIN,
  type Criterion,
  type CriterionCode,
} from "./matrix";

export type Scores = Partial<Record<CriterionCode, number>>;

export type WeightedLine = {
  code: CriterionCode;
  score: number;
  weight: number;
  weighted: number;
};

export type EvaluationResult = {
  lines: WeightedLine[];
  /** Somme des scores pondérés des critères renseignés. */
  total: number;
  complete: boolean;
  missing: CriterionCode[];
};

export function isValidScore(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= SCORE_MIN &&
    value <= SCORE_MAX
  );
}

export function assertMatrixIsValid(criteria: readonly Criterion[] = OFFICIAL_CRITERIA) {
  const total = criteria.reduce((sum, c) => sum + c.weight, 0);
  if (total !== 100) {
    throw new Error(`Les pondérations totalisent ${total} au lieu de 100.`);
  }
  const codes = new Set(criteria.map((c) => c.code));
  if (codes.size !== CRITERION_CODES.length || CRITERION_CODES.some((c) => !codes.has(c))) {
    throw new Error("La matrice doit contenir exactement les cinq critères officiels.");
  }
}

export function weightedScore(score: number, weight: number): number {
  if (!isValidScore(score)) {
    throw new RangeError(`Note invalide : ${score}. Attendu un entier de ${SCORE_MIN} à ${SCORE_MAX}.`);
  }
  return (score / SCORE_MAX) * weight;
}

export function computeEvaluation(
  scores: Scores,
  criteria: readonly Criterion[] = OFFICIAL_CRITERIA,
): EvaluationResult {
  const lines: WeightedLine[] = [];
  const missing: CriterionCode[] = [];

  for (const criterion of criteria) {
    const score = scores[criterion.code];
    if (score === undefined || score === null) {
      missing.push(criterion.code);
      continue;
    }
    lines.push({
      code: criterion.code,
      score,
      weight: criterion.weight,
      weighted: weightedScore(score, criterion.weight),
    });
  }

  const total = lines.reduce((sum, line) => sum + line.weighted, 0);
  return { lines, total, complete: missing.length === 0, missing };
}

/** Règle d'affichage uniforme : 2 décimales maximum, virgule française. */
export function formatPoints(value: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value);
}

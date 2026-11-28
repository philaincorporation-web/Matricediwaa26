/**
 * Matrice officielle — « Note explicative du système de notation du jury DIWA 2026 ».
 * Source unique des critères, pondérations et de l'échelle : ne pas dupliquer ailleurs.
 */

export const CRITERION_CODES = [
  "impact",
  "innovation",
  "professionalism",
  "leadership",
  "specific",
] as const;

export type CriterionCode = (typeof CRITERION_CODES)[number];

export type Criterion = {
  code: CriterionCode;
  label: string;
  /** Pondération en points sur 100. */
  weight: number;
  description: string;
};

export const MATRIX_VERSION = "DIWA-2026-v1";

export const OFFICIAL_CRITERIA: readonly Criterion[] = [
  {
    code: "impact",
    label: "Impact",
    weight: 25,
    description:
      "Influence réelle dans le secteur digital, résultats concrets, audience, portée, réalisations et contributions mesurables.",
  },
  {
    code: "innovation",
    label: "Innovation et créativité",
    weight: 15,
    description:
      "Capacité à proposer des solutions innovantes, originales ou créatives dans son domaine.",
  },
  {
    code: "professionalism",
    label: "Professionnalisme",
    weight: 15,
    description:
      "Rigueur du travail, maîtrise technique, cohérence et pertinence des productions ou actions menées.",
  },
  {
    code: "leadership",
    label: "Leadership et engagement",
    weight: 15,
    description:
      "Capacité à mobiliser, inspirer, guider ou s'impliquer dans le développement d'initiatives ou de communautés.",
  },
  {
    code: "specific",
    label: "Critère spécifique à la catégorie",
    weight: 30,
    description:
      "Critère propre au cœur d'activité de la catégorie, défini pour chaque catégorie.",
  },
];

export const SCORE_MIN = 1;
export const SCORE_MAX = 5;

export const SCALE: readonly { value: number; label: string }[] = [
  { value: 1, label: "Très insuffisant" },
  { value: 2, label: "Insuffisant" },
  { value: 3, label: "Moyen, acceptable" },
  { value: 4, label: "Bon" },
  { value: 5, label: "Excellent, remarquable" },
];

/**
 * Matrice officielle — « Note explicative du système de notation du jury DIWA 2026 ».
 * Textes repris mot pour mot de la note (§ I à IV). Source unique : ne pas dupliquer ailleurs.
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

export const MATRIX_VERSION = "DIWA-2026-v2";
export const MATRIX_SOURCE = "Note explicative du système de notation du jury DIWA 2026";

export const OFFICIAL_CRITERIA: readonly Criterion[] = [
  {
    code: "impact",
    label: "Impact",
    weight: 25,
    description:
      "Évalue l'influence réelle dans le secteur digital : résultats concrets, audience, portée, réalisations, contributions mesurables, etc.",
  },
  {
    code: "innovation",
    label: "Innovation et créativité",
    weight: 15,
    description: "Apprécie la capacité de la candidate à proposer des solutions innovantes, originales ou créatives dans son domaine.",
  },
  {
    code: "professionalism",
    label: "Professionnalisme",
    weight: 15,
    description: "Analyse la rigueur du travail, la maîtrise technique, la cohérence et la pertinence des productions ou actions menées.",
  },
  {
    code: "leadership",
    label: "Leadership et engagement",
    weight: 15,
    description:
      "Mesure la capacité à mobiliser, inspirer, guider ou s'impliquer dans le développement d'initiatives ou de communautés.",
  },
  {
    code: "specific",
    label: "Critère spécifique à la catégorie",
    weight: 30,
    description:
      "Critère correspondant au cœur d'activité de la catégorie. Il permet d'apprécier la performance de la candidate selon les exigences particulières de sa discipline.",
  },
];

/* ───────────── Pondérations par famille de catégories (grille DIWA 2026, version 2) ───────────── */

export const CATEGORY_GROUPS = ["structure", "technique", "influence"] as const;
export type CategoryGroup = (typeof CATEGORY_GROUPS)[number];

export const GROUP_LABELS: Record<CategoryGroup, string> = {
  structure: "Structure",
  technique: "Technique",
  influence: "Influence",
};

/** Pondérations en points sur 100, par famille ; le critère spécifique compte toujours 30 %. */
export const GROUP_WEIGHTS: Record<CategoryGroup, Record<CriterionCode, number>> = {
  structure: { impact: 25, innovation: 15, professionalism: 15, leadership: 15, specific: 30 },
  technique: { impact: 20, innovation: 20, professionalism: 20, leadership: 10, specific: 30 },
  influence: { impact: 25, innovation: 10, professionalism: 15, leadership: 20, specific: 30 },
};

/** Le troisième critère s'appelle « Expertise » pour les structures et les catégories techniques. */
const PROFESSIONALISM_LABEL: Record<CategoryGroup, string> = {
  structure: "Expertise",
  technique: "Expertise",
  influence: "Professionnalisme",
};

/** Famille de chaque catégorie 2026 (dossiers du Drive), utilisée si la famille n'est pas renseignée en base. */
const GROUP_BY_NUMBER: Record<number, CategoryGroup> = {
  1: "structure", 2: "structure", 3: "structure", 4: "structure", 22: "structure", 23: "structure",
  8: "technique", 10: "technique", 12: "technique", 13: "technique", 14: "technique", 15: "technique", 18: "technique", 19: "technique",
  5: "influence", 6: "influence", 7: "influence", 9: "influence", 11: "influence", 16: "influence", 17: "influence", 20: "influence", 21: "influence",
};

/** Famille d'une catégorie : d'après son libellé (« Catégories techniques »…), sinon d'après son numéro. */
export function groupOf(category: { family: string | null; number: number }): CategoryGroup {
  const f = (category.family ?? "").toLocaleLowerCase("fr");
  if (f.includes("structure")) return "structure";
  if (f.includes("techni")) return "technique";
  if (f.includes("influence")) return "influence";
  return GROUP_BY_NUMBER[category.number] ?? "structure";
}

/** Grille d'une famille : mêmes critères, pondérations et intitulé du 3ᵉ critère propres à la famille. */
export function criteriaForGroup(group: CategoryGroup, base: readonly Criterion[] = OFFICIAL_CRITERIA): Criterion[] {
  return base.map((c) => ({
    ...c,
    weight: GROUP_WEIGHTS[group][c.code],
    label: c.code === "professionalism" ? PROFESSIONALISM_LABEL[group] : c.label,
  }));
}

/**
 * Exemples de critères spécifiques donnés par la note (§ III), rattachés aux catégories officielles correspondantes.
 * Les autres catégories utilisent la définition générale du critère spécifique, appliquée à leur intitulé.
 */
export const NOTE_SPECIFIC_EXAMPLES: readonly { categoryNumber: number; noteLabel: string; criterion: string }[] = [
  { categoryNumber: 14, noteLabel: "Innovation digitale", criterion: "Niveau d'innovation technologique" },
  { categoryNumber: 17, noteLabel: "Digital Business Woman", criterion: "Leadership entrepreneurial digital" },
  { categoryNumber: 23, noteLabel: "Administration digitale", criterion: "Qualité de la transformation numérique menée" },
];

/**
 * Critère spécifique d'une catégorie : l'intitulé défini (exemple de la note ou saisie de l'organisation),
 * sinon la définition générale de la note appliquée au cœur d'activité de la catégorie. Ne bloque jamais la notation.
 */
export function specificCriterionFor(category: {
  name: string;
  specificCriterionLabel: string | null;
  specificCriterionDescription: string | null;
}): { label: string; description: string; isGeneric: boolean } {
  if (category.specificCriterionLabel) {
    return {
      label: category.specificCriterionLabel,
      description:
        category.specificCriterionDescription ??
        "Critère spécifique à la catégorie (30 %) : apprécie la performance de la candidate selon les exigences particulières de sa discipline.",
      isGeneric: false,
    };
  }
  return {
    label: "Critère spécifique à la catégorie",
    description: `Correspond au cœur d'activité de la catégorie « ${category.name} » : apprécie la performance de la candidate selon les exigences particulières de sa discipline.`,
    isGeneric: true,
  };
}

export const SCORE_MIN = 1;
export const SCORE_MAX = 5;

export const SCALE: readonly { value: number; label: string }[] = [
  { value: 1, label: "Très insuffisant" },
  { value: 2, label: "Insuffisant" },
  { value: 3, label: "Moyen, acceptable" },
  { value: 4, label: "Bon" },
  { value: 5, label: "Excellent, remarquable" },
];

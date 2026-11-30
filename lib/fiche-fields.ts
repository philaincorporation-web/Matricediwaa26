/**
 * Rubriques de la fiche technique, partagées par le serveur et le formulaire (aucune dépendance).
 */
/** Rubriques de la fiche technique DIWAA 2026 modifiables dans l'application (mêmes libellés que les fiches du Drive). */
export const FICHE_FIELDS = [
  { key: "profession", label: "PROFESSION / SPÉCIALITÉ", section: "EXPERTISE TECHNIQUE", title: "Profession ou spécialité", max: 300 },
  { key: "competences", label: "COMPÉTENCES PRINCIPALES", section: "EXPERTISE TECHNIQUE", title: "Compétences principales", max: 3000 },
  { key: "experiences", label: "EXPÉRIENCES ET RÉALISATIONS", section: "EXPERTISE TECHNIQUE", title: "Expériences et réalisations", max: 5000 },
  { key: "certifications", label: "CERTIFICATIONS ET DISTINCTIONS", section: "EXPERTISE TECHNIQUE", title: "Certifications et distinctions", max: 3000 },
  { key: "site", label: "SITE WEB PROFESSIONNEL", section: "LIENS", title: "Site web professionnel", max: 500 },
  { key: "portfolio", label: "PORTFOLIO", section: "LIENS", title: "Portfolio", max: 1000 },
  { key: "projets", label: "PROJETS ET CRÉATIONS (LIENS)", section: "LIENS", title: "Projets, créations et présence en ligne", max: 3000 },
] as const;
export type FicheFieldKey = (typeof FICHE_FIELDS)[number]["key"];
export const FICHE_STATUSES = ["En cours", "Complète"] as const;

/**
 * Définitions officielles des catégories DIWAA 2026.
 * Source : « Categories_DIWAA_2026_reparties.pdf » (dossier « Documents à lire » du Drive du jury).
 *
 * Les textes sont recopiés tels quels. Le PDF numérote les catégories dans son propre ordre (par famille) :
 * chaque définition est rattachée ici au numéro utilisé par l'application (magazine des nominé(e)s),
 * et `sourceName` / `sourceNumber` conservent l'intitulé et le numéro du PDF pour vérification.
 */
export const DEFINITIONS_SOURCE = "Categories_DIWAA_2026_reparties.pdf";

export type CategoryDefinition = { sourceNumber: number; sourceName: string; definition: string };

export const CATEGORY_DEFINITIONS_2026: Readonly<Record<number, CategoryDefinition>> = {
  1: {
    sourceNumber: 5,
    sourceName: "ONG/Association africaine digitale de l’année",
    definition:
      "Distinction attribuée à une organisation utilisant le numérique comme outil d’impact social, éducatif, culturel ou économique au service du développement africain.",
  },
  2: {
    sourceNumber: 23,
    sourceName: "Meilleur Avatar IA gabonais de l’année",
    definition:
      "Distinction récompensant un avatar fondé sur l’intelligence artificielle au Gabon, pour son innovation, la qualité de ses interactions et son utilité auprès des publics.",
  },
  3: {
    sourceNumber: 4,
    sourceName: "Media africain digital de l’année",
    definition:
      "Distinction attribuée à un média africain (site web, radio, Web TV, chaîne YouTube ou télévision) utilisant efficacement les outils numériques pour la production, la diffusion et la valorisation de ses contenus.",
  },
  4: {
    sourceNumber: 3,
    sourceName: "Incubateur africain digital de l’année",
    definition:
      "Distinction attribuée à un incubateur numérique accompagnant efficacement l’idéation, le développement et la maturation de projets innovants dans le domaine du digital.",
  },
  5: {
    sourceNumber: 14,
    sourceName: "Femme artiste africaine gospel digitale de l’année",
    definition:
      "Distinction décernée à une artiste gospel africaine utilisant le digital pour diffuser des messages d’espoir, de foi et de valeurs positives, avec un impact notable sur sa communauté.",
  },
  6: {
    sourceNumber: 13,
    sourceName: "Femme artiste africaine chanteuse digitale de l’année",
    definition:
      "Distinction attribuée à une artiste chanteuse africaine ayant su exploiter efficacement les plateformes digitales pour promouvoir sa musique, développer sa communauté et renforcer sa notoriété.",
  },
  7: {
    sourceNumber: 12,
    sourceName: "Femme africaine web comédienne de l’année",
    definition:
      "Distinction attribuée à une femme reconnue pour son influence dans le domaine de l’humour et du divertissement (comédie, danse, performances numériques), via les plateformes digitales.",
  },
  8: {
    sourceNumber: 22,
    sourceName: "Femme africaine Vidéaste / Monteuse vidéo de l’année",
    definition:
      "Distinction attribuée à une femme spécialisée dans la création, le montage et la réalisation de contenus vidéo numériques, pour la qualité et l’impact de ses productions.",
  },
  9: {
    sourceNumber: 11,
    sourceName: "Femme africaine Présentatrice / Journaliste / Animatrice digitale de l’année",
    definition:
      "Distinction décernée à une femme des médias utilisant les plateformes digitales pour informer, sensibiliser et engager les publics de manière innovante.",
  },
  10: {
    sourceNumber: 21,
    sourceName: "Femme africaine infographiste, UX/UI designer de l’année",
    definition:
      "Distinction décernée à une femme experte en infographie et en design UX/UI, reconnue pour sa créativité et l’efficacité de ses solutions numériques interactives.",
  },
  11: {
    sourceNumber: 10,
    sourceName: "Femme africaine influenceuse de l’année",
    definition:
      "Distinction décernée à une femme ayant su créer une influence significative sur Internet grâce à ses publications, sa communauté de followers et l’impact indéniable de ses actions digitales.",
  },
  12: {
    sourceNumber: 20,
    sourceName: "Femme africaine Experte en Stratégie digitale de l’année",
    definition:
      "Distinction décernée à une femme experte en stratégie digitale, reconnue pour la pertinence de ses orientations, la qualité de leur mise en œuvre et les résultats obtenus dans la transformation numérique des organisations.",
  },
  13: {
    sourceNumber: 19,
    sourceName: "Femme africaine en Intelligence Artificielle, cybersécurité & Data science de l’année",
    definition:
      "Distinction attribuée à une femme mettant la technologie au service de la performance, de l’innovation et de la sécurité, tout en contribuant à la transformation digitale et au développement des compétences dans ces domaines.",
  },
  14: {
    sourceNumber: 18,
    sourceName: "Femme africaine en Innovation Digitale de l’année",
    definition:
      "Distinction attribuée à une femme ayant proposé des solutions innovantes dans le domaine du digital, par ses réalisations et son impact sur les technologies ou les services numériques.",
  },
  15: {
    sourceNumber: 17,
    sourceName: "Femme africaine en art digitale de l’année",
    definition:
      "Distinction attribuée à une femme utilisant les outils numériques pour créer des œuvres artistiques (tableaux, dessins animés, peinture, sculpture, son, 2D/3D), valorisant l’innovation et l’expression artistique digitale.",
  },
  16: {
    sourceNumber: 9,
    sourceName: "Femme africaine e-commerce de l’année",
    definition:
      "Distinction décernée à une femme ayant marqué le domaine de la vente et du commerce en ligne, par son influence, son innovation et sa réussite sur les plateformes numériques.",
  },
  17: {
    sourceNumber: 8,
    sourceName: "Femme africaine digital business women de l’année",
    definition:
      "Distinction attribuée à une femme dirigeant une entreprise offrant des services digitaux (stratégies digitales, sites Internet, logiciels, infographie, etc.), pour son leadership et son impact dans l’écosystème numérique africain.",
  },
  18: {
    sourceNumber: 16,
    sourceName: "Femme africaine Développeuse de l’année",
    definition:
      "Distinction décernée à une femme spécialisée en programmation web et logicielle, maîtrisant les outils et langages de développement informatique pour créer des solutions innovantes.",
  },
  19: {
    sourceNumber: 15,
    sourceName: "Femme africaine Community manager de l’année",
    definition:
      "Distinction décernée à une femme experte dans la gestion et l’animation de communautés en ligne, valorisant l’engagement et l’influence sur les réseaux sociaux.",
  },
  20: {
    sourceNumber: 7,
    sourceName: "Femme africaine Coach digitale de l’année",
    definition:
      "Distinction décernée à une femme coach ou formatrice utilisant le numérique pour accompagner, motiver et développer les compétences personnelles et professionnelles.",
  },
  21: {
    sourceNumber: 6,
    sourceName: "Femme africaine blogueuse / vlogueuse et podcasteuse de l’année",
    definition:
      "Distinction attribuée à une femme influente sur Internet, reconnue pour la qualité et l’impact de ses contenus éditoriaux et audiovisuels diffusés à travers des blogs et des vlogs.",
  },
  22: {
    sourceNumber: 2,
    sourceName: "Entreprise africaine digitale de l’année",
    definition:
      "Distinction décernée à une entreprise ayant intégré avec succès les technologies numériques afin de digitaliser ses services, d’optimiser ses processus et d’améliorer l’expérience client.",
  },
  23: {
    sourceNumber: 1,
    sourceName: "Administration Digitale Gabonaise de l’année",
    definition:
      "Distinction attribuée à une administration gabonaise ayant intégré efficacement les technologies numériques pour moderniser ses services, simplifier les démarches et améliorer la qualité du service aux usagers.",
  },
};

const comparable = (name: string) =>
  name.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();

/** Définition officielle d'une catégorie, seulement si son intitulé correspond bien à celui du PDF. */
export function officialDefinition(category: { number: number; name: string }): string | null {
  const entry = CATEGORY_DEFINITIONS_2026[category.number];
  return entry && comparable(entry.sourceName) === comparable(category.name) ? entry.definition : null;
}

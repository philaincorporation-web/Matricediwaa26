/**
 * Référentiel officiel DIWAA 2026 — 4e édition.
 * Source : « DIWAA-Mag-Nominees-2026.pdf » (Les nominé(e)s), transmis par l'organisation.
 *
 * Les intitulés et noms sont recopiés tels quels, sans reformulation.
 * Toute correction (orthographe, doublon) doit être validée par l'organisation
 * avant d'être appliquée ici.
 */

export type SourceCategory = {
  number: number;
  name: string;
  nominees: string[];
};

export const SOURCE_DOCUMENT = "DIWAA-Mag-Nominees-2026.pdf";
/** Total annoncé en en-tête du document source. */
export const ANNOUNCED_TOTAL = 137;
export const ANNOUNCED_CATEGORY_COUNT = 23;

export const CATEGORIES_2026: SourceCategory[] = [
  {
    number: 1,
    name: "ONG/Association africaine digitale de l'année",
    nominees: [
      "Association Les Ailes de Bride",
      "Association pour l'Autonomisation des Femmes et la Promotion du Développement Durable (AFPDD)",
      "Gabtrotter",
      "Le Reflet",
      "Lekavot City",
      "Miss Ébène Gabon",
      "WomanCode",
    ],
  },
  {
    number: 2,
    name: "Meilleur Avatar IA gabonais de l'année",
    nominees: ["GOUV'ANA", "MAMI", "MIA"],
  },
  {
    number: 3,
    name: "Media africain digital de l'année",
    nominees: [
      "Africacoeurnews",
      "Be Woman Magazine",
      "Biba 241",
      "Digital Business Africa",
      "EVM Magazine",
      "Gabon Développement",
      "Jaco FM 98.3",
      "Seneweb",
    ],
  },
  {
    number: 4,
    name: "Incubateur africain digital de l'année",
    nominees: ["ActivSpaces", "CTIC Dakar", "DigiFemmes CI"],
  },
  {
    number: 5,
    name: "Femme artiste africaine gospel digitale de l'année",
    nominees: [
      "Bussine MBADING",
      "Deborah LUKALU A",
      "Diane OMÉGA",
      "Faveur MUKOKO",
      "Geneviève BROU",
      "Morijah",
      "Syntyche Esther MABIKA",
    ],
  },
  {
    number: 6,
    name: "Femme artiste africaine chanteuse digitale de l'année",
    nominees: ["Espoir La Tigresse", "Syntyche Esther MABIKA"],
  },
  {
    number: 7,
    name: "Femme africaine web comédienne de l'année",
    nominees: [
      "Aïda GLADIS",
      "Ariane Céleste MOUA",
      "Delphine SIDBEGA",
      "Dorca Laure BIKITI INGONDZA",
      "Eunice Grâce MOULILI LEMBET",
      "Flore Ornella IROUNGUI BOUDJANG",
      "Glène Précilia NGOUNDOU",
      "Sarra MESSAN",
    ],
  },
  {
    number: 8,
    name: "Femme africaine Vidéaste / Monteuse vidéo de l'année",
    nominees: ["Carelle ABIERI", "Grâce Délisia SUOMO MVOULA"],
  },
  {
    number: 9,
    name: "Femme africaine Présentatrice / Journaliste / Animatrice digitale de l'année",
    nominees: [
      "Dalinie MVEMBA",
      "Fatima SYLLA",
      "Gabrielle RATANGA",
      "Latré Lauriane Miriella LAWSON-HOGBAN",
      "Loriane Thérèse OYE MENZEING",
      "Rebecca DO NASCIMENTO",
    ],
  },
  {
    number: 10,
    name: "Femme africaine infographiste, UX/UI designer de l'année",
    nominees: [
      "Bernice ALIKPA",
      "Carelle ABIERI",
      "Carine MEYE",
      "Corine DENOMAN",
      "Flo MABIKA",
      "Glenn Brandelle MANGOUMBOU NDAMBA",
      "Marie BIBANG",
    ],
  },
  {
    number: 11,
    name: "Femme africaine influenceuse de l'année",
    nominees: [
      "Amina RACHID",
      "Audrey KEÏTA",
      "Balkissa Ahmadou",
      "Coach Mada SANGARÉ",
      "Coralie La Louve",
      "Gaddielle MINTSA épouse MAYI",
      "Nancy ONGOLO",
      "Séraphine EKOA",
      "Sarra MESSAN",
    ],
  },
  {
    number: 12,
    name: "Femme africaine Experte en Stratégie digitale de l'année",
    nominees: [
      "Hencelle Gerda MASSANDE",
      "Jerisca NTSAME NANG",
      "Kelly Lysianne IPOULI MAMBOUGOU",
      "Naomi NGAYI",
    ],
  },
  {
    number: 13,
    name: "Femme africaine en Intelligence Artificielle, cybersécurité & Data science de l'année",
    nominees: [
      "Aminta MEBANG MBOUROUNOU",
      "Exa Francilia Tavie OWASSA",
      "Juste PIANDA",
      "Ndèye Fatou MBOUP",
      "Radiatou OURO-GBELE",
      "Sarah CODJO",
      "Sawanatou AKOH N'DJARMA",
      "Stacha ADEGHO",
    ],
  },
  {
    number: 14,
    name: "Femme africaine en Innovation Digitale de l'année",
    nominees: [
      "ABIALO Angelina Zahra Plastisse",
      "Annouchka ONDIAS-KOUAME",
      "Chantal Dagnaud",
      "Charlette N'GUESSAN",
      "Danielle-Cynthia BOUTOUMBI LEKOUBOU",
      "Khady DIOUF",
      "Ursulle OKOMO",
    ],
  },
  {
    number: 15,
    name: "Femme africaine en art digitale de l'année",
    nominees: [
      "Amira MIFALL",
      "Bernice ALIKPA",
      "Chancia MESSA",
      "Serena Lucrèce BIBANGOYE",
      "Thécia Pharelle NYOMBA EKOMIE",
    ],
  },
  {
    number: 16,
    name: "Femme africaine e-commerce de l'année",
    nominees: [
      "Brigitte ROUAMBA",
      "Dora IVAZZA",
      "Gheliska Mengue M'essele",
      "Oumy Ariele BABONGUI NIANG",
      "Wescela MAKESSY LETAMBA",
    ],
  },
  {
    number: 17,
    name: "Femme africaine digital business women de l'année",
    nominees: [
      "Annouchka ONDIAS-KOUAME",
      "Betty BÂ",
      "Croyance Angela MOKOKO",
      "Elmah CAMARA",
      "Gloire Mercia MOUNDANGO",
      "Irène MOUSSA-KEMBE",
      "Possibo Colette OUOBA",
      "Rukayatou OYEDIRAN SAKA",
      "Séraphine EKOA",
    ],
  },
  {
    number: 18,
    name: "Femme africaine Développeuse de l'année",
    nominees: [
      "Audrey MENGUE",
      "Blandine RUFINO",
      "Céverine-Élisée NKOUKOU NDZOGO",
      "Delia Jussie BABICKA",
      "Prisca Noudehouenou HOUNHOZOUNKOU",
      "Sawanatou AKOH N'DJARMA",
    ],
  },
  {
    number: 19,
    name: "Femme africaine Community manager de l'année",
    nominees: [
      "Ernestine PEMBA NZOKOU",
      "Félicité ANANOU",
      "Jenniela ABANG ELLA",
      "Nassrine GUALBERT AMADOU",
    ],
  },
  {
    number: 20,
    name: "Femme africaine Coach digitale de l'année",
    nominees: [
      "Aïcha KAPORO",
      "Bénédith KESSANY",
      "Coach Mada SANGARÉ",
      "Nina Prudence BIYOGUE",
      "Sylvie Touré",
    ],
  },
  {
    number: 21,
    name: "Femme africaine blogueuse / vlogueuse et podcasteuse de l'année",
    nominees: [
      "Aïssatou MBAYE",
      "Bassératou KINDO",
      "Diane Audrey NGAKO",
      "INadeBelle",
      "Marième Fatou DRAMÉ",
      "Naomi Dorothée ANGUEZOMO",
      "Sarra MESSAN",
      "Thécia Pharelle NYOMBA EKOMIE",
    ],
  },
  {
    number: 22,
    name: "Entreprise africaine digitale de l'année",
    nominees: [
      "B -IT SeureS Consulting",
      "Bamboo EMF",
      "Beauty Brunch Africa",
      "Digitech Africa",
      "E-Flow Gabon",
      "EDG Gabon",
      "Intrav",
      "La Peyrie EMF",
      "Rengus Digital",
      "ST Digital",
      "Wave Côte d'Ivoire",
    ],
  },
  {
    number: 23,
    name: "Administration Digitale Gabonaise de l'année",
    nominees: [
      "CNAMGS",
      "CNSS",
      "DGDI",
      "Ministère des Transports",
      "Trésor Public Gabon",
    ],
  },
];

/**
 * Orthographes différentes entre le Drive des dossiers (fiches techniques) et la liste officielle ci-dessus.
 * Elles servent uniquement à rattacher les dossiers ; les noms affichés restent ceux de la liste officielle
 * tant que l'organisation n'a pas validé de correction.
 * Source : fiches « FICHE TECHNIQUE DIWAA 2026 » (nom indiqué comme confirmé par la page officielle de vote).
 */
export const DRIVE_NAME_ALIASES: Readonly<Record<string, string>> = {
  "Bussine MBADINGA": "Bussine MBADING",
  "Deborah LUKALU": "Deborah LUKALU A",
};

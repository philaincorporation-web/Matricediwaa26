import type { SourceCategory } from "@/data/nominations-2026";

/** Clé de comparaison : casse, accents et espaces ignorés. */
export function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[\s ]+/g, " ")
    .trim();
}

export type IntegrityReport = {
  categoryCount: number;
  nominationCount: number;
  uniqueNomineeCount: number;
  perCategory: { number: number; name: string; count: number }[];
  /** Doublons dans une même catégorie : anomalie bloquante. */
  duplicatesWithinCategory: { category: number; name: string }[];
  /** Même nominée dans plusieurs catégories : normal, mais à signaler. */
  multiCategoryNominees: { name: string; categories: number[] }[];
  /** Numérotation non continue ou en double. */
  numberingIssues: string[];
};

export function buildIntegrityReport(categories: SourceCategory[]): IntegrityReport {
  const byNominee = new Map<string, { name: string; categories: number[] }>();
  const duplicatesWithinCategory: IntegrityReport["duplicatesWithinCategory"] = [];
  const numberingIssues: string[] = [];

  const numbers = categories.map((c) => c.number);
  numbers.forEach((n, i) => {
    if (n !== i + 1) numberingIssues.push(`Position ${i + 1} : catégorie numérotée ${n}.`);
  });

  for (const category of categories) {
    const seen = new Set<string>();
    for (const nominee of category.nominees) {
      const key = normalizeName(nominee);
      if (seen.has(key)) {
        duplicatesWithinCategory.push({ category: category.number, name: nominee });
        continue;
      }
      seen.add(key);
      const entry = byNominee.get(key) ?? { name: nominee, categories: [] };
      entry.categories.push(category.number);
      byNominee.set(key, entry);
    }
  }

  return {
    categoryCount: categories.length,
    nominationCount: categories.reduce((sum, c) => sum + c.nominees.length, 0),
    uniqueNomineeCount: byNominee.size,
    perCategory: categories.map((c) => ({ number: c.number, name: c.name, count: c.nominees.length })),
    duplicatesWithinCategory,
    multiCategoryNominees: [...byNominee.values()]
      .filter((e) => e.categories.length > 1)
      .sort((a, b) => b.categories.length - a.categories.length || a.name.localeCompare(b.name, "fr")),
    numberingIssues,
  };
}

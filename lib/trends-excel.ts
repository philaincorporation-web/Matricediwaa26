/**
 * Classeur Excel des tendances : une feuille de synthèse par catégorie, une feuille détaillée.
 * Contient exactement ce que la personne voit à l'écran (mêmes règles de visibilité).
 */
import ExcelJS from "exceljs";
import { TREND_MIN_EVALUATIONS, type Trends } from "./trends-service";

const NIGHT = "FF072E30";
const GOLD = "FFD6AF62";
const CREAM = "FFF8F4E9";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Libreville" });

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NIGHT } };
  row.alignment = { vertical: "middle" };
  row.height = 22;
}

export async function trendsWorkbook(trends: Trends, viewer: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Espace jury DIWAA 2026";
  wb.created = trends.generatedAt;

  const intro = [
    `${trends.campaignName} · Tendances provisoires du jury`,
    `Extrait le ${dateFormat.format(trends.generatedAt)} par ${viewer}. Document confidentiel : ce ne sont pas les résultats officiels.`,
    trends.full
      ? "Toutes les catégories. Moyenne des notes finales sur 100 des évaluations soumises à ce jour."
      : `Catégories où vous avez terminé vos évaluations. Moyenne mise à jour toutes les ${TREND_MIN_EVALUATIONS} évaluations reçues.`,
  ];

  /* Synthèse */
  const summary = wb.addWorksheet("Synthèse", { views: [{ state: "frozen", ySplit: 5 }] });
  summary.columns = [{ width: 8 }, { width: 58 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 40 }, { width: 14 }];
  intro.forEach((text, i) => {
    const row = summary.addRow([text]);
    summary.mergeCells(row.number, 1, row.number, 7);
    row.font = i === 0 ? { bold: true, size: 14, color: { argb: NIGHT } } : { italic: true, color: { argb: "FF5B6B6C" } };
  });
  summary.addRow([]);
  styleHeader(summary.addRow(["N°", "Catégorie", "Évaluations reçues", "Attendues", "Avancement", "En tête (provisoire)", "Moyenne"]));
  for (const c of trends.categories) {
    const leaders = c.rows.filter((r) => r.rank === 1);
    const row = summary.addRow([
      c.number,
      c.name,
      c.submitted,
      c.expected,
      c.expected > 0 ? c.submitted / c.expected : 0,
      leaders.map((l) => l.nominee).join(" / ") || "—",
      leaders[0]?.average ?? null,
    ]);
    row.getCell(5).numFmt = "0%";
    row.getCell(7).numFmt = "0.00";
  }
  if (trends.locked.length > 0) {
    summary.addRow([]);
    const note = summary.addRow([
      `Pas encore visibles (évaluations à terminer) : ${trends.locked.map((l) => `${String(l.number).padStart(2, "0")} (${l.remaining} restante${l.remaining > 1 ? "s" : ""})`).join(", ")}`,
    ]);
    summary.mergeCells(note.number, 1, note.number, 7);
    note.font = { italic: true };
  }

  /* Détail */
  const detail = wb.addWorksheet("Détail par catégorie", { views: [{ state: "frozen", ySplit: 1 }] });
  detail.columns = [
    { header: "N°", width: 8 },
    { header: "Catégorie", width: 50 },
    { header: "Rang provisoire", width: 16 },
    { header: "Nominée", width: 40 },
    { header: "Moyenne /100", width: 14 },
    { header: "Évaluations reçues", width: 18 },
    { header: "Attendues", width: 12 },
    { header: "Remarque", width: 34 },
  ];
  styleHeader(detail.getRow(1));
  detail.autoFilter = { from: "A1", to: "H1" };
  for (const c of trends.categories) {
    c.rows.forEach((r, i) => {
      const row = detail.addRow([
        c.number,
        c.name,
        r.rank,
        r.nominee,
        r.average,
        r.submitted,
        r.expected,
        r.tied ? "Ex æquo" : r.average === null && r.submitted > 0 ? `Moyenne affichée dès ${TREND_MIN_EVALUATIONS} évaluations` : r.submitted === 0 ? "Aucune évaluation" : "",
      ]);
      row.getCell(5).numFmt = "0.00";
      if (r.rank === 1) row.getCell(4).font = { bold: true };
      if (i % 2 === 0) row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: CREAM } };
    });
    const sep = detail.addRow([]);
    sep.border = { top: { style: "thin", color: { argb: GOLD } } };
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

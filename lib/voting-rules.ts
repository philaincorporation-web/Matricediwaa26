/**
 * Règles de sérieux du vote — sans dépendance à Next.js (testées sur PGlite).
 *
 * 1. Pas de soumission sans avoir ouvert, dans l'application, la fiche technique et chaque pièce justificative.
 * 2. Une catégorie commencée doit être terminée avant d'en commencer une autre.
 * 3. Les mêmes notes données à toutes les nominées d'une catégorie demandent une justification,
 *    validée par une présidente ou un Super Admin ; en attendant, ces votes ne comptent pas.
 */
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  categories,
  dossierViews,
  evaluationScores,
  evaluations,
  juryAssignments,
  juryRecusals,
  nominationDocuments,
  nominationDossiers,
  nominations,
  scoreJustifications,
} from "./db/schema";
import type { AnyDb, AnyTx } from "./db/types";
import { activeNomination, inCurrentCampaign } from "./nomination-filters";
import { CRITERION_CODES, type CriterionCode } from "./scoring/matrix";

const FICHE = "fiche";
const DRIVE_ID = /^[\w-]{10,}$/;

/* ───────────── 1. Dossier ouvert avant de soumettre ───────────── */

export type MissingItem = { target: string; label: string };

/** Éléments du dossier que le membre n'a pas encore ouverts (fiche technique, puis pièces hors photo). */
export async function missingDossierItems(db: AnyDb | AnyTx, userId: string, nominationId: string): Promise<MissingItem[]> {
  const [[dossier], documents, views] = await Promise.all([
    db.select({ ficheDocId: nominationDossiers.ficheDocId }).from(nominationDossiers).where(eq(nominationDossiers.nominationId, nominationId)),
    db
      .select({ id: nominationDocuments.id, name: nominationDocuments.name })
      .from(nominationDocuments)
      .where(and(eq(nominationDocuments.nominationId, nominationId), ne(nominationDocuments.kind, "photo")))
      .orderBy(asc(nominationDocuments.position)),
    db
      .select({ target: dossierViews.target })
      .from(dossierViews)
      .where(and(eq(dossierViews.userId, userId), eq(dossierViews.nominationId, nominationId))),
  ]);
  const opened = new Set(views.map((v) => v.target));
  const missing: MissingItem[] = [];
  if (dossier?.ficheDocId && DRIVE_ID.test(dossier.ficheDocId) && !opened.has(FICHE)) {
    missing.push({ target: FICHE, label: "Fiche technique complète" });
  }
  for (const d of documents) if (!opened.has(d.id)) missing.push({ target: d.id, label: d.name });
  return missing;
}

export function missingDossierMessage(missing: MissingItem[]) {
  const list = missing.map((m) => `« ${m.label} »`).join(", ");
  return missing.length > 1
    ? `Ouvrez d'abord tout le dossier : ${missing.length} éléments n'ont pas encore été consultés (${list}).`
    : `Ouvrez d'abord tout le dossier : ${list} n'a pas encore été consulté.`;
}

/* ───────────── 2. Une catégorie à la fois ───────────── */

export type OpenCategory = { id: string; number: number; name: string; done: number; total: number; href: string };

/**
 * Catégories que le membre a commencées (au moins une évaluation, même en brouillon) sans les avoir terminées
 * (toutes ses nominées à noter soumises). Tant que la liste n'est pas vide, seules ces catégories lui sont ouvertes.
 */
export async function unfinishedCategories(db: AnyDb | AnyTx, userId: string): Promise<OpenCategory[]> {
  const rows = await db
    .select({
      id: categories.id,
      number: categories.number,
      name: categories.name,
      started: sql<number>`count(${evaluations.id})`.mapWith(Number),
      total: sql<number>`count(*) filter (where ${juryRecusals.userId} is null)`.mapWith(Number),
      done: sql<number>`count(*) filter (where ${juryRecusals.userId} is null and ${evaluations.status} in ('submitted','resubmitted'))`.mapWith(
        Number,
      ),
      firstTodo: sql<string | null>`(array_agg(${nominations.id} order by ${nominations.position}) filter (where ${juryRecusals.userId} is null and (${evaluations.status} is null or ${evaluations.status} in ('draft','reopened'))))[1]`,
    })
    .from(juryAssignments)
    .innerJoin(categories, eq(categories.id, juryAssignments.categoryId))
    .innerJoin(nominations, and(eq(nominations.categoryId, categories.id), activeNomination()))
    .leftJoin(evaluations, and(eq(evaluations.nominationId, nominations.id), eq(evaluations.jurorId, userId)))
    .leftJoin(juryRecusals, and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, userId)))
    .where(and(eq(juryAssignments.userId, userId), inCurrentCampaign()))
    .groupBy(categories.id, categories.number, categories.name)
    .orderBy(asc(categories.number));
  return rows
    .filter((r) => r.started > 0 && r.done < r.total)
    .map((r) => ({
      id: r.id,
      number: r.number,
      name: r.name,
      done: r.done,
      total: r.total,
      href: r.firstTodo ? `/categories/${r.number}/${r.firstTodo}` : `/categories/${r.number}`,
    }));
}

/** null si le membre peut travailler dans cette catégorie ; sinon les catégories qu'il doit d'abord terminer. */
export async function categoryLock(db: AnyDb | AnyTx, userId: string, categoryId: string): Promise<OpenCategory[] | null> {
  const open = await unfinishedCategories(db, userId);
  if (open.length === 0 || open.some((c) => c.id === categoryId)) return null;
  return open;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function lockMessage(open: OpenCategory[]) {
  const names = open.map((c) => `${pad(c.number)} (${c.name})`).join(", ");
  return open.length > 1
    ? `Terminez d'abord les catégories que vous avez commencées : ${names}. Une catégorie se termine quand toutes ses nominées sont notées et soumises.`
    : `Terminez d'abord la catégorie ${names} : il vous reste ${open[0].total - open[0].done} nominée${open[0].total - open[0].done > 1 ? "s" : ""} à noter et soumettre.`;
}

/* ───────────── 3. Mêmes notes à toutes les nominées ───────────── */

export type ScoreSet = Partial<Record<CriterionCode, number>>;

/**
 * Si le membre vient de terminer la catégorie en donnant exactement les mêmes notes à toutes ses nominées
 * (au moins deux), renvoie ces notes ; sinon null.
 */
export async function identicalScoresInCategory(tx: AnyDb | AnyTx, userId: string, categoryId: string, campaignId: string) {
  const rows = await tx
    .select({ nominationId: nominations.id, status: evaluations.status, evaluationId: evaluations.id })
    .from(nominations)
    .leftJoin(
      evaluations,
      and(eq(evaluations.nominationId, nominations.id), eq(evaluations.jurorId, userId), eq(evaluations.campaignId, campaignId)),
    )
    .leftJoin(juryRecusals, and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, userId)))
    .where(and(eq(nominations.categoryId, categoryId), activeNomination(), sql`${juryRecusals.userId} is null`));
  if (rows.length < 2 || rows.some((r) => r.status !== "submitted" && r.status !== "resubmitted")) return null;

  const scores = await tx
    .select()
    .from(evaluationScores)
    .where(inArray(evaluationScores.evaluationId, rows.map((r) => r.evaluationId!)));
  const sets = new Map<string, ScoreSet>();
  for (const s of scores) {
    const set = sets.get(s.evaluationId) ?? {};
    set[s.criterionCode as CriterionCode] = s.score;
    sets.set(s.evaluationId, set);
  }
  const key = (s: ScoreSet | undefined) => CRITERION_CODES.map((c) => s?.[c] ?? "-").join(",");
  const first = sets.get(rows[0].evaluationId!);
  const same = rows.every((r) => key(sets.get(r.evaluationId!)) === key(first));
  return same ? { scores: first ?? {}, count: rows.length } : null;
}

/**
 * Condition SQL sur la table evaluations : écarte les évaluations dont la catégorie attend la validation
 * d'une justification. À ajouter à toute requête qui calcule des résultats ou des moyennes.
 */
export function notAwaitingJustification() {
  return sql`not exists (
    select 1 from ${scoreJustifications} sj
    join ${nominations} jn on jn.category_id = sj.category_id
    where jn.id = ${evaluations.nominationId} and sj.juror_id = ${evaluations.jurorId} and sj.status = 'pending'
  )`;
}

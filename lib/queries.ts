import "server-only";
import { can, isVotingRole, VOTING_ROLES } from "@/lib/auth/permissions";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { requirePermission, requireUser, type SessionUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  campaigns,
  categories,
  evaluations,
  juryAssignments,
  juryRecusals,
  nominationPosters,
  nominations,
  nominees,
  users,
} from "@/lib/db/schema";
import { activeNomination } from "@/lib/nomination-filters";

/**
 * Couche d'accès aux données (DAL). Chaque fonction exportée résout elle-même
 * l'utilisateur courant et applique ses droits : aucune ne prend d'identifiant d'utilisateur
 * en paramètre, pour qu'un appelant ne puisse pas demander les données d'un autre.
 */

const SUBMITTED = ["submitted", "resubmitted"] as const;

export async function getCurrentCampaign() {
  const [campaign] = await db.select().from(campaigns).orderBy(desc(campaigns.year)).limit(1);
  return campaign ?? null;
}

/** Catégories visibles : toutes pour l'administration, celles affectées pour un juré. */
async function visibleCategoryIds(user: SessionUser, campaignId: string): Promise<string[] | "all"> {
  if (user.role !== "juror") return "all";
  const rows = await db
    .select({ id: juryAssignments.categoryId })
    .from(juryAssignments)
    .innerJoin(categories, eq(categories.id, juryAssignments.categoryId))
    .where(and(eq(juryAssignments.userId, user.id), eq(categories.campaignId, campaignId)));
  return rows.map((r) => r.id);
}

export type CategoryCard = {
  id: string;
  number: number;
  name: string;
  family: string | null;
  familyOrder: number | null;
  hasSpecificCriterion: boolean;
  nominationCount: number;
  /** Juré : ses évaluations soumises. Administration : total soumis. */
  submittedCount: number;
  /** Juré : nominations à évaluer (hors récusations). Administration : évaluations attendues. */
  expectedCount: number;
};

export async function listCategories(): Promise<{ campaign: typeof campaigns.$inferSelect | null; items: CategoryCard[] }> {
  const user = await requirePermission("categories.view");
  const campaign = await getCurrentCampaign();
  if (!campaign) return { campaign: null, items: [] };

  const visible = await visibleCategoryIds(user, campaign.id);
  if (visible !== "all" && visible.length === 0) return { campaign, items: [] };

  const base = await db
    .select({
      id: categories.id,
      number: categories.number,
      name: categories.name,
      family: categories.family,
      familyOrder: categories.familyOrder,
      specific: categories.specificCriterionLabel,
      nominationCount: count(nominations.id),
    })
    .from(categories)
    .leftJoin(nominations, and(eq(nominations.categoryId, categories.id), activeNomination()))
    .where(
      and(eq(categories.campaignId, campaign.id), visible === "all" ? undefined : inArray(categories.id, visible)),
    )
    .groupBy(categories.id)
    .orderBy(asc(categories.number));

  const progress = user.role === "juror" ? await jurorProgress(user.id, campaign.id) : await globalProgress(campaign.id);

  return {
    campaign,
    items: base.map((c) => ({
      id: c.id,
      number: c.number,
      name: c.name,
      family: c.family,
      familyOrder: c.familyOrder,
      hasSpecificCriterion: Boolean(c.specific),
      nominationCount: c.nominationCount,
      submittedCount: progress.get(c.id)?.submitted ?? 0,
      expectedCount: progress.get(c.id)?.expected ?? (user.role === "juror" ? c.nominationCount : 0),
    })),
  };
}

type Progress = Map<string, { submitted: number; expected: number }>;

/** Progression personnelle : uniquement des comptes, jamais de notes. */
async function jurorProgress(jurorId: string, campaignId: string): Promise<Progress> {
  const rows = await db
    .select({
      categoryId: nominations.categoryId,
      expected: sql<number>`count(*) filter (where ${juryRecusals.userId} is null)`.mapWith(Number),
      submitted: sql<number>`count(*) filter (where ${evaluations.status} in ('submitted','resubmitted'))`.mapWith(Number),
    })
    .from(nominations)
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .innerJoin(
      juryAssignments,
      and(eq(juryAssignments.categoryId, nominations.categoryId), eq(juryAssignments.userId, jurorId)),
    )
    .leftJoin(juryRecusals, and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, jurorId)))
    .leftJoin(
      evaluations,
      and(
        eq(evaluations.nominationId, nominations.id),
        eq(evaluations.jurorId, jurorId),
        eq(evaluations.campaignId, campaignId),
      ),
    )
    .where(and(eq(categories.campaignId, campaignId), activeNomination()))
    .groupBy(nominations.categoryId);
  return new Map(rows.map((r) => [r.categoryId, { submitted: r.submitted, expected: r.expected }]));
}

/** Progression collective : évaluations attendues (affectations × nominations − récusations) et soumises. */
async function globalProgress(campaignId: string): Promise<Progress> {
  const expectedRows = await db
    .select({
      categoryId: nominations.categoryId,
      expected: sql<number>`count(*) filter (where ${juryRecusals.userId} is null)`.mapWith(Number),
    })
    .from(nominations)
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .innerJoin(juryAssignments, eq(juryAssignments.categoryId, nominations.categoryId))
    // Seuls les membres qui votent sont attendus : un Super Admin affecté à une catégorie ne vote pas.
    .innerJoin(users, and(eq(users.id, juryAssignments.userId), eq(users.status, "active"), inArray(users.role, [...VOTING_ROLES])))
    .leftJoin(
      juryRecusals,
      and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, juryAssignments.userId)),
    )
    .where(and(eq(categories.campaignId, campaignId), activeNomination()))
    .groupBy(nominations.categoryId);

  const submittedRows = await db
    .select({ categoryId: nominations.categoryId, submitted: count() })
    .from(evaluations)
    .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
    .where(and(eq(evaluations.campaignId, campaignId), inArray(evaluations.status, [...SUBMITTED]), activeNomination()))
    .groupBy(nominations.categoryId);

  const map: Progress = new Map();
  for (const r of expectedRows) map.set(r.categoryId, { expected: r.expected, submitted: 0 });
  for (const r of submittedRows) {
    const entry = map.get(r.categoryId) ?? { expected: 0, submitted: 0 };
    entry.submitted = r.submitted;
    map.set(r.categoryId, entry);
  }
  return map;
}

export function isCategoryComplete(c: Pick<CategoryCard, "expectedCount" | "submittedCount">) {
  return c.expectedCount > 0 && c.submittedCount >= c.expectedCount;
}

export type NominationRow = {
  id: string;
  position: number;
  nomineeId: string;
  displayName: string;
  photoUrl: string | null;
  /** Empreinte de l'affiche officielle, si elle a été importée. */
  posterHash: string | null;
  headline: string | null;
  otherCategories: number;
  /** Statut personnel du juré ; null pour l'administration. */
  myStatus: "todo" | "draft" | "submitted" | "recused" | null;
};

export async function getCategoryDetail(number: number) {
  const user = await requirePermission("nominees.view");
  const campaign = await getCurrentCampaign();
  if (!campaign) return null;

  const [category] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.campaignId, campaign.id), eq(categories.number, number)))
    .limit(1);
  if (!category) return null;

  const visible = await visibleCategoryIds(user, campaign.id);
  if (visible !== "all" && !visible.includes(category.id)) return null;

  const rows = await db
    .select({
      id: nominations.id,
      position: nominations.position,
      nomineeId: nominees.id,
      displayName: nominees.displayName,
      photoUrl: nominees.photoUrl,
      posterHash: nominationPosters.sourceHash,
      headline: nominees.headline,
      otherCategories: sql<number>`(select count(*) - 1 from ${nominations} n2 where n2.nominee_id = ${nominees.id} and n2.withdrawn_at is null)`.mapWith(Number),
    })
    .from(nominations)
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .leftJoin(nominationPosters, eq(nominationPosters.nominationId, nominations.id))
    .where(and(eq(nominations.categoryId, category.id), activeNomination()))
    .orderBy(asc(nominations.position));

  // Nominations retirées : visibles de la seule direction (Super Admins, présidentes), pour pouvoir les rétablir.
  const withdrawn = can(user.role, "nominations.manage")
    ? await db
        .select({
          id: nominations.id,
          displayName: nominees.displayName,
          withdrawnAt: nominations.withdrawnAt,
          withdrawnReason: nominations.withdrawnReason,
        })
        .from(nominations)
        .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
        .where(and(eq(nominations.categoryId, category.id), sql`${nominations.withdrawnAt} is not null`))
        .orderBy(asc(nominations.position))
    : [];

  let statusById = new Map<string, NominationRow["myStatus"]>();
  // Statut personnel pour tout membre qui vote (jurés et présidentes).
  if (isVotingRole(user.role) && rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const [evals, recusals] = await Promise.all([
      db
        .select({ nominationId: evaluations.nominationId, status: evaluations.status })
        .from(evaluations)
        .where(and(eq(evaluations.jurorId, user.id), eq(evaluations.campaignId, campaign.id), inArray(evaluations.nominationId, ids))),
      db
        .select({ nominationId: juryRecusals.nominationId })
        .from(juryRecusals)
        .where(and(eq(juryRecusals.userId, user.id), inArray(juryRecusals.nominationId, ids))),
    ]);
    statusById = new Map(ids.map((id) => [id, "todo" as const]));
    for (const e of evals) statusById.set(e.nominationId, SUBMITTED.includes(e.status as never) ? "submitted" : "draft");
    for (const r of recusals) statusById.set(r.nominationId, "recused");
  }

  return {
    campaign,
    category,
    nominations: rows.map<NominationRow>((r) => ({ ...r, myStatus: statusById.get(r.id) ?? null })),
    withdrawn,
  };
}

/** Noms des nominées déjà connues (suggestions à l'ajout d'une nomination). Direction uniquement. */
export async function listNomineeNames() {
  await requirePermission("nominations.manage");
  const rows = await db.select({ name: nominees.displayName }).from(nominees).orderBy(asc(nominees.displayName));
  return rows.map((r) => r.name);
}

export async function getOverview() {
  const user = await requireUser();
  const { campaign, items } = await listCategories();
  const nominationCount = items.reduce((s, c) => s + c.nominationCount, 0);
  const submitted = items.reduce((s, c) => s + c.submittedCount, 0);
  const expected = items.reduce((s, c) => s + c.expectedCount, 0);
  const completeCategories = items.filter(isCategoryComplete).length;
  const startedCategories = items.filter((c) => c.submittedCount > 0 && !isCategoryComplete(c)).length;
  const missingSpecific = items.filter((c) => !c.hasSpecificCriterion).length;

  let jurorCount: number | null = null;
  if (user.role !== "juror") {
    const [row] = await db
      .select({ n: count() })
      .from(users)
      .where(and(inArray(users.role, [...VOTING_ROLES]), eq(users.status, "active")));
    jurorCount = row.n;
  }

  return {
    user,
    campaign,
    categories: items,
    stats: {
      categoryCount: items.length,
      nominationCount,
      submitted,
      expected,
      remaining: Math.max(expected - submitted, 0),
      rate: expected > 0 ? submitted / expected : 0,
      completeCategories,
      startedCategories,
      notStartedCategories: items.length - completeCategories - startedCategories,
      missingSpecific,
      jurorCount,
    },
  };
}

/** Nombre de catégories de la campagne en cours. */
export async function countCategories() {
  const campaign = await getCurrentCampaign();
  if (!campaign) return 0;
  const [row] = await db.select({ n: count() }).from(categories).where(eq(categories.campaignId, campaign.id));
  return row.n;
}

export async function listMembers() {
  await requirePermission("accounts.manage");
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      status: users.status,
      lastLoginAt: users.lastLoginAt,
      createdAt: users.createdAt,
      trendsEnabled: users.trendsEnabled,
      trendsExportEnabled: users.trendsExportEnabled,
      assignedCategories: sql<number>`(select count(*) from ${juryAssignments} ja where ja.user_id = ${users.id})`.mapWith(Number),
    })
    .from(users)
    // Les comptes supprimés (conservés pour l'historique) n'apparaissent plus.
    .where(sql`${users.email} not like ${"%@compte-supprime.invalid"}`)
    .orderBy(asc(users.role), asc(users.name));
}

/** Regroupe des catégories par grande famille (ordre du Drive), les catégories sans famille en dernier. */
export function groupByFamily<T extends { family: string | null; familyOrder: number | null; number: number }>(items: T[]) {
  const groups = new Map<string, { family: string | null; order: number; items: T[] }>();
  for (const item of items) {
    const key = item.family ?? "";
    if (!groups.has(key)) groups.set(key, { family: item.family, order: item.family ? (item.familyOrder ?? 50) : 99, items: [] });
    groups.get(key)!.items.push(item);
  }
  return [...groups.values()]
    .sort((a, b) => a.order - b.order)
    .map((g) => ({ ...g, items: g.items.sort((a, b) => a.number - b.number) }));
}

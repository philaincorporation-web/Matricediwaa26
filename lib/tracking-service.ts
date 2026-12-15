/**
 * Suivi des évaluations pour l'organisation — sans dépendance à Next.js (testé sur PGlite).
 * Ne sélectionne JAMAIS de note ni de total : uniquement des statuts, des comptes et des dates.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { can, VOTING_ROLES } from "./auth/permissions";
import {
  auditLogs,
  campaigns,
  categories,
  evaluations,
  juryAssignments,
  juryRecusals,
  nominations,
  nominees,
  notifications,
  users,
} from "./db/schema";
import { activeNomination } from "./nomination-filters";

/** Une fois le dépouillement autorisé, les affectations ne bougent plus : elles fixent le nombre d'évaluations attendues. */
const ASSIGNMENTS_LOCKED = ["counting_authorized", "results_validated", "results_published"];
const LOCKED_MESSAGE = "Le dépouillement a commencé : les affectations ne peuvent plus changer.";
import type { AnyDb } from "./db/types";
import { consultedPairs } from "./dossier-service";
import type { Actor } from "./evaluation-service";

export class TrackingAccessError extends Error {}


/**
 * Paires attendues : chaque nomination × chaque juré actif affecté à sa catégorie,
 * rapprochées de l'évaluation éventuelle. Les récusations sont marquées, pas comptées.
 */
function pairsQuery(db: AnyDb, campaignId: string, categoryId?: string) {
  return db
    .select({
      categoryId: categories.id,
      nominationId: nominations.id,
      jurorId: juryAssignments.userId,
      recused: sql<boolean>`${juryRecusals.userId} is not null`.mapWith(Boolean),
      recusalReason: juryRecusals.reason,
      evaluationId: evaluations.id,
      status: evaluations.status,
      submittedAt: evaluations.submittedAt,
      updatedAt: evaluations.updatedAt,
    })
    .from(nominations)
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .innerJoin(juryAssignments, eq(juryAssignments.categoryId, categories.id))
    .innerJoin(users, and(eq(users.id, juryAssignments.userId), inArray(users.role, [...VOTING_ROLES]), eq(users.status, "active")))
    .leftJoin(juryRecusals, and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, juryAssignments.userId)))
    .leftJoin(
      evaluations,
      and(
        eq(evaluations.nominationId, nominations.id),
        eq(evaluations.jurorId, juryAssignments.userId),
        eq(evaluations.campaignId, campaignId),
      ),
    )
    .where(and(eq(categories.campaignId, campaignId), categoryId ? eq(categories.id, categoryId) : undefined, activeNomination()));
}

type Counter = { expected: number; submitted: number; drafts: number };
const emptyCounter = (): Counter => ({ expected: 0, submitted: 0, drafts: 0 });

function tally(counter: Counter, row: { recused: boolean; status: string | null }) {
  if (row.recused) return;
  counter.expected += 1;
  if (row.status === "submitted" || row.status === "resubmitted") counter.submitted += 1;
  else if (row.status === "draft" || row.status === "reopened") counter.drafts += 1;
}

export async function getCampaignTracking(db: AnyDb, actor: Actor) {
  if (!can(actor.role, "progress.viewGlobal")) throw new TrackingAccessError("Accès refusé.");
  const [campaign] = await db.select().from(campaigns).orderBy(sql`${campaigns.year} desc`).limit(1);
  if (!campaign) return null;

  const [cats, jurors, pairs] = await Promise.all([
    db
      .select({
        id: categories.id,
        number: categories.number,
        name: categories.name,
        hasSpecific: sql<boolean>`${categories.specificCriterionLabel} is not null`.mapWith(Boolean),
        nominationCount: sql<number>`(select count(*) from ${nominations} n where n.category_id = ${categories.id} and n.withdrawn_at is null)`.mapWith(Number),
      })
      .from(categories)
      .where(eq(categories.campaignId, campaign.id))
      .orderBy(asc(categories.number)),
    db
      .select({ id: users.id, name: users.name, email: users.email, status: users.status, lastLoginAt: users.lastLoginAt })
      .from(users)
      .where(inArray(users.role, [...VOTING_ROLES]))
      .orderBy(asc(users.name)),
    pairsQuery(db, campaign.id),
  ]);

  const byCategory = new Map(cats.map((c) => [c.id, { ...emptyCounter(), jurors: new Set<string>() }]));
  const byJuror = new Map(
    jurors.map((j) => [j.id, { ...emptyCounter(), categories: new Set<string>(), lastActivityAt: null as Date | null, lastSubmittedAt: null as Date | null }]),
  );
  const totals = emptyCounter();

  for (const p of pairs) {
    const cat = byCategory.get(p.categoryId);
    const jur = byJuror.get(p.jurorId);
    if (cat) {
      tally(cat, p);
      cat.jurors.add(p.jurorId);
    }
    if (jur) {
      tally(jur, p);
      jur.categories.add(p.categoryId);
      const activity = p.submittedAt ?? (p.status ? p.updatedAt : null);
      if (activity && (!jur.lastActivityAt || activity > jur.lastActivityAt)) jur.lastActivityAt = activity;
      if (!p.recused && p.submittedAt && (!jur.lastSubmittedAt || p.submittedAt > jur.lastSubmittedAt)) jur.lastSubmittedAt = p.submittedAt;
    }
    tally(totals, p);
  }

  const categoryRows = cats.map((c) => {
    const t = byCategory.get(c.id)!;
    return {
      ...c,
      jurorCount: t.jurors.size,
      expected: t.expected,
      submitted: t.submitted,
      drafts: t.drafts,
      complete: t.expected > 0 && t.submitted === t.expected,
    };
  });

  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status },
    totals: {
      ...totals,
      rate: totals.expected > 0 ? totals.submitted / totals.expected : 0,
      categories: cats.length,
      completeCategories: categoryRows.filter((c) => c.complete).length,
      categoriesWithoutJury: categoryRows.filter((c) => c.jurorCount === 0).length,
      categoriesWithoutSpecific: categoryRows.filter((c) => !c.hasSpecific).length,
      activeJurors: jurors.filter((j) => j.status === "active").length,
    },
    categories: categoryRows,
    jurors: jurors.map((j) => {
      const t = byJuror.get(j.id)!;
      return {
        id: j.id,
        name: j.name,
        email: j.email,
        status: j.status,
        lastLoginAt: j.lastLoginAt,
        assignedCategories: t.categories.size,
        expected: t.expected,
        submitted: t.submitted,
        drafts: t.drafts,
        lastActivityAt: t.lastActivityAt,
        /** Toutes les évaluations attendues sont soumises (une évaluation rouverte ne compte plus). */
        complete: t.expected > 0 && t.submitted === t.expected,
        /** Date de la dernière soumission : fin du vote quand `complete`. */
        completedAt: t.expected > 0 && t.submitted === t.expected ? t.lastSubmittedAt : null,
        /** Le membre a reçu toutes les catégories de la campagne. */
        allCategories: t.categories.size === cats.length,
      };
    }),
  };
}

export type CellStatus = "todo" | "draft" | "reopened" | "submitted" | "resubmitted" | "recused";

/** Matrice nominations × jurés d'une catégorie. L'identifiant d'évaluation n'est fourni qu'au Super Admin (réouverture). */
export async function getCategoryTracking(db: AnyDb, actor: Actor, categoryNumber: number) {
  if (!can(actor.role, "progress.viewGlobal")) throw new TrackingAccessError("Accès refusé.");
  const [campaign] = await db.select().from(campaigns).orderBy(sql`${campaigns.year} desc`).limit(1);
  if (!campaign) return null;
  const [category] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.campaignId, campaign.id), eq(categories.number, categoryNumber)));
  if (!category) return null;

  const [rows, jurors, pairs] = await Promise.all([
    db
      .select({ id: nominations.id, name: nominees.displayName })
      .from(nominations)
      .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
      .where(and(eq(nominations.categoryId, category.id), activeNomination()))
      .orderBy(asc(nominations.position)),
    db
      .select({ id: users.id, name: users.name })
      .from(juryAssignments)
      .innerJoin(users, and(eq(users.id, juryAssignments.userId), inArray(users.role, [...VOTING_ROLES]), eq(users.status, "active")))
      .where(eq(juryAssignments.categoryId, category.id))
      .orderBy(asc(users.name)),
    pairsQuery(db, campaign.id, category.id),
  ]);
  const consulted = await consultedPairs(db, category.id);

  const canReopen = can(actor.role, "evaluations.reopen");
  const isSuperAdmin = can(actor.role, "recusals.manage");
  const cells = new Map<
    string,
    { status: CellStatus; submittedAt: Date | null; evaluationId: string | null; recusalReason: string | null; dossierOpened: boolean }
  >();
  const counter = emptyCounter();
  for (const p of pairs) {
    tally(counter, p);
    const status: CellStatus = p.recused ? "recused" : ((p.status as CellStatus | null) ?? "todo");
    cells.set(`${p.nominationId}:${p.jurorId}`, {
      status,
      submittedAt: p.submittedAt,
      evaluationId: canReopen && (status === "submitted" || status === "resubmitted") ? p.evaluationId : null,
      // Le motif d'une récusation n'est communiqué qu'au Super Admin.
      recusalReason: isSuperAdmin ? p.recusalReason : null,
      dossierOpened: consulted.has(`${p.nominationId}:${p.jurorId}`),
    });
  }

  return {
    campaign: { id: campaign.id, status: campaign.status },
    category: { id: category.id, number: category.number, name: category.name, hasSpecific: Boolean(category.specificCriterionLabel) },
    nominations: rows,
    jurors,
    cells: Object.fromEntries(cells),
    counts: counter,
    canReopen: canReopen && campaign.status === "open",
    canManageRecusals: isSuperAdmin && (campaign.status === "preparation" || campaign.status === "open"),
  };
}

export class AssignmentError extends Error {}

/**
 * Remplace les jurés affectés à une catégorie (Super Admin).
 * Refuse de retirer un juré qui a déjà commencé à évaluer dans la catégorie : ses évaluations
 * sortiraient du décompte sans être supprimées.
 */
export async function setCategoryAssignments(
  db: AnyDb,
  actor: Actor,
  categoryId: string,
  jurorIds: string[],
  meta: { ip: string | null },
) {
  if (!can(actor.role, "accounts.manage")) throw new AssignmentError("Accès refusé.");
  const wanted = [...new Set(jurorIds)];

  return db.transaction(async (tx) => {
    const [category] = await tx
      .select({ id: categories.id, status: campaigns.status })
      .from(categories)
      .innerJoin(campaigns, eq(campaigns.id, categories.campaignId))
      .where(eq(categories.id, categoryId))
      .for("update", { of: categories });
    if (!category) throw new AssignmentError("Catégorie introuvable.");
    if (ASSIGNMENTS_LOCKED.includes(category.status)) throw new AssignmentError(LOCKED_MESSAGE);

    if (wanted.length > 0) {
      const valid = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(inArray(users.id, wanted), inArray(users.role, [...VOTING_ROLES]), sql`${users.status} in ('active','invited')`));
      if (valid.length !== wanted.length) throw new AssignmentError("Seuls des comptes de membres du jury peuvent être affectés.");
    }

    const current = await tx.select({ id: juryAssignments.userId }).from(juryAssignments).where(eq(juryAssignments.categoryId, categoryId));
    const currentIds = new Set(current.map((c) => c.id));
    const toAdd = wanted.filter((id) => !currentIds.has(id));
    const toRemove = [...currentIds].filter((id) => !wanted.includes(id));

    if (toRemove.length > 0) {
      const started = await tx
        .select({ name: users.name })
        .from(evaluations)
        .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
        .innerJoin(users, eq(users.id, evaluations.jurorId))
        .where(and(eq(nominations.categoryId, categoryId), inArray(evaluations.jurorId, toRemove)))
        .groupBy(users.name);
      if (started.length > 0) {
        throw new AssignmentError(
          `Impossible de retirer ${started.map((s) => s.name).join(", ")} : des évaluations ont déjà été commencées dans cette catégorie.`,
        );
      }
      await tx
        .delete(juryAssignments)
        .where(and(eq(juryAssignments.categoryId, categoryId), inArray(juryAssignments.userId, toRemove)));
    }
    if (toAdd.length > 0) {
      await tx.insert(juryAssignments).values(toAdd.map((userId) => ({ userId, categoryId, assignedBy: actor.id })));
      await tx.insert(notifications).values(
        toAdd.map((userId) => ({
          userId,
          type: "jury.assigned",
          title: "Une nouvelle catégorie vous a été confiée.",
          href: `/categories`,
        })),
      );
    }
    if (toAdd.length + toRemove.length > 0) {
      await tx.insert(auditLogs).values({
        actorId: actor.id,
        action: "jury.assignments_changed",
        entityType: "category",
        entityId: categoryId,
        metadata: { added: toAdd, removed: toRemove },
        ip: meta.ip,
      });
    }
    return { added: toAdd.length, removed: toRemove.length };
  });
}

/** Jurés pouvant être affectés (actifs ou invités), pour le formulaire d'affectation. */
export async function listAssignableJurors(db: AnyDb, actor: Actor, categoryId: string) {
  if (!can(actor.role, "accounts.manage")) return null;
  return db
    .select({
      id: users.id,
      name: users.name,
      status: users.status,
      assigned: sql<boolean>`exists (select 1 from ${juryAssignments} ja where ja.user_id = ${users.id} and ja.category_id = ${categoryId})`.mapWith(Boolean),
    })
    .from(users)
    .where(and(inArray(users.role, [...VOTING_ROLES]), sql`${users.status} in ('active','invited')`))
    .orderBy(asc(users.name));
}

/**
 * Confie à un membre du jury toutes les catégories de la campagne (celles qui lui manquent).
 * Utile à la création d'un compte et à la réactivation d'un membre révoqué ou suspendu.
 */
export async function assignAllCategories(db: AnyDb, actor: Actor, userId: string, meta: { ip: string | null }) {
  if (!can(actor.role, "accounts.manage")) throw new AssignmentError("Accès refusé.");
  return db.transaction(async (tx) => {
    const [member] = await tx.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, userId));
    if (!member) throw new AssignmentError("Compte introuvable.");
    if (!(VOTING_ROLES as readonly string[]).includes(member.role)) {
      throw new AssignmentError("Seuls les membres du jury qui votent reçoivent des catégories.");
    }
    const [campaign] = await tx.select({ id: campaigns.id, status: campaigns.status }).from(campaigns).orderBy(sql`${campaigns.year} desc`).limit(1);
    if (!campaign) throw new AssignmentError("Aucune campagne.");
    if (ASSIGNMENTS_LOCKED.includes(campaign.status)) throw new AssignmentError(LOCKED_MESSAGE);
    const cats = await tx.select({ id: categories.id }).from(categories).where(eq(categories.campaignId, campaign.id));
    const added = cats.length
      ? await tx
          .insert(juryAssignments)
          .values(cats.map((c) => ({ userId, categoryId: c.id, assignedBy: actor.id })))
          .onConflictDoNothing()
          .returning({ categoryId: juryAssignments.categoryId })
      : [];
    if (added.length > 0) {
      await tx.insert(notifications).values({
        userId,
        type: "jury.assigned",
        title: added.length === cats.length ? "Toutes les catégories vous ont été confiées." : `${added.length} nouvelles catégories vous ont été confiées.`,
        href: "/categories",
      });
      await tx.insert(auditLogs).values({
        actorId: actor.id,
        action: "jury.assigned_all",
        entityType: "user",
        entityId: userId,
        metadata: { categories: cats.length, added: added.length },
        ip: meta.ip,
      });
    }
    return { added: added.length, total: cats.length };
  });
}

/**
 * Aperçu du quorum et relance des jurés.
 *
 * - L'aperçu ne donne que des comptes (évaluations reçues / attendues), jamais de moyenne :
 *   il peut donc être consulté par la direction à toutes les étapes, avant même le dépouillement.
 * - La liste des jurés en retard et les relances sont réservées aux Super Admins.
 * - Une relance n'a de sens que pendant la notation (après, un juré ne peut plus voter) ;
 *   un même juré n'est pas relancé deux fois dans l'heure.
 * Sans dépendance à Next.js.
 */
import { and, asc, desc, eq, inArray, max, sql } from "drizzle-orm";
import { can, VOTING_ROLES } from "./auth/permissions";
import { auditLogs, campaignResults, campaigns, categories, evaluations, juryAssignments, juryRecusals, nominations, nominees, notifications, users } from "./db/schema";
import type { AnyDb, AnyTx } from "./db/types";
import type { Actor, RequestMeta } from "./evaluation-service";
import { activeNomination } from "./nomination-filters";
import { computeResults } from "./results-service";

export const REMINDER_COOLDOWN_MS = 60 * 60 * 1000;

export class QuorumError extends Error {}

export type QuorumRow = { categoryNumber: number; categoryName: string; nominationId: string; nominee: string; submitted: number; expected: number };

export type MissingNomination = { categoryNumber: number; nominee: string; href: string };

export type LateJuror = {
  id: string;
  name: string;
  missing: MissingNomination[];
  lastReminderAt: Date | null;
  /** Relance possible maintenant (notation ouverte, pas déjà relancé dans l'heure). */
  canRemind: boolean;
};

export type QuorumOverview = {
  status: string;
  quorum: number | null;
  rows: QuorumRow[];
  /** null : réservé aux Super Admins. */
  jurors: LateJuror[] | null;
  /** La notation est ouverte : les relances servent à quelque chose. */
  remindersOpen: boolean;
};

async function latestCampaign(db: AnyDb) {
  const [c] = await db.select().from(campaigns).orderBy(desc(campaigns.year)).limit(1);
  return c ?? null;
}

/** Évaluations encore attendues, par juré actif (hors récusations), dans l'ordre des catégories. */
export async function missingByJuror(db: AnyDb | AnyTx, campaignId: string) {
  const rows = await db
    .select({
      userId: users.id,
      name: users.name,
      categoryNumber: categories.number,
      nominationId: nominations.id,
      nominee: nominees.displayName,
    })
    .from(juryAssignments)
    .innerJoin(users, eq(users.id, juryAssignments.userId))
    .innerJoin(categories, eq(categories.id, juryAssignments.categoryId))
    .innerJoin(nominations, and(eq(nominations.categoryId, categories.id), activeNomination()))
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .leftJoin(juryRecusals, and(eq(juryRecusals.nominationId, nominations.id), eq(juryRecusals.userId, users.id)))
    .leftJoin(
      evaluations,
      and(eq(evaluations.nominationId, nominations.id), eq(evaluations.jurorId, users.id), eq(evaluations.campaignId, campaignId)),
    )
    .where(
      and(
        eq(categories.campaignId, campaignId),
        eq(users.status, "active"),
        inArray(users.role, [...VOTING_ROLES]),
        sql`${juryRecusals.userId} is null`,
        sql`(${evaluations.status} is null or ${evaluations.status} not in ('submitted','resubmitted'))`,
      ),
    )
    .orderBy(asc(users.name), asc(categories.number), asc(nominations.position));

  const byJuror = new Map<string, { id: string; name: string; missing: MissingNomination[] }>();
  for (const r of rows) {
    const j = byJuror.get(r.userId) ?? { id: r.userId, name: r.name, missing: [] };
    j.missing.push({ categoryNumber: r.categoryNumber, nominee: r.nominee, href: `/categories/${r.categoryNumber}/${r.nominationId}` });
    byJuror.set(r.userId, j);
  }
  return [...byJuror.values()];
}

async function lastReminders(db: AnyDb, userIds: string[]) {
  if (userIds.length === 0) return new Map<string, Date>();
  const rows = await db
    .select({ userId: notifications.userId, at: max(notifications.createdAt) })
    .from(notifications)
    .where(and(inArray(notifications.userId, userIds), eq(notifications.type, "evaluation.reminder")))
    .groupBy(notifications.userId);
  return new Map(rows.filter((r) => r.at).map((r) => [r.userId, r.at as Date]));
}

export async function getQuorumOverview(db: AnyDb, actor: Actor, now = new Date()): Promise<QuorumOverview | null> {
  if (!can(actor.role, "results.view")) throw new QuorumError("Accès refusé.");
  const campaign = await latestCampaign(db);
  if (!campaign) return null;

  // Comptes seulement : aucune moyenne ne sort de ce service.
  const results = await computeResults(db, campaign);
  const rows: QuorumRow[] = results.flatMap((c) =>
    c.nominations.map((n) => ({
      categoryNumber: c.number,
      categoryName: c.name,
      nominationId: n.nominationId,
      nominee: n.nomineeName,
      submitted: n.submitted,
      expected: n.expected,
    })),
  );

  const remindersOpen = campaign.status === "open";
  let jurors: LateJuror[] | null = null;
  if (can(actor.role, "jury.remind")) {
    const late = await missingByJuror(db, campaign.id);
    const last = await lastReminders(db, late.map((j) => j.id));
    jurors = late
      .map((j) => {
        const lastReminderAt = last.get(j.id) ?? null;
        const cooled = !lastReminderAt || now.getTime() - lastReminderAt.getTime() >= REMINDER_COOLDOWN_MS;
        return { ...j, lastReminderAt, canRemind: remindersOpen && cooled };
      })
      .sort((a, b) => b.missing.length - a.missing.length || a.name.localeCompare(b.name, "fr"));
  }
  return { status: campaign.status, quorum: campaign.quorum, rows, jurors, remindersOpen };
}

export type ReminderSent = { userId: string; name: string; email: string; missing: number; href: string; closesAt: Date | null };

/**
 * Relance les jurés choisis (ou tous ceux qui ont des évaluations en attente) : notification (et push)
 * avec un lien vers la première nominée à noter. Renvoie les personnes relancées, pour un éventuel e-mail.
 */
export async function remindJurors(
  db: AnyDb,
  actor: Actor,
  target: { userIds: string[] } | "all",
  meta: RequestMeta,
  now = new Date(),
): Promise<{ sent: ReminderSent[]; skipped: number }> {
  if (!can(actor.role, "jury.remind")) throw new QuorumError("Seul un Super Admin peut relancer le jury.");
  const campaign = await latestCampaign(db);
  if (!campaign) throw new QuorumError("Aucune campagne.");
  if (campaign.status !== "open") throw new QuorumError("La notation n'est pas ouverte : une relance ne permettrait pas de voter.");

  const late = await missingByJuror(db, campaign.id);
  const wanted = target === "all" ? late : late.filter((j) => target.userIds.includes(j.id));
  const last = await lastReminders(db, wanted.map((j) => j.id));
  const due = wanted.filter((j) => {
    const at = last.get(j.id);
    return !at || now.getTime() - at.getTime() >= REMINDER_COOLDOWN_MS;
  });
  if (due.length === 0) return { sent: [], skipped: wanted.length };

  const emails = await db.select({ id: users.id, email: users.email }).from(users).where(inArray(users.id, due.map((j) => j.id)));
  const emailOf = new Map(emails.map((e) => [e.id, e.email]));
  const until = campaign.closesAt
    ? ` avant le ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Libreville" }).format(campaign.closesAt)}`
    : " avant la clôture";

  const sent: ReminderSent[] = due.map((j) => ({
    userId: j.id,
    name: j.name,
    email: emailOf.get(j.id) ?? "",
    missing: j.missing.length,
    href: j.missing[0].href,
    closesAt: campaign.closesAt,
  }));

  await db.transaction(async (tx) => {
    await tx.insert(notifications).values(
      due.map((j) => {
        const n = j.missing.length;
        const cats = [...new Set(j.missing.map((m) => String(m.categoryNumber).padStart(2, "0")))];
        return {
          userId: j.id,
          type: "evaluation.reminder",
          title: `Il vous reste ${n} évaluation${n > 1 ? "s" : ""} à soumettre`,
          body: `Catégorie${cats.length > 1 ? "s" : ""} ${cats.join(", ")}. Merci de les compléter${until}.`,
          href: j.missing[0].href,
          createdAt: now,
        };
      }),
    );
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "jury.reminded",
      entityType: "campaign",
      entityId: campaign.id,
      metadata: { jurors: due.map((j) => ({ id: j.id, missing: j.missing.length })), recipients: due.length },
      ip: meta.ip,
    });
  });
  return { sent, skipped: wanted.length - due.length };
}

/* ───────────── Annuler le dépouillement et rouvrir la notation ───────────── */

/** Nombre d'évaluations en attente par juré (sans noms ni nominées) : visible de toute la direction. */
export async function lateJurorCounts(db: AnyDb, campaignId: string) {
  return (await missingByJuror(db, campaignId)).map((j) => ({ id: j.id, missing: j.missing.length }));
}


export const REOPEN_REASON_MIN = 10;

/**
 * Retour de « dépouillement autorisé » à « notation ouverte », pour laisser les retardataires voter.
 * Direction uniquement, motif obligatoire, journalisé. Impossible une fois les résultats validés
 * (il faut d'abord annuler la validation). Les évaluations déjà soumises ne changent pas.
 * La date de clôture est remplacée par celle choisie, ou retirée si elle était déjà passée.
 * Les jurés qui ont des évaluations en attente sont prévenus.
 */
export async function reopenVoting(
  db: AnyDb,
  actor: Actor,
  input: { reason: string; closesAt?: Date | null },
  meta: RequestMeta,
  now = new Date(),
) {
  if (!can(actor.role, "campaign.manage")) throw new QuorumError("Accès refusé.");
  const reason = input.reason.trim();
  if (reason.length < REOPEN_REASON_MIN) throw new QuorumError(`Indiquez le motif (${REOPEN_REASON_MIN} caractères minimum).`);
  if (input.closesAt && input.closesAt.getTime() <= now.getTime()) throw new QuorumError("La nouvelle date de clôture doit être dans le futur.");

  return db.transaction(async (tx) => {
    const [campaign] = await tx.select().from(campaigns).orderBy(desc(campaigns.year)).limit(1).for("update");
    if (!campaign) throw new QuorumError("Aucune campagne.");
    if (campaign.status === "results_validated" || campaign.status === "results_published") {
      throw new QuorumError("Les résultats sont validés : annulez d'abord la validation, puis rouvrez la notation.");
    }
    if (campaign.status !== "counting_authorized") throw new QuorumError("Le dépouillement n'est pas en cours.");

    const closesAt = input.closesAt ?? (campaign.closesAt && campaign.closesAt.getTime() <= now.getTime() ? null : campaign.closesAt);
    await tx.delete(campaignResults).where(eq(campaignResults.campaignId, campaign.id));
    await tx
      .update(campaigns)
      .set({ status: "open", closesAt, resultsFingerprint: null, resultsValidatedAt: null, resultsValidatedBy: null })
      .where(eq(campaigns.id, campaign.id));

    const late = await missingByJuror(tx, campaign.id);
    const until = closesAt
      ? ` jusqu'au ${new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Libreville" }).format(closesAt)}`
      : "";
    if (late.length > 0) {
      await tx.insert(notifications).values(
        late.map((j) => {
          const n = j.missing.length;
          return {
            userId: j.id,
            type: "voting.reopened",
            title: "La notation est rouverte",
            body: `Il vous reste ${n} évaluation${n > 1 ? "s" : ""} à soumettre${until}. Merci de les compléter.`,
            href: j.missing[0].href,
          };
        }),
      );
    }
    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "counting.cancelled",
      entityType: "campaign",
      entityId: campaign.id,
      metadata: { reason, closesAt: closesAt?.toISOString() ?? null, notified: late.length },
      ip: meta.ip,
    });
    return { notified: late.length, closesAt };
  });
}

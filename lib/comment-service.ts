/**
 * Discussion du jury sur une nomination.
 *
 * Règles (décision de l'organisation) :
 * - les jurés de la catégorie peuvent commenter et répondre ; un juré récusé n'y a pas accès ;
 * - un juré ne lit la discussion qu'après avoir soumis sa propre évaluation de la nominée :
 *   personne n'est influencé avant de noter ;
 * - la direction (Super Admins, présidentes) lit et écrit partout, sauf une présidente qui note cette catégorie :
 *   elle suit alors la règle des jurés ;
 * - chaque commentaire prévient les autres jurés de la catégorie (lien direct vers la nominée), sans en montrer le texte ;
 * - plus de nouveaux commentaires une fois les résultats validés.
 * Le commentaire privé joint à chaque évaluation reste privé. Sans dépendance à Next.js.
 */
import { and, asc, count, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { can, isVotingRole, VOTING_ROLES } from "./auth/permissions";
import {
  campaigns,
  categories,
  evaluations,
  juryAssignments,
  juryRecusals,
  nominationComments,
  nominations,
  nominees,
  notifications,
  users,
} from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor } from "./evaluation-service";
import { activeNomination, inCurrentCampaign } from "./nomination-filters";
import { FROZEN_STATUSES } from "./results-freeze";

export const COMMENT_BODY_MAX = 2000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 20;
const SUBMITTED = ["submitted", "resubmitted"] as const;

export class CommentError extends Error {}

export type DiscussionAccess = {
  canRead: boolean;
  canPost: boolean;
  /** Raison affichée quand la lecture n'est pas (encore) possible. */
  reason: string | null;
};

async function loadNomination(db: AnyDb, nominationId: string) {
  const [row] = await db
    .select({
      id: nominations.id,
      categoryId: categories.id,
      categoryNumber: categories.number,
      nomineeName: nominees.displayName,
      campaignStatus: campaigns.status,
    })
    .from(nominations)
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .innerJoin(campaigns, eq(campaigns.id, categories.campaignId))
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .where(and(eq(nominations.id, nominationId), activeNomination(), inCurrentCampaign()));
  return row ?? null;
}

/** Droits d'une personne sur la discussion d'une nomination ; null si elle n'a rien à y voir. */
export async function discussionAccess(db: AnyDb, actor: Actor, nominationId: string) {
  const nomination = await loadNomination(db, nominationId);
  if (!nomination) return null;
  const frozen = FROZEN_STATUSES.includes(nomination.campaignStatus);

  const [assigned] = isVotingRole(actor.role)
    ? await db
        .select({ u: juryAssignments.userId })
        .from(juryAssignments)
        .where(and(eq(juryAssignments.userId, actor.id), eq(juryAssignments.categoryId, nomination.categoryId)))
    : [];

  let access: DiscussionAccess;
  if (assigned) {
    const [[recusal], [ev]] = await Promise.all([
      db
        .select({ u: juryRecusals.userId })
        .from(juryRecusals)
        .where(and(eq(juryRecusals.userId, actor.id), eq(juryRecusals.nominationId, nominationId))),
      db
        .select({ status: evaluations.status })
        .from(evaluations)
        .where(and(eq(evaluations.jurorId, actor.id), eq(evaluations.nominationId, nominationId))),
    ]);
    if (recusal) {
      access = { canRead: false, canPost: false, reason: "Vous vous êtes récusé pour cette nomination : la discussion ne vous est pas ouverte." };
    } else {
      const voted = Boolean(ev && (SUBMITTED as readonly string[]).includes(ev.status));
      access = {
        canRead: voted,
        canPost: !frozen,
        reason: voted ? null : "La discussion s'ouvre quand vous avez soumis votre évaluation de cette nominée.",
      };
    }
  } else if (can(actor.role, "trends.viewAll")) {
    // Direction qui ne note pas cette catégorie.
    access = { canRead: true, canPost: !frozen, reason: null };
  } else {
    return null;
  }
  return { nomination, access };
}

export type DiscussionComment = {
  id: string;
  parentId: string | null;
  author: string;
  authorId: string;
  /** null : commentaire retiré. */
  body: string | null;
  createdAt: Date;
  mine: boolean;
  canDelete: boolean;
};

export type Discussion = {
  access: DiscussionAccess;
  /** Nombre de commentaires visibles (même quand la lecture n'est pas encore ouverte). */
  total: number;
  /** Commentaires de premier niveau, chacun avec ses réponses (ordre chronologique). */
  threads: (DiscussionComment & { replies: DiscussionComment[] })[];
};

export async function getDiscussion(db: AnyDb, actor: Actor, nominationId: string): Promise<Discussion | null> {
  const ctx = await discussionAccess(db, actor, nominationId);
  if (!ctx) return null;
  const { access } = ctx;
  if (!access.canRead) {
    const [{ n }] = await db
      .select({ n: count() })
      .from(nominationComments)
      .where(and(eq(nominationComments.nominationId, nominationId), isNull(nominationComments.deletedAt)));
    return { access, total: n, threads: [] };
  }

  const moderator = can(actor.role, "nominations.manage");
  const rows = await db
    .select({
      id: nominationComments.id,
      parentId: nominationComments.parentId,
      author: users.name,
      authorId: nominationComments.authorId,
      body: nominationComments.body,
      deletedAt: nominationComments.deletedAt,
      createdAt: nominationComments.createdAt,
    })
    .from(nominationComments)
    .innerJoin(users, eq(users.id, nominationComments.authorId))
    .where(eq(nominationComments.nominationId, nominationId))
    .orderBy(asc(nominationComments.createdAt), asc(nominationComments.id));

  const toView = (r: (typeof rows)[number]): DiscussionComment => ({
    id: r.id,
    parentId: r.parentId,
    author: r.author,
    authorId: r.authorId,
    body: r.deletedAt ? null : r.body,
    createdAt: r.createdAt,
    mine: r.authorId === actor.id,
    canDelete: !r.deletedAt && (r.authorId === actor.id || moderator),
  });
  const threads = rows
    .filter((r) => r.parentId === null)
    .map((r) => ({ ...toView(r), replies: rows.filter((x) => x.parentId === r.id).map(toView) }))
    // Un commentaire retiré sans réponse disparaît complètement.
    .filter((t) => t.body !== null || t.replies.length > 0);
  return { access, total: rows.filter((r) => !r.deletedAt).length, threads };
}

export async function postComment(
  db: AnyDb,
  actor: Actor,
  input: { nominationId: string; body: string; parentId?: string | null },
  now = new Date(),
) {
  const body = input.body.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (body.length === 0) throw new CommentError("Le commentaire est vide.");
  if (body.length > COMMENT_BODY_MAX) throw new CommentError(`Le commentaire dépasse ${COMMENT_BODY_MAX} caractères.`);

  const ctx = await discussionAccess(db, actor, input.nominationId);
  if (!ctx) throw new CommentError("Nomination introuvable.");
  if (!ctx.access.canPost) {
    throw new CommentError(
      FROZEN_STATUSES.includes(ctx.nomination.campaignStatus) ? "Les résultats sont validés : la discussion est close." : (ctx.access.reason ?? "Accès refusé."),
    );
  }
  const { nomination } = ctx;

  return db.transaction(async (tx) => {
    // Comptage et envoi sous verrou par auteur : des envois simultanés ne dépassent pas la limite.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"comment:" + actor.id}))`);
    const [recent] = await tx
      .select({ n: count() })
      .from(nominationComments)
      .where(and(eq(nominationComments.authorId, actor.id), gt(nominationComments.createdAt, new Date(now.getTime() - RATE_WINDOW_MS))));
    if (recent.n >= RATE_MAX) throw new CommentError("Trop de commentaires en peu de temps. Patientez quelques minutes.");

    // Une réponse se rattache toujours au commentaire de premier niveau de la même nomination.
    let parentId: string | null = null;
    let parentAuthor: string | null = null;
    if (input.parentId) {
      const [parent] = await tx
        .select({ id: nominationComments.id, parentId: nominationComments.parentId, authorId: nominationComments.authorId, deletedAt: nominationComments.deletedAt })
        .from(nominationComments)
        .where(and(eq(nominationComments.id, input.parentId), eq(nominationComments.nominationId, input.nominationId)));
      if (!parent) throw new CommentError("Le commentaire auquel vous répondez n'existe plus.");
      parentId = parent.parentId ?? parent.id;
      parentAuthor = parent.authorId;
    }

    const [comment] = await tx
      .insert(nominationComments)
      .values({ nominationId: input.nominationId, authorId: actor.id, parentId, body })
      .returning({ id: nominationComments.id });

    // Destinataires : les autres jurés actifs de la catégorie (hors récusés), et l'auteur du commentaire visé.
    const jurors = await tx
      .select({
        id: users.id,
        voted: sql<boolean>`exists (select 1 from evaluations e where e.juror_id = ${users.id} and e.nomination_id = ${input.nominationId} and e.status in ('submitted','resubmitted'))`,
      })
      .from(juryAssignments)
      .innerJoin(users, eq(users.id, juryAssignments.userId))
      .where(
        and(
          eq(juryAssignments.categoryId, nomination.categoryId),
          eq(users.status, "active"),
          inArray(users.role, [...VOTING_ROLES]),
          sql`${users.id} <> ${actor.id}`,
          sql`not exists (select 1 from jury_recusals r where r.user_id = ${users.id} and r.nomination_id = ${input.nominationId})`,
        ),
      );
    const recipients = new Map(jurors.map((j) => [j.id, j.voted]));
    if (parentAuthor && parentAuthor !== actor.id && !recipients.has(parentAuthor)) {
      const [p] = await tx.select({ id: users.id, status: users.status }).from(users).where(eq(users.id, parentAuthor));
      if (p?.status === "active") recipients.set(p.id, true);
    }

    const [author] = await tx.select({ name: users.name }).from(users).where(eq(users.id, actor.id));
    const label = `Catégorie ${String(nomination.categoryNumber).padStart(2, "0")} · ${nomination.nomineeName}`;
    const href = `/categories/${nomination.categoryNumber}/${input.nominationId}#discussion`;
    if (recipients.size > 0) {
      await tx.insert(notifications).values(
        [...recipients].map(([userId, voted]) => {
          const reply = userId === parentAuthor;
          return {
            userId,
            type: reply ? "comment.reply" : "comment.posted",
            title: reply ? `${author.name} a répondu à votre commentaire` : `${author.name} a commenté ${nomination.nomineeName}`,
            // Jamais le texte du commentaire : un juré qui n'a pas encore noté ne doit pas être influencé.
            body: voted ? `${label}. Ouvrez la discussion pour lire et répondre.` : `${label}. La discussion s'ouvrira après votre vote.`,
            href,
          };
        }),
      );
    }
    return { id: comment.id, notified: recipients.size };
  });
}

/** Retire un commentaire (son auteur, ou la direction) ; les réponses restent visibles. */
export async function deleteComment(db: AnyDb, actor: Actor, commentId: string) {
  const [c] = await db.select().from(nominationComments).where(eq(nominationComments.id, commentId));
  if (!c || c.deletedAt) throw new CommentError("Commentaire introuvable.");
  if (c.authorId !== actor.id && !can(actor.role, "nominations.manage")) throw new CommentError("Vous ne pouvez retirer que vos propres commentaires.");
  await db.update(nominationComments).set({ deletedAt: new Date() }).where(eq(nominationComments.id, commentId));
  return { nominationId: c.nominationId };
}

/**
 * Récusations (conflits d'intérêts) — sans dépendance à Next.js (testé sur PGlite).
 * Un juré déclare lui-même un conflit ; seul un Super Admin peut en déclarer un pour un juré ou le lever.
 */
import { and, eq, inArray } from "drizzle-orm";
import { can, isVotingRole, PRESIDENT_ROLES } from "./auth/permissions";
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
import type { AnyDb, AnyTx } from "./db/types";
import { activeNomination } from "./nomination-filters";
import type { Actor, RequestMeta } from "./evaluation-service";

export class RecusalError extends Error {}

export const RECUSAL_REASON_MIN = 5;
export const RECUSAL_REASON_MAX = 500;

async function loadPair(tx: AnyTx, nominationId: string, jurorId: string) {
  const [row] = await tx
    .select({
      categoryId: categories.id,
      categoryNumber: categories.number,
      campaignId: campaigns.id,
      campaignStatus: campaigns.status,
      nomineeName: nominees.displayName,
      jurorName: users.name,
      jurorRole: users.role,
      assigned: juryAssignments.userId,
    })
    .from(nominations)
    .innerJoin(categories, eq(categories.id, nominations.categoryId))
    .innerJoin(campaigns, eq(campaigns.id, categories.campaignId))
    .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
    .innerJoin(users, eq(users.id, jurorId))
    .leftJoin(juryAssignments, and(eq(juryAssignments.categoryId, categories.id), eq(juryAssignments.userId, jurorId)))
    .where(and(eq(nominations.id, nominationId), activeNomination()));
  return row ?? null;
}

export async function declareRecusal(
  db: AnyDb,
  actor: Actor,
  input: { nominationId: string; jurorId?: string; reason: string },
  meta: RequestMeta,
) {
  // Pour un autre membre : direction du jury uniquement. Pour soi-même : tout membre qui vote.
  const forSomeoneElse = Boolean(input.jurorId) && input.jurorId !== actor.id;
  if (forSomeoneElse && !can(actor.role, "recusals.manage")) throw new RecusalError("Accès refusé.");
  if (!forSomeoneElse && !isVotingRole(actor.role)) throw new RecusalError("Accès refusé.");
  const selfDeclared = !forSomeoneElse;
  const jurorId = selfDeclared ? actor.id : input.jurorId;
  if (!jurorId) throw new RecusalError("Juré non précisé.");
  const reason = input.reason.trim();
  if (reason.length < RECUSAL_REASON_MIN || reason.length > RECUSAL_REASON_MAX) {
    throw new RecusalError(`Le motif doit comporter entre ${RECUSAL_REASON_MIN} et ${RECUSAL_REASON_MAX} caractères.`);
  }

  return db.transaction(async (tx) => {
    const pair = await loadPair(tx, input.nominationId, jurorId);
    // Même réponse qu'une nomination inexistante si le juré n'est pas affecté à la catégorie.
    if (!pair || !pair.assigned || !isVotingRole(pair.jurorRole)) throw new RecusalError("Nomination introuvable.");
    if (pair.campaignStatus !== "preparation" && pair.campaignStatus !== "open") {
      throw new RecusalError("La notation est clôturée : les récusations ne peuvent plus être modifiées.");
    }
    // Même verrou que l'enregistrement d'un vote : récusation et première soumission ne peuvent pas se croiser.
    await tx
      .select({ u: juryAssignments.userId })
      .from(juryAssignments)
      .where(and(eq(juryAssignments.userId, jurorId), eq(juryAssignments.categoryId, pair.categoryId)))
      .for("update");

    const [ev] = await tx
      .select({ id: evaluations.id, status: evaluations.status })
      .from(evaluations)
      .where(
        and(
          eq(evaluations.campaignId, pair.campaignId),
          eq(evaluations.jurorId, jurorId),
          eq(evaluations.nominationId, input.nominationId),
        ),
      )
      .for("update");
    if (ev && ev.status !== "draft") {
      throw new RecusalError(
        "Une évaluation a déjà été soumise pour cette nomination : la récusation doit passer par une réouverture préalable.",
      );
    }

    const inserted = await tx
      .insert(juryRecusals)
      .values({ userId: jurorId, nominationId: input.nominationId, reason })
      .onConflictDoNothing()
      .returning({ u: juryRecusals.userId });
    if (inserted.length === 0) throw new RecusalError("Une récusation est déjà enregistrée pour cette nomination.");

    // Un brouillon devient sans objet : il est supprimé (ses notes partent avec lui).
    const draftDiscarded = Boolean(ev);
    if (ev) await tx.delete(evaluations).where(eq(evaluations.id, ev.id));

    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "jury.recusal_declared",
      entityType: "nomination",
      entityId: input.nominationId,
      metadata: { jurorId, selfDeclared, reason, draftDiscarded },
      ip: meta.ip,
    });

    const num = String(pair.categoryNumber).padStart(2, "0");
    if (selfDeclared) {
      const admins = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(inArray(users.role, ["super_admin", ...PRESIDENT_ROLES]), eq(users.status, "active")));
      if (admins.length > 0) {
        await tx.insert(notifications).values(
          admins.map((a) => ({
            userId: a.id,
            type: "jury.recusal_declared",
            title: "Conflit d'intérêts déclaré",
            body: `${pair.jurorName} — ${pair.nomineeName} (catégorie ${num}) : ${reason}`,
            href: `/admin/suivi/${pair.categoryNumber}`,
          })),
        );
      }
    } else {
      await tx.insert(notifications).values({
        userId: jurorId,
        type: "jury.recusal_declared",
        title: "Une récusation a été enregistrée pour vous.",
        body: `${pair.nomineeName} (catégorie ${num}) : ${reason}`,
        href: `/categories/${pair.categoryNumber}/${input.nominationId}`,
      });
    }
    return { draftDiscarded };
  });
}

export async function liftRecusal(db: AnyDb, actor: Actor, input: { nominationId: string; jurorId: string }, meta: RequestMeta) {
  if (!can(actor.role, "recusals.manage")) {
    throw new RecusalError("Seuls le Super Admin et les présidentes du jury peuvent lever une récusation.");
  }
  await db.transaction(async (tx) => {
    const pair = await loadPair(tx, input.nominationId, input.jurorId);
    if (!pair) throw new RecusalError("Nomination introuvable.");
    if (pair.campaignStatus !== "preparation" && pair.campaignStatus !== "open") {
      throw new RecusalError("La notation est clôturée : les récusations ne peuvent plus être modifiées.");
    }
    const deleted = await tx
      .delete(juryRecusals)
      .where(and(eq(juryRecusals.userId, input.jurorId), eq(juryRecusals.nominationId, input.nominationId)))
      .returning({ reason: juryRecusals.reason });
    if (deleted.length === 0) throw new RecusalError("Aucune récusation à lever.");

    await tx.insert(auditLogs).values({
      actorId: actor.id,
      action: "jury.recusal_lifted",
      entityType: "nomination",
      entityId: input.nominationId,
      metadata: { jurorId: input.jurorId, previousReason: deleted[0].reason },
      ip: meta.ip,
    });
    await tx.insert(notifications).values({
      userId: input.jurorId,
      type: "jury.recusal_lifted",
      title: "Vous pouvez de nouveau noter cette nomination.",
      body: `${pair.nomineeName} (catégorie ${String(pair.categoryNumber).padStart(2, "0")})`,
      href: `/categories/${pair.categoryNumber}/${input.nominationId}`,
    });
  });
}

/** Motif de la récusation du juré courant, pour l'écran de notation. */
export async function ownRecusal(db: AnyDb, actor: Actor, nominationId: string) {
  const [row] = await db
    .select({ reason: juryRecusals.reason, createdAt: juryRecusals.createdAt })
    .from(juryRecusals)
    .where(and(eq(juryRecusals.userId, actor.id), eq(juryRecusals.nominationId, nominationId)));
  return row ?? null;
}

/**
 * Consultation du journal d'activité — Super Admin uniquement — sans dépendance à Next.js (testé sur PGlite).
 * Le journal est en ajout seul (déclencheur SQL) ; ce module ne fait que le lire, sauf pour tracer ses exports.
 */
import { aliasedTable, and, asc, count, desc, eq, gte, inArray, lt, max } from "drizzle-orm";
import { actionLabel, actionsOfGroup, csvCell, describeDetails, type AuditGroup, AUDIT_GROUPS, AUDIT_ACTIONS } from "./audit-labels";
import { can } from "./auth/permissions";
import { auditLogs, campaigns, categories, evaluations, loginAttempts, nominations, nominees, users } from "./db/schema";
import type { AnyDb } from "./db/types";
import type { Actor, RequestMeta } from "./evaluation-service";

export class AuditAccessError extends Error {}

export type AuditFilters = {
  group?: AuditGroup;
  actorId?: string;
  /** Inclus. */
  from?: Date;
  /** Exclu. */
  to?: Date;
  /** Curseur : identifiants strictement inférieurs. */
  before?: number;
};

export type AuditEntry = {
  id: number;
  createdAt: Date;
  action: string;
  actionLabel: string;
  sensitive: boolean;
  actor: { id: string; name: string } | null;
  entityType: string;
  entityLabel: string | null;
  details: string | null;
  ip: string | null;
};

function assertCanView(actor: Actor) {
  if (!can(actor.role, "audit.view")) throw new AuditAccessError("Accès refusé.");
}

function whereFor(filters: AuditFilters) {
  return and(
    filters.group ? inArray(auditLogs.action, actionsOfGroup(filters.group)) : undefined,
    filters.actorId ? eq(auditLogs.actorId, filters.actorId) : undefined,
    filters.from ? gte(auditLogs.createdAt, filters.from) : undefined,
    filters.to ? lt(auditLogs.createdAt, filters.to) : undefined,
    filters.before ? lt(auditLogs.id, filters.before) : undefined,
  );
}

const actorUser = aliasedTable(users, "actor_user");

async function queryEntries(db: AnyDb, filters: AuditFilters, limit: number) {
  return db
    .select({
      id: auditLogs.id,
      createdAt: auditLogs.createdAt,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      metadata: auditLogs.metadata,
      ip: auditLogs.ip,
      actorId: actorUser.id,
      actorName: actorUser.name,
    })
    .from(auditLogs)
    .leftJoin(actorUser, eq(actorUser.id, auditLogs.actorId))
    .where(whereFor(filters))
    .orderBy(desc(auditLogs.id))
    .limit(limit);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Libellés lisibles des entités concernées, résolus par lots (une requête par type). */
async function resolveLabels(db: AnyDb, rows: Awaited<ReturnType<typeof queryEntries>>) {
  const ids = (type: string) => [...new Set(rows.filter((r) => r.entityType === type && r.entityId && UUID.test(r.entityId)).map((r) => r.entityId!))];
  const jurorIds = [
    ...new Set(
      rows
        .map((r) => (r.metadata as { jurorId?: unknown } | null)?.jurorId)
        .filter((v): v is string => typeof v === "string" && UUID.test(v)),
    ),
  ];
  const userIds = [...new Set([...ids("user"), ...jurorIds])];
  const pad = (n: number) => String(n).padStart(2, "0");

  const [userRows, categoryRows, nominationRows, evaluationRows, campaignRows] = await Promise.all([
    userIds.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, userIds)) : [],
    ids("category").length
      ? db.select({ id: categories.id, number: categories.number, name: categories.name }).from(categories).where(inArray(categories.id, ids("category")))
      : [],
    ids("nomination").length
      ? db
          .select({ id: nominations.id, nominee: nominees.displayName, number: categories.number })
          .from(nominations)
          .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
          .innerJoin(categories, eq(categories.id, nominations.categoryId))
          .where(inArray(nominations.id, ids("nomination")))
      : [],
    ids("evaluation").length
      ? db
          .select({ id: evaluations.id, nominee: nominees.displayName, number: categories.number, juror: users.name })
          .from(evaluations)
          .innerJoin(nominations, eq(nominations.id, evaluations.nominationId))
          .innerJoin(nominees, eq(nominees.id, nominations.nomineeId))
          .innerJoin(categories, eq(categories.id, nominations.categoryId))
          .innerJoin(users, eq(users.id, evaluations.jurorId))
          .where(inArray(evaluations.id, ids("evaluation")))
      : [],
    ids("campaign").length ? db.select({ id: campaigns.id, name: campaigns.name }).from(campaigns).where(inArray(campaigns.id, ids("campaign"))) : [],
  ]);

  const labels = new Map<string, string>();
  for (const u of userRows) labels.set(`user:${u.id}`, u.name);
  for (const c of categoryRows) labels.set(`category:${c.id}`, `Catégorie ${pad(c.number)} · ${c.name}`);
  for (const n of nominationRows) labels.set(`nomination:${n.id}`, `${n.nominee} (catégorie ${pad(n.number)})`);
  for (const e of evaluationRows) labels.set(`evaluation:${e.id}`, `${e.nominee} (catégorie ${pad(e.number)}) — juré : ${e.juror}`);
  for (const c of campaignRows) labels.set(`campaign:${c.id}`, c.name);
  const userName = new Map(userRows.map((u) => [u.id, u.name]));
  return { labels, userName };
}

function toEntries(rows: Awaited<ReturnType<typeof queryEntries>>, resolved: Awaited<ReturnType<typeof resolveLabels>>): AuditEntry[] {
  return rows.map((r) => {
    const jurorId = (r.metadata as { jurorId?: unknown } | null)?.jurorId;
    const jurorName = typeof jurorId === "string" ? resolved.userName.get(jurorId) : undefined;
    const details = [jurorName && r.entityType !== "user" ? `Juré : ${jurorName}` : null, describeDetails(r.action, r.metadata)]
      .filter(Boolean)
      .join(" · ");
    return {
      id: r.id,
      createdAt: r.createdAt,
      action: r.action,
      actionLabel: actionLabel(r.action),
      sensitive: Boolean(AUDIT_ACTIONS[r.action]?.sensitive),
      actor: r.actorId ? { id: r.actorId, name: r.actorName ?? "—" } : null,
      entityType: r.entityType,
      entityLabel: r.entityId ? (resolved.labels.get(`${r.entityType}:${r.entityId}`) ?? null) : null,
      details: details || null,
      ip: r.ip,
    };
  });
}

export async function listAuditLogs(db: AnyDb, actor: Actor, filters: AuditFilters = {}, limit = 50) {
  assertCanView(actor);
  const size = Math.min(Math.max(limit, 1), 200);
  const rows = await queryEntries(db, filters, size + 1);
  const page = rows.slice(0, size);
  const entries = toEntries(page, await resolveLabels(db, page));
  return { entries, nextCursor: rows.length > size ? page[page.length - 1].id : null };
}

export async function countAuditLogs(db: AnyDb, actor: Actor, filters: AuditFilters = {}) {
  assertCanView(actor);
  const [row] = await db.select({ n: count() }).from(auditLogs).where(whereFor({ ...filters, before: undefined }));
  return row.n;
}

/** Personnes pouvant être choisies comme filtre « par auteur ». */
export async function listAuditActors(db: AnyDb, actor: Actor) {
  assertCanView(actor);
  return db.select({ id: users.id, name: users.name }).from(users).orderBy(asc(users.name));
}

/** Tentatives de connexion échouées récentes (table distincte du journal), par adresse saisie. */
export async function failedLoginSummary(db: AnyDb, actor: Actor, hours = 24, now = new Date()) {
  assertCanView(actor);
  const since = new Date(now.getTime() - hours * 3_600_000);
  const where = and(eq(loginAttempts.success, false), gte(loginAttempts.createdAt, since));
  const [[total], byEmail] = await Promise.all([
    db.select({ n: count() }).from(loginAttempts).where(where),
    db
      .select({ email: loginAttempts.email, attempts: count(), last: max(loginAttempts.createdAt) })
      .from(loginAttempts)
      .where(where)
      .groupBy(loginAttempts.email)
      .orderBy(desc(count()), desc(max(loginAttempts.createdAt)))
      .limit(5),
  ]);
  return { hours, total: total.n, byEmail };
}

export const EXPORT_MAX_ROWS = 10_000;

/** Export CSV (séparateur « ; », BOM UTF-8 pour Excel). L'export lui-même est journalisé. */
export async function exportAuditCsv(db: AnyDb, actor: Actor, filters: AuditFilters, meta: RequestMeta) {
  assertCanView(actor);
  const rows = await queryEntries(db, { ...filters, before: undefined }, EXPORT_MAX_ROWS);
  const entries = toEntries(rows, await resolveLabels(db, rows));
  const header = ["Identifiant", "Date (UTC)", "Action", "Code", "Auteur", "Concerne", "Détails", "Adresse IP"];
  const lines = entries.map((e) =>
    [e.id, e.createdAt.toISOString(), e.actionLabel, e.action, e.actor?.name ?? "Système", e.entityLabel ?? e.entityType, e.details, e.ip]
      .map(csvCell)
      .join(";"),
  );

  const filterText = [
    filters.group && `groupe=${AUDIT_GROUPS[filters.group]}`,
    filters.actorId && `auteur=${filters.actorId}`,
    filters.from && `du=${filters.from.toISOString().slice(0, 10)}`,
    filters.to && `au=${filters.to.toISOString().slice(0, 10)}`,
  ]
    .filter(Boolean)
    .join(", ");
  await db.insert(auditLogs).values({
    actorId: actor.id,
    action: "audit.exported",
    entityType: "audit",
    metadata: { rows: entries.length, filters: filterText || null, truncated: rows.length >= EXPORT_MAX_ROWS },
    ip: meta.ip,
  });

  return { csv: "﻿" + [header.map(csvCell).join(";"), ...lines].join("\r\n"), rows: entries.length };
}


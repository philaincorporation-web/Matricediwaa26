import "server-only";
import { db, type Tx } from "@/lib/db";
import { auditLogs } from "@/lib/db/schema";
import { getRequestMeta } from "@/lib/request-meta";

export type AuditEntry = {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
};

/** À appeler dans la même transaction que l'action journalisée quand c'est possible. */
export async function audit(entry: AuditEntry, tx?: Tx) {
  const { ip } = await getRequestMeta();
  await (tx ?? db).insert(auditLogs).values({
    actorId: entry.actorId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    metadata: entry.metadata ?? null,
    ip,
  });
}

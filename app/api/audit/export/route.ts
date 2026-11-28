import { apiError, apiUser } from "@/lib/api";
import { parseAuditFilters } from "@/lib/audit-filters";
import { AuditAccessError, exportAuditCsv } from "@/lib/audit-service";
import { db } from "@/lib/db";
import { getRequestMeta } from "@/lib/request-meta";

/** Téléchargement CSV du journal (Super Admin). L'export est lui-même journalisé. */
export async function GET(request: Request) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const p = new URL(request.url).searchParams;
  const { filters } = parseAuditFilters({
    groupe: p.get("groupe") ?? undefined,
    auteur: p.get("auteur") ?? undefined,
    du: p.get("du") ?? undefined,
    au: p.get("au") ?? undefined,
  });
  try {
    const { csv } = await exportAuditCsv(db, user, filters, await getRequestMeta());
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="journal-diwaa-${stamp}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof AuditAccessError) return apiError(403, e.message);
    throw e;
  }
}

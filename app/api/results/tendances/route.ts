import { apiError, apiUser } from "@/lib/api";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { trendsWorkbook } from "@/lib/trends-excel";
import { getTrends, TrendsError } from "@/lib/trends-service";

/** Classeur Excel des tendances, limité à ce que la personne connectée peut voir. */
export async function GET() {
  const user = await apiUser();
  if (user instanceof Response) return user;
  try {
    const trends = await getTrends(db, user);
    if (!trends.canExport) return apiError(403, "Le téléchargement Excel n'est pas ouvert pour votre compte.");
    const file = await trendsWorkbook(trends, user.name);
    await audit({
      actorId: user.id,
      action: "trends.exported",
      entityType: "campaign",
      metadata: { categories: trends.categories.length, full: trends.full },
    });
    const stamp = new Intl.DateTimeFormat("fr-CA", { timeZone: "Africa/Libreville" }).format(trends.generatedAt);
    return new Response(new Uint8Array(file), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="tendances-jury-diwaa-${stamp}.xlsx"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof TrendsError) return apiError(403, e.message);
    throw e;
  }
}

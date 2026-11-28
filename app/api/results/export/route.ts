import { apiError, apiUser } from "@/lib/api";
import { db } from "@/lib/db";
import { getRequestMeta } from "@/lib/request-meta";
import { exportResultsCsv, ResultsError } from "@/lib/results-service";

/** Procès-verbal du dépouillement (Super Admin). L'export est journalisé. */
export async function GET() {
  const user = await apiUser();
  if (user instanceof Response) return user;
  try {
    const csv = await exportResultsCsv(db, user, await getRequestMeta());
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="pv-depouillement-diwaa-${stamp}.csv"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof ResultsError) return apiError(403, e.message);
    throw e;
  }
}

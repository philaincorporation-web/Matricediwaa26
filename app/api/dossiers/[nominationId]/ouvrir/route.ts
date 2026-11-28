import { NextResponse } from "next/server";
import { apiError, apiUser } from "@/lib/api";
import { db } from "@/lib/db";
import { DossierError, FICHE_TARGET, openDossierTarget } from "@/lib/dossier-service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Trace l'ouverture de la fiche ou d'une pièce, puis redirige vers le Drive. */
export async function GET(request: Request, { params }: RouteContext<"/api/dossiers/[nominationId]/ouvrir">) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const { nominationId } = await params;
  const target = new URL(request.url).searchParams.get("cible") ?? "";
  if (!UUID.test(nominationId) || (target !== FICHE_TARGET && !UUID.test(target))) return apiError(404, "Introuvable.");
  try {
    const url = await openDossierTarget(db, user, nominationId, target);
    return NextResponse.redirect(url, { status: 303, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (e) {
    if (e instanceof DossierError) return apiError(404, e.message);
    throw e;
  }
}

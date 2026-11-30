import { apiError, apiUser } from "@/lib/api";
import { db } from "@/lib/db";
import { DocumentError, getDocumentFile } from "@/lib/document-admin-service";
import { DossierError } from "@/lib/dossier-service";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pièce envoyée à la main, servie aux seules personnes qui peuvent voir la nomination. */
export async function GET(_request: Request, { params }: RouteContext<"/api/dossiers/[nominationId]/pieces/[documentId]">) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const { nominationId, documentId } = await params;
  if (!UUID.test(nominationId) || !UUID.test(documentId)) return apiError(404, "Introuvable.");
  try {
    const file = await getDocumentFile(db, user, nominationId, documentId);
    const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.mime] ?? "bin";
    const filename = `${file.name.replace(/[^\p{L}\p{N} ._-]/gu, "").trim() || "piece"}.${ext}`;
    return new Response(Buffer.from(file.data), {
      headers: {
        "Content-Type": file.mime,
        "Content-Length": String(file.data.length),
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        // Image : aucun script possible. Un PDF garde la visionneuse du navigateur (qu'une politique stricte bloque).
        ...(file.mime === "application/pdf" ? {} : { "Content-Security-Policy": "default-src 'none'; sandbox" }),
      },
    });
  } catch (e) {
    if (e instanceof DocumentError || e instanceof DossierError) return apiError(404, "Introuvable.");
    throw e;
  }
}

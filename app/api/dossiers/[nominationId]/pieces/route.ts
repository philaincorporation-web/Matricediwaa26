import { apiError, apiUser, isSameOrigin, json } from "@/lib/api";
import { can } from "@/lib/auth/permissions";
import { db } from "@/lib/db";
import { addDocumentFile, DOCUMENT_MAX_BYTES, DocumentError } from "@/lib/document-admin-service";
import { getRequestMeta } from "@/lib/request-meta";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Envoi d'une pièce justificative (direction du jury). Route dédiée plutôt qu'une Server Action :
 * la limite d'envoi des actions (1 Mo) reste basse pour tout le reste de l'application.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/dossiers/[nominationId]/pieces">) {
  if (!isSameOrigin(request)) return apiError(403, "Origine refusée.");
  const user = await apiUser();
  if (user instanceof Response) return user;
  const { nominationId } = await params;
  if (!UUID.test(nominationId)) return apiError(404, "Introuvable.");
  // Refus avant toute lecture du fichier pour qui ne gère pas les nominations.
  if (!can(user.role, "nominations.manage")) return apiError(403, "Seule la direction du jury peut ajouter une pièce.");
  // Taille annoncée obligatoire, refus avant lecture si l'envoi est trop lourd.
  const declared = request.headers.get("content-length");
  if (declared === null || !/^\d+$/.test(declared)) return apiError(411, "Taille de l'envoi manquante.");
  if (Number(declared) > DOCUMENT_MAX_BYTES + 64_000) {
    return apiError(413, "Fichier trop lourd (4 Mo au maximum). Pour un fichier plus lourd, ajoutez plutôt un lien.");
  }
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof Blob)) return apiError(400, "Aucun fichier reçu.");
  try {
    const doc = await addDocumentFile(
      db,
      user,
      nominationId,
      { name: form.get("name"), kind: form.get("kind"), bytes: new Uint8Array(await file.arrayBuffer()) },
      await getRequestMeta(),
    );
    return json({ id: doc.id }, { status: 201 });
  } catch (e) {
    if (e instanceof DocumentError) return apiError(e.message.startsWith("Seule") ? 403 : 422, e.message);
    throw e;
  }
}

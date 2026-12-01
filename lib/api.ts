import "server-only";
import { NextResponse } from "next/server";
import { getCurrentUser, type SessionUser } from "@/lib/auth/session";

const NO_STORE = { "Cache-Control": "no-store" };

export function json(data: unknown, init: ResponseInit = {}) {
  return NextResponse.json(data, { ...init, headers: { ...NO_STORE, ...init.headers } });
}

export function apiError(status: number, message: string) {
  return json({ error: message }, { status });
}

/** Utilisateur de la session, ou réponse 401 : les routes d'API n'ont pas de redirection. */
export async function apiUser(): Promise<SessionUser | Response> {
  const user = await getCurrentUser();
  return user ?? apiError(401, "Session expirée. Reconnectez-vous.");
}

/**
 * Protection CSRF des requêtes qui modifient des données : l'origine doit être celle de l'application.
 * (Le cookie de session est déjà SameSite=Lax ; ceci ajoute une seconde barrière.)
 */
/**
 * Requête lancée depuis l'application elle-même (ou saisie directement) : un lien posé sur un autre site
 * peut ouvrir une adresse, mais ne doit rien enregistrer au nom de la personne connectée.
 * Sans l'en-tête Sec-Fetch-Site (navigateur ancien), la requête est acceptée.
 */
export function isFromOwnSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none";
}

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

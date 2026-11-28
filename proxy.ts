import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, SESSION_COOKIE } from "@/lib/auth/constants";

/**
 * Vérification optimiste : redirige vers la connexion si aucun cookie de session n'est présent.
 * Ce n'est PAS le contrôle d'accès : chaque page, Server Action et Route Handler
 * revalide la session et les droits en base (lib/auth/session.ts).
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    const url = new URL(LOGIN_PATH, request.url);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/tableau-de-bord/:path*",
    "/categories/:path*",
    "/criteres/:path*",
    "/profil/:path*",
    "/notifications/:path*",
    "/chat/:path*",
    "/admin/:path*",
    "/resultats/:path*",
  ],
};

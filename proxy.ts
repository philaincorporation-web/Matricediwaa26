import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, SECURE_COOKIES, SESSION_COOKIE, SESSION_TTL_MS } from "@/lib/auth/constants";

/**
 * Vérification optimiste : redirige vers la connexion si aucun cookie de session n'est présent.
 * Ce n'est PAS le contrôle d'accès : chaque page, Server Action et Route Handler
 * revalide la session et les droits en base (lib/auth/session.ts).
 */
export function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) {
    const url = new URL(LOGIN_PATH, request.url);
    return NextResponse.redirect(url);
  }
  // Session glissante : le cookie est prolongé à chaque visite (la validité réelle reste contrôlée en base).
  const response = NextResponse.next();
  response.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: SECURE_COOKIES,
    sameSite: "lax",
    path: "/",
    expires: new Date(Date.now() + SESSION_TTL_MS),
  });
  return response;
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

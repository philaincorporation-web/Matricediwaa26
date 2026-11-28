/** Préfixe __Host- en production : cookie lié au domaine exact, HTTPS uniquement. */
export const SESSION_COOKIE =
  process.env.NODE_ENV === "production" ? "__Host-diwa_session" : "diwa_session";

export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 h
export const ACTIVATION_TTL_MS = 72 * 60 * 60 * 1000; // 72 h

export const LOGIN_PATH = "/connexion";
export const HOME_PATH = "/tableau-de-bord";

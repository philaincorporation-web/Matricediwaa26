/** Cookie réservé au HTTPS partout, sauf en développement local et dans les tests. */
export const SECURE_COOKIES = process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test";

/** Préfixe __Host- : cookie lié au domaine exact, HTTPS uniquement. */
export const SESSION_COOKIE = SECURE_COOKIES ? "__Host-diwa_session" : "diwa_session";

export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 h
export const ACTIVATION_TTL_MS = 72 * 60 * 60 * 1000; // 72 h

export const LOGIN_PATH = "/connexion";
export const HOME_PATH = "/tableau-de-bord";

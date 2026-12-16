/** Cookie réservé au HTTPS partout, sauf en développement local et dans les tests. */
export const SECURE_COOKIES = process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test";

/** Préfixe __Host- : cookie lié au domaine exact, HTTPS uniquement. */
export const SESSION_COOKIE = SECURE_COOKIES ? "__Host-diwa_session" : "diwa_session";

/** Session glissante : elle expire après 3 jours SANS activité ; chaque visite la prolonge. */
export const SESSION_TTL_MS = 3 * 24 * 60 * 60 * 1000; // 3 jours
/** La date d'expiration en base n'est réécrite qu'au plus une fois par heure. */
export const SESSION_REFRESH_MS = 60 * 60 * 1000;
export const ACTIVATION_TTL_MS = 72 * 60 * 60 * 1000; // 72 h

export const LOGIN_PATH = "/connexion";
export const HOME_PATH = "/tableau-de-bord";

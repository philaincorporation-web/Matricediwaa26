import "server-only";
import { and, count, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { loginAttempts } from "@/lib/db/schema";

const WINDOW_MS = 15 * 60 * 1000;
/** Les tentatives sont gardées 30 jours (journal de sécurité), puis supprimées. */
const RETENTION_MS = 30 * 24 * 3_600_000;

export type AttemptLimits = { perKey: number; perIp: number; withoutIp: number };

export const LOGIN_LIMITS: AttemptLimits = { perKey: 5, perIp: 20, withoutIp: 50 };
/** Activation : la clé est commune à tous les liens, c'est donc un plafond global. */
export const ACTIVATION_LIMITS: AttemptLimits = { perKey: 200, perIp: 20, withoutIp: 50 };
export const ACTIVATION_KEY = "(lien d'activation)";
export const RESET_KEY = "(nouveau mot de passe)";
/** « Mot de passe oublié » : 3 demandes par adresse e-mail et 10 par appareil, par quart d'heure. */
export const FORGOT_LIMITS: AttemptLimits = { perKey: 3, perIp: 10, withoutIp: 30 };

/**
 * Réserve une tentative AVANT le calcul coûteux du mot de passe. Comptage et réservation se font sous verrou
 * (par clé puis par adresse IP), si bien que des requêtes simultanées ne peuvent pas dépasser la limite.
 * Une adresse IP inconnue passe par un compteur commun au lieu d'échapper au contrôle.
 * Renvoie l'identifiant de la tentative (comptée comme échec tant qu'elle n'est pas validée), ou null si bloqué.
 */
export async function reserveAttempt(key: string, ip: string | null, limits: AttemptLimits = LOGIN_LIMITS): Promise<number | null> {
  const since = new Date(Date.now() - WINDOW_MS);
  const id = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"attempt-key:" + key}))`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"attempt-ip:" + (ip ?? "?")}))`);
    const recentFailures = and(eq(loginAttempts.success, false), gt(loginAttempts.createdAt, since));

    const [byKey] = await tx.select({ n: count() }).from(loginAttempts).where(and(eq(loginAttempts.email, key), recentFailures));
    if (byKey.n >= limits.perKey) return null;

    const [byIp] = await tx
      .select({ n: count() })
      .from(loginAttempts)
      .where(and(ip ? eq(loginAttempts.ip, ip) : isNull(loginAttempts.ip), recentFailures));
    if (byIp.n >= (ip ? limits.perIp : limits.withoutIp)) return null;

    const [row] = await tx.insert(loginAttempts).values({ email: key, ip, success: false }).returning({ id: loginAttempts.id });
    return row.id;
  });
  // Ménage occasionnel : la table ne grossit pas indéfiniment.
  if (Math.random() < 0.02) await pruneLoginAttempts();
  return id;
}

/** La tentative réservée a réussi : elle ne compte plus comme un échec. */
export async function markAttemptSucceeded(id: number) {
  await db.update(loginAttempts).set({ success: true }).where(eq(loginAttempts.id, id));
}

export async function pruneLoginAttempts(now = new Date()) {
  await db.delete(loginAttempts).where(lt(loginAttempts.createdAt, new Date(now.getTime() - RETENTION_MS)));
}

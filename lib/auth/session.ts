import "server-only";
import { and, eq, gt, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { db } from "@/lib/db";
import { sessions, users, type UserRole } from "@/lib/db/schema";
import { getRequestMeta } from "@/lib/request-meta";
import { LOGIN_PATH, SECURE_COOKIES, SESSION_COOKIE, SESSION_REFRESH_MS, SESSION_TTL_MS } from "./constants";
import { can, type Permission } from "./permissions";
import { generateToken, hashToken } from "./tokens";

/** Données minimales exposées aux composants : jamais le hash ni le jeton. */
export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl: string | null;
};

export async function createSession(userId: string) {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const { ip, userAgent } = await getRequestMeta();

  await db.insert(sessions).values({ tokenHash: hashToken(token), userId, expiresAt, ip, userAgent });
  // Ménage opportuniste des sessions expirées de cet utilisateur.
  await db.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date())));

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: SECURE_COOKIES,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  jar.delete(SESSION_COOKIE);
}

export async function revokeAllSessions(userId: string) {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

/**
 * Utilisateur courant, vérifié en base à chaque requête (session non expirée, compte actif).
 * Mis en cache pour la durée d'un rendu seulement.
 */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  // La session dépend de la requête et de l'heure courante (expiration) : rien de ce qui suit n'est pré-rendu.
  await connection();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const [row] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      avatarUrl: users.avatarUrl,
      status: users.status,
      tokenHash: sessions.tokenHash,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);

  if (!row || row.status !== "active") return null;
  // Session glissante : un membre actif n'est jamais déconnecté au milieu de son travail.
  const now = Date.now();
  if (row.expiresAt.getTime() - now < SESSION_TTL_MS - SESSION_REFRESH_MS) {
    await db
      .update(sessions)
      .set({ expiresAt: new Date(now + SESSION_TTL_MS) })
      .where(eq(sessions.tokenHash, row.tokenHash));
  }
  return { id: row.id, name: row.name, email: row.email, role: row.role, avatarUrl: row.avatarUrl };
});

/** À appeler en tête de chaque page privée, Server Action et Route Handler. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect(LOGIN_PATH);
  return user;
}

export class ForbiddenError extends Error {
  constructor(permission: Permission) {
    super(`Accès refusé (${permission}).`);
    this.name = "ForbiddenError";
  }
}

/** Vérification serveur d'une permission ; lève une erreur plutôt que de masquer l'interface. */
export async function requirePermission(permission: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user.role, permission)) throw new ForbiddenError(permission);
  return user;
}

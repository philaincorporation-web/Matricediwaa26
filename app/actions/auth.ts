"use server";

import { eq, sql } from "drizzle-orm";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { AccountError, activateAccount, passwordSchema, requestPasswordReset, resetPassword } from "@/lib/accounts";
import { passwordResetMail } from "@/lib/account-emails";
import { mailConfigured, sendMail } from "@/lib/mailer";
import { audit } from "@/lib/audit";
import { HOME_PATH, LOGIN_PATH } from "@/lib/auth/constants";
import { getDummyHash, verifyPassword } from "@/lib/auth/password";
import { ACTIVATION_KEY, ACTIVATION_LIMITS, FORGOT_LIMITS, markAttemptSucceeded, RESET_KEY, reserveAttempt } from "@/lib/auth/rate-limit";
import { createSession, destroySession, getCurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { clearPresence } from "@/lib/presence-service";
import { removePushSubscription } from "@/lib/push-service";
import { getRequestMeta } from "@/lib/request-meta";

export type FormState = { error?: string; fieldErrors?: Record<string, string[] | undefined> } | undefined;

const loginSchema = z.object({
  email: z.email("Adresse e-mail invalide.").trim().toLowerCase().max(254),
  password: z.string().min(1, "Mot de passe requis.").max(200),
});

const GENERIC_LOGIN_ERROR = "Adresse e-mail ou mot de passe incorrect.";
const TOO_MANY = "Trop de tentatives. Réessayez dans 15 minutes.";

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({ email: formData.get("email"), password: formData.get("password") });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { email, password } = parsed.data;
  const { ip } = await getRequestMeta();

  // La tentative est comptée avant la vérification : des envois simultanés ne contournent pas la limite.
  const attempt = await reserveAttempt(email, ip);
  if (attempt === null) return { error: TOO_MANY };

  const [user] = await db
    .select({ id: users.id, passwordHash: users.passwordHash, status: users.status })
    .from(users)
    .where(sql`lower(${users.email}) = ${email}`)
    .limit(1);

  // Vérification systématique (hash factice si compte inconnu) : temps de réponse constant.
  const valid = await verifyPassword(password, user?.passwordHash ?? (await getDummyHash()));
  const ok = Boolean(user) && valid && user!.status === "active";
  if (ok) await markAttemptSucceeded(attempt);

  if (!ok) return { error: GENERIC_LOGIN_ERROR };

  await createSession(user!.id);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user!.id));
  await audit({ actorId: user!.id, action: "auth.login", entityType: "user", entityId: user!.id });
  redirect(HOME_PATH);
}

export async function logout(formData?: FormData) {
  const user = await getCurrentUser();
  if (user) {
    // Cet appareil ne reçoit plus les notifications du compte.
    const endpoint = formData?.get("pushEndpoint");
    if (typeof endpoint === "string" && endpoint) await removePushSubscription(db, user, endpoint);
    await audit({ actorId: user.id, action: "auth.logout", entityType: "user", entityId: user.id });
    // La présence disparaît immédiatement, sans attendre l'expiration.
    await clearPresence(db, user);
  }
  await destroySession();
  redirect(LOGIN_PATH);
}

const activationSchema = z
  .object({
    token: z.string().min(20).max(100),
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((d) => d.password === d.confirm, { path: ["confirm"], message: "Les mots de passe ne correspondent pas." });

export async function activate(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = activationSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const { ip } = await getRequestMeta();
  const attempt = await reserveAttempt(ACTIVATION_KEY, ip, ACTIVATION_LIMITS);
  if (attempt === null) return { error: TOO_MANY };

  try {
    const userId = await activateAccount(parsed.data.token, parsed.data.password);
    await markAttemptSucceeded(attempt);
    await createSession(userId);
  } catch (e) {
    if (e instanceof AccountError) return { error: e.message };
    throw e;
  }
  redirect(HOME_PATH);
}

/** Nouveau mot de passe choisi depuis le lien transmis par l'organisation. */
export async function resetPasswordAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = activationSchema.safeParse({
    token: formData.get("token"),
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const { ip } = await getRequestMeta();
  const attempt = await reserveAttempt(RESET_KEY, ip, ACTIVATION_LIMITS);
  if (attempt === null) return { error: TOO_MANY };

  try {
    const userId = await resetPassword(parsed.data.token, parsed.data.password);
    await markAttemptSucceeded(attempt);
    await createSession(userId);
  } catch (e) {
    if (e instanceof AccountError) return { error: e.message };
    throw e;
  }
  redirect(HOME_PATH);
}

export type ForgotState = { error?: string; sent?: boolean; fieldErrors?: Record<string, string[] | undefined> } | undefined;

const forgotSchema = z.object({ email: z.email("Adresse e-mail invalide.").trim().toLowerCase().max(254) });

/**
 * « Mot de passe oublié » : la réponse est toujours la même, que l'adresse corresponde à un compte ou non,
 * et l'e-mail part après la réponse (aucune différence de délai qui trahirait un compte).
 */
export async function forgotPassword(_prev: ForgotState, formData: FormData): Promise<ForgotState> {
  if (!mailConfigured()) return { error: "L'envoi d'e-mails n'est pas encore en place : demandez un lien à l'organisation." };
  const parsed = forgotSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { email } = parsed.data;
  const { ip } = await getRequestMeta();
  // Chaque demande compte (jamais « réussie ») : quelques demandes par adresse et par appareil.
  const attempt = await reserveAttempt(`(oubli) ${email}`, ip, FORGOT_LIMITS);
  if (attempt === null) return { error: TOO_MANY };

  after(async () => {
    try {
      const request = await requestPasswordReset(email);
      if (request) await sendMail(passwordResetMail(request.email, request.name, request.link));
    } catch (error) {
      console.error("[mot de passe oublié] envoi impossible", error instanceof Error ? error.message : error);
    }
  });
  return { sent: true };
}

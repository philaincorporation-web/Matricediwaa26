"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import {
  AccountError,
  accountContact,
  changeRole,
  createAccount,
  createPasswordResetLink,
  deleteAccount,
  newAccountSchema,
  regenerateActivationLink,
  setAccountStatus,
} from "@/lib/accounts";
import { activationMail, passwordResetMail } from "@/lib/account-emails";
import { isVotingRole } from "@/lib/auth/permissions";
import { mailConfigured, sendMail } from "@/lib/mailer";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { userRole } from "@/lib/db/schema";
import { getRequestMeta } from "@/lib/request-meta";
import { assignAllCategories, AssignmentError } from "@/lib/tracking-service";
import { setTrendsAccess, setTrendsAccessForAll, TrendsError } from "@/lib/trends-service";

/** Résultat de l'envoi du lien par e-mail (absent si l'envoi d'e-mails n'est pas configuré). */
export type MailOutcome = { emailedTo?: string; emailError?: string };

export type MemberFormState =
  | ({ error?: string; fieldErrors?: Record<string, string[] | undefined>; activationLink?: string; createdName?: string } & MailOutcome)
  | undefined;

/** Envoie le lien à la personne ; un échec d'envoi n'annule rien, le lien reste affiché pour être transmis à la main. */
async function mailLink(kind: "activation" | "reset", to: { name: string; email: string } | null, link: string): Promise<MailOutcome> {
  if (!mailConfigured() || !to) return {};
  try {
    await sendMail(kind === "activation" ? activationMail(to.email, to.name, link) : passwordResetMail(to.email, to.name, link));
    return { emailedTo: to.email };
  } catch (e) {
    console.error("[e-mail] envoi impossible", e instanceof Error ? e.message : e);
    return { emailError: "L'e-mail n'a pas pu partir. Transmettez le lien vous-même." };
  }
}

export async function createMember(_prev: MemberFormState, formData: FormData): Promise<MemberFormState> {
  const actor = await requirePermission("accounts.manage");
  const parsed = newAccountSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    role: formData.get("role"),
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  try {
    const { userId, activationLink } = await createAccount(actor, parsed.data);

    if (isVotingRole(parsed.data.role) && formData.get("assignAll") === "on") {
      await assignAllCategories(db, actor, userId, await getRequestMeta());
    }
    refresh();
    const mail = await mailLink("activation", { name: parsed.data.name, email: parsed.data.email }, activationLink);
    return { activationLink, createdName: parsed.data.name, ...mail };
  } catch (e) {
    if (e instanceof AccountError || e instanceof AssignmentError) return { error: e.message };
    throw e;
  }
}

export type RowActionState = ({ error?: string; activationLink?: string; resetLink?: string; deleted?: string } & MailOutcome) | undefined;

const idSchema = z.uuid();

export async function memberAction(_prev: RowActionState, formData: FormData): Promise<RowActionState> {
  const actor = await requirePermission("accounts.manage");
  const userId = idSchema.safeParse(formData.get("userId"));
  if (!userId.success) return { error: "Compte invalide." };
  const intent = formData.get("intent");

  try {
    switch (intent) {
      case "suspend":
        await setAccountStatus(actor, userId.data, "suspended");
        break;
      case "reactivate":
        await setAccountStatus(actor, userId.data, "active");
        break;
      // Réactivation et réaffectation à toutes les catégories en un seul geste.
      case "reactivate_all":
        await setAccountStatus(actor, userId.data, "active");
        await assignAllCategories(db, actor, userId.data, await getRequestMeta());
        break;
      case "assign_all":
        await assignAllCategories(db, actor, userId.data, await getRequestMeta());
        break;
      case "revoke":
        await setAccountStatus(actor, userId.data, "revoked");
        break;
      case "delete": {
        const r = await deleteAccount(actor, userId.data);
        refresh();
        return { deleted: r.name };
      }
      case "link": {
        const activationLink = await regenerateActivationLink(actor, userId.data);
        refresh();
        return { activationLink, ...(await mailLink("activation", await accountContact(userId.data), activationLink)) };
      }
      case "reset_password": {
        const resetLink = await createPasswordResetLink(actor, userId.data);
        refresh();
        return { resetLink, ...(await mailLink("reset", await accountContact(userId.data), resetLink)) };
      }
      case "role": {
        const role = z.enum(userRole.enumValues).safeParse(formData.get("role"));
        if (!role.success) return { error: "Rôle invalide." };
        await changeRole(actor, userId.data, role.data);
        break;
      }
      default:
        return { error: "Action inconnue." };
    }
  } catch (e) {
    if (e instanceof AccountError || e instanceof AssignmentError) return { error: e.message };
    throw e;
  }
  refresh();
  return {};
}

export type TrendsAccessState = { error?: string; ok?: string } | undefined;

const accessInput = (formData: FormData) => {
  const field = formData.get("field");
  const on = formData.get("value") === "on";
  return field === "export" ? { export: on } : field === "trends" ? { trends: on } : null;
};

/** Ouvre ou ferme les tendances / l'export Excel d'un membre (Super Admin ; revérifié par le service). */
export async function trendsAccessAction(_prev: TrendsAccessState, formData: FormData): Promise<TrendsAccessState> {
  const actor = await requirePermission("trends.manageAccess");
  const userId = idSchema.safeParse(formData.get("userId"));
  const input = accessInput(formData);
  if (!userId.success || !input) return { error: "Réglage invalide." };
  try {
    await setTrendsAccess(db, actor, userId.data, input, await getRequestMeta());
  } catch (e) {
    if (e instanceof TrendsError) return { error: e.message };
    throw e;
  }
  refresh();
  return {};
}

export async function trendsAccessAllAction(_prev: TrendsAccessState, formData: FormData): Promise<TrendsAccessState> {
  const actor = await requirePermission("trends.manageAccess");
  const input = accessInput(formData);
  if (!input) return { error: "Réglage invalide." };
  try {
    const n = await setTrendsAccessForAll(db, actor, input, await getRequestMeta());
    refresh();
    const what = "trends" in input ? "Tendances" : "Excel";
    const state = Object.values(input)[0] ? "ouvert" : "fermé";
    return { ok: `${what} : ${state} pour ${n} membre${n > 1 ? "s" : ""} du jury.` };
  } catch (e) {
    if (e instanceof TrendsError) return { error: e.message };
    throw e;
  }
}

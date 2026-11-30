"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { AccountError, changeRole, createAccount, deleteAccount, newAccountSchema, regenerateActivationLink, setAccountStatus } from "@/lib/accounts";
import { audit } from "@/lib/audit";
import { isVotingRole } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { categories, juryAssignments, userRole } from "@/lib/db/schema";
import { getCurrentCampaign } from "@/lib/queries";

export type MemberFormState =
  | { error?: string; fieldErrors?: Record<string, string[] | undefined>; activationLink?: string; createdName?: string }
  | undefined;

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
      const campaign = await getCurrentCampaign();
      if (campaign) {
        const cats = await db.select({ id: categories.id }).from(categories).where(eq(categories.campaignId, campaign.id));
        if (cats.length > 0) {
          await db
            .insert(juryAssignments)
            .values(cats.map((c) => ({ userId, categoryId: c.id, assignedBy: actor.id })))
            .onConflictDoNothing();
          await audit({
            actorId: actor.id,
            action: "jury.assigned_all",
            entityType: "user",
            entityId: userId,
            metadata: { categories: cats.length },
          });
        }
      }
    }
    refresh();
    return { activationLink, createdName: parsed.data.name };
  } catch (e) {
    if (e instanceof AccountError) return { error: e.message };
    throw e;
  }
}

export type RowActionState = { error?: string; activationLink?: string; deleted?: string } | undefined;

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
      case "revoke":
        await setAccountStatus(actor, userId.data, "revoked");
        break;
      case "delete": {
        const r = await deleteAccount(actor, userId.data);
        refresh();
        return { deleted: r.name };
      }
      case "link":
        refresh();
        return { activationLink: await regenerateActivationLink(actor, userId.data) };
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
    if (e instanceof AccountError) return { error: e.message };
    throw e;
  }
  refresh();
  return {};
}

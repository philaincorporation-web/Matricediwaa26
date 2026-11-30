"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { NomineeAdminError, restoreNomination, updateNominee, withdrawNomination } from "@/lib/nominee-admin-service";
import { getRequestMeta } from "@/lib/request-meta";

export type AdminFormState = { error?: string; ok?: string; at?: number } | undefined;

const field = (formData: FormData, name: string) => {
  const v = formData.get(name);
  return typeof v === "string" ? v : null;
};

async function run(work: () => Promise<string>): Promise<AdminFormState> {
  try {
    const ok = await work();
    refresh();
    return { ok, at: Date.now() };
  } catch (e) {
    if (e instanceof NomineeAdminError) return { error: e.message, at: Date.now() };
    throw e;
  }
}

/** Le Super Admin est lu depuis la session ; les droits sont revérifiés par le service. */
export async function updateNomineeAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const user = await requireUser();
  const nomineeId = z.uuid().safeParse(formData.get("nomineeId"));
  if (!nomineeId.success) return { error: "Nominée invalide.", at: Date.now() };
  return run(async () => {
    const r = await updateNominee(
      db,
      user,
      nomineeId.data,
      { displayName: field(formData, "displayName"), headline: field(formData, "headline"), organization: field(formData, "organization"), bio: field(formData, "bio") },
      await getRequestMeta(),
    );
    return r.changed.length ? "Informations enregistrées." : "Aucun changement.";
  });
}

export async function withdrawNominationAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const user = await requireUser();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  if (!nominationId.success) return { error: "Nomination invalide.", at: Date.now() };
  return run(async () => {
    await withdrawNomination(db, user, nominationId.data, field(formData, "reason"), await getRequestMeta());
    return "Nomination retirée.";
  });
}

export async function restoreNominationAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const user = await requireUser();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  if (!nominationId.success) return { error: "Nomination invalide.", at: Date.now() };
  return run(async () => {
    await restoreNomination(db, user, nominationId.data, await getRequestMeta());
    return "Nomination rétablie.";
  });
}

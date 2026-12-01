"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { addNomination, NomineeAdminError } from "@/lib/nominee-admin-service";
import { schedulePushDispatch } from "@/lib/push";
import { getRequestMeta } from "@/lib/request-meta";

export type AddNominationState =
  | { error?: string; ok?: { name: string; href: string; reused: boolean }; at?: number }
  | undefined;

const field = (formData: FormData, name: string) => {
  const v = formData.get(name);
  return typeof v === "string" ? v : null;
};

export async function addNominationAction(_prev: AddNominationState, formData: FormData): Promise<AddNominationState> {
  const user = await requireUser();
  // Après la vérification de session : une requête anonyme ne déclenche rien.
  schedulePushDispatch();
  const categoryId = z.uuid().safeParse(formData.get("categoryId"));
  if (!categoryId.success) return { error: "Catégorie invalide.", at: Date.now() };
  try {
    const r = await addNomination(
      db,
      user,
      categoryId.data,
      {
        displayName: field(formData, "displayName"),
        headline: field(formData, "headline"),
        organization: field(formData, "organization"),
        bio: field(formData, "bio"),
        externalCode: field(formData, "externalCode"),
      },
      await getRequestMeta(),
    );
    refresh();
    return {
      ok: { name: String(field(formData, "displayName")).trim(), href: `/categories/${r.categoryNumber}/${r.nominationId}`, reused: r.reusedNominee },
      at: Date.now(),
    };
  } catch (e) {
    if (e instanceof NomineeAdminError) return { error: e.message, at: Date.now() };
    throw e;
  }
}

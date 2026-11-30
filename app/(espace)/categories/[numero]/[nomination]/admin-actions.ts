"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { FICHE_FIELDS } from "@/lib/fiche-fields";
import { NomineeAdminError, restoreNomination, updateFiche, updateNominee, withdrawNomination } from "@/lib/nominee-admin-service";
import { PosterError, removePoster, saveUploadedPoster } from "@/lib/poster-service";
import { addDocumentLink, DocumentError, removeDocument } from "@/lib/document-admin-service";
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
    if (e instanceof NomineeAdminError || e instanceof PosterError || e instanceof DocumentError) return { error: e.message, at: Date.now() };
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

const bytesOf = async (formData: FormData, name: string) => {
  const file = formData.get(name);
  return file instanceof Blob ? new Uint8Array(await file.arrayBuffer()) : null;
};

/** Affiche envoyée à la main (déjà réduite par le navigateur). */
export async function uploadPosterAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const user = await requireUser();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  if (!nominationId.success) return { error: "Nomination invalide.", at: Date.now() };
  const [thumb, poster] = await Promise.all([bytesOf(formData, "thumb"), bytesOf(formData, "poster")]);
  if (!thumb || !poster) return { error: "Aucune image reçue.", at: Date.now() };
  return run(async () => {
    await saveUploadedPoster(db, user, nominationId.data, { thumb, poster }, await getRequestMeta(), field(formData, "code"));
    return "Affiche enregistrée.";
  });
}

export async function removePosterAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const user = await requireUser();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  if (!nominationId.success) return { error: "Nomination invalide.", at: Date.now() };
  return run(async () => {
    await removePoster(db, user, nominationId.data, await getRequestMeta());
    return "Affiche retirée.";
  });
}

export async function addDocumentLinkAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const user = await requireUser();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  if (!nominationId.success) return { error: "Nomination invalide.", at: Date.now() };
  return run(async () => {
    await addDocumentLink(
      db,
      user,
      nominationId.data,
      { name: field(formData, "name"), kind: field(formData, "kind"), url: field(formData, "url") },
      await getRequestMeta(),
    );
    return "Lien ajouté.";
  });
}

export async function removeDocumentAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const user = await requireUser();
  const documentId = z.uuid().safeParse(formData.get("documentId"));
  if (!documentId.success) return { error: "Pièce invalide.", at: Date.now() };
  return run(async () => {
    await removeDocument(db, user, documentId.data, await getRequestMeta());
    return "Pièce supprimée.";
  });
}

/** Fiche technique complète (direction du jury). */
export async function updateFicheAction(_prev: AdminFormState, formData: FormData): Promise<AdminFormState> {
  const user = await requireUser();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  if (!nominationId.success) return { error: "Nomination invalide.", at: Date.now() };
  return run(async () => {
    await updateFiche(
      db,
      user,
      nominationId.data,
      {
        displayName: field(formData, "displayName"),
        code: field(formData, "code"),
        country: field(formData, "country"),
        structure: field(formData, "structure"),
        domain: field(formData, "domain"),
        presentation: field(formData, "presentation"),
        status: field(formData, "status"),
        fields: Object.fromEntries(FICHE_FIELDS.map((f) => [f.key, field(formData, f.key)])),
      },
      await getRequestMeta(),
    );
    return "Fiche enregistrée.";
  });
}

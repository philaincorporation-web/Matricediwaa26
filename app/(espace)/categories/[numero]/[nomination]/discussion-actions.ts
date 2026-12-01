"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { CommentError, deleteComment, postComment } from "@/lib/comment-service";
import { db } from "@/lib/db";
import { schedulePushDispatch } from "@/lib/push";

export type CommentFormState = { error?: string; ok?: boolean; at?: number } | undefined;

export async function postCommentAction(_prev: CommentFormState, formData: FormData): Promise<CommentFormState> {
  const user = await requireUser();
  const nominationId = z.uuid().safeParse(formData.get("nominationId"));
  const parent = formData.get("parentId");
  const parentId = parent ? z.uuid().safeParse(parent) : null;
  if (!nominationId.success || (parentId && !parentId.success)) return { error: "Demande invalide.", at: Date.now() };
  try {
    await postComment(db, user, { nominationId: nominationId.data, body: String(formData.get("body") ?? ""), parentId: parentId?.data ?? null });
  } catch (e) {
    if (e instanceof CommentError) return { error: e.message, at: Date.now() };
    throw e;
  }
  schedulePushDispatch();
  refresh();
  return { ok: true, at: Date.now() };
}

export async function deleteCommentAction(_prev: CommentFormState, formData: FormData): Promise<CommentFormState> {
  const user = await requireUser();
  const commentId = z.uuid().safeParse(formData.get("commentId"));
  if (!commentId.success) return { error: "Demande invalide.", at: Date.now() };
  try {
    await deleteComment(db, user, commentId.data);
  } catch (e) {
    if (e instanceof CommentError) return { error: e.message, at: Date.now() };
    throw e;
  }
  refresh();
  return { ok: true, at: Date.now() };
}

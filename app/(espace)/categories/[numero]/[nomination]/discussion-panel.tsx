"use client";

import { useActionState, useState } from "react";
import { Avatar } from "@/components/avatar";
import { deleteCommentAction, postCommentAction } from "./discussion-actions";

export type CommentView = {
  id: string;
  author: string;
  body: string | null;
  createdAt: string;
  mine: boolean;
  canDelete: boolean;
};

export type DiscussionView = {
  canRead: boolean;
  canPost: boolean;
  reason: string | null;
  total: number;
  threads: (CommentView & { replies: CommentView[] })[];
};

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Libreville" });

/** Discussion du jury : commentaires partagés sur la nominée, avec réponses. */
export function DiscussionPanel({ nominationId, discussion, max }: { nominationId: string; discussion: DiscussionView; max: number }) {
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const { canRead, canPost, reason, total, threads } = discussion;

  return (
    <section id="discussion" className="card scroll-mt-24 p-5 sm:p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="eyebrow">Discussion du jury</p>
          <h2 className="mt-1 text-xl font-bold">Échanges sur cette nominée</h2>
        </div>
        <span className="pill bg-ground text-muted">
          {total} commentaire{total > 1 ? "s" : ""}
        </span>
      </header>
      <p className="mt-2 text-sm text-muted">
        Visible par les membres du jury de cette catégorie, une fois leur propre évaluation soumise. Ne donnez pas vos notes ici.
      </p>

      {!canRead && reason && <p className="mt-4 rounded-2xl bg-champagne px-4 py-3 text-sm font-medium">{reason}</p>}

      {canRead && threads.length === 0 && <p className="mt-4 text-sm text-muted">Aucun commentaire pour le moment. Lancez la discussion.</p>}

      {canRead && threads.length > 0 && (
        <ol className="mt-5 space-y-5">
          {threads.map((t) => (
            <li key={t.id}>
              <Comment comment={t} onReply={canPost && t.body !== null ? () => setReplyTo(replyTo === t.id ? null : t.id) : undefined} />
              {(t.replies.length > 0 || replyTo === t.id) && (
                <div className="mt-3 space-y-3 border-l-2 border-line pl-3 sm:ml-5 sm:pl-5">
                  {t.replies.map((r) => (
                    <Comment key={r.id} comment={r} />
                  ))}
                  {replyTo === t.id && (
                    <CommentForm
                      nominationId={nominationId}
                      parentId={t.id}
                      max={max}
                      placeholder={`Répondre à ${t.author}…`}
                      submitLabel="Répondre"
                      onDone={() => setReplyTo(null)}
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      {canPost && (
        <div className="mt-6 border-t border-line pt-5">
          <CommentForm
            nominationId={nominationId}
            max={max}
            placeholder={canRead ? "Votre commentaire pour les autres membres du jury…" : "Votre commentaire (vous lirez ceux des autres après votre vote)…"}
            submitLabel="Publier"
          />
        </div>
      )}
    </section>
  );
}

function Comment({ comment, onReply }: { comment: CommentView; onReply?: () => void }) {
  const [state, action, pending] = useActionState(deleteCommentAction, undefined);
  return (
    <article className="flex gap-3">
      <Avatar name={comment.author} size={36} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-bold">{comment.mine ? "Vous" : comment.author}</span>
          <time dateTime={comment.createdAt} className="text-xs text-muted">
            {dateFormat.format(new Date(comment.createdAt))}
          </time>
        </p>
        {comment.body === null ? (
          <p className="mt-1 text-sm italic text-muted">Commentaire retiré.</p>
        ) : (
          <p className="mt-1 whitespace-pre-line break-words text-sm">{comment.body}</p>
        )}
        {(onReply || comment.canDelete) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs font-semibold">
            {onReply && (
              <button type="button" onClick={onReply} className="text-gold-ink hover:underline">
                Répondre
              </button>
            )}
            {comment.canDelete && (
              <form
                action={action}
                onSubmit={(e) => {
                  if (!window.confirm("Retirer ce commentaire ?")) e.preventDefault();
                }}
              >
                <input type="hidden" name="commentId" value={comment.id} />
                <button type="submit" disabled={pending} className="text-muted hover:text-danger hover:underline">
                  Retirer
                </button>
              </form>
            )}
          </div>
        )}
        {state?.error && <p className="mt-1 text-xs text-danger">{state.error}</p>}
      </div>
    </article>
  );
}

function CommentForm({
  nominationId,
  parentId,
  max,
  placeholder,
  submitLabel,
  onDone,
}: {
  nominationId: string;
  parentId?: string;
  max: number;
  placeholder: string;
  submitLabel: string;
  onDone?: () => void;
}) {
  const [state, action, pending] = useActionState(postCommentAction, undefined);
  const [body, setBody] = useState("");
  // Après un envoi réussi : champ vidé, réponse refermée.
  const [handledAt, setHandledAt] = useState<number | undefined>();
  if (state?.ok && state.at !== handledAt) {
    setHandledAt(state.at);
    setBody("");
    onDone?.();
  }

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="nominationId" value={nominationId} />
      {parentId && <input type="hidden" name="parentId" value={parentId} />}
      <textarea
        name="body"
        rows={parentId ? 2 : 3}
        maxLength={max}
        required
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="field resize-y"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted tabular-nums">
          {body.length} / {max}
        </span>
        <div className="flex gap-2">
          {onDone && (
            <button type="button" onClick={onDone} className="btn btn-ghost !px-4 !py-2 text-sm">
              Annuler
            </button>
          )}
          <button type="submit" disabled={pending || body.trim().length === 0} className="btn btn-primary !px-4 !py-2 text-sm">
            {pending ? "Envoi…" : submitLabel}
          </button>
        </div>
      </div>
      {state?.error && <p className="text-sm font-medium text-danger">{state.error}</p>}
    </form>
  );
}

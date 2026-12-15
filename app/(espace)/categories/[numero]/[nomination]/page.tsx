import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PosterAvatar } from "@/components/poster-avatar";
import { SkeletonBlock } from "@/components/page-header";
import { can, isVotingRole } from "@/lib/auth/permissions";
import { NOMINEE_LIMITS } from "@/lib/nominee-admin-service";
import { FICHE_FIELDS } from "@/lib/fiche-fields";
import { officialCode } from "@/lib/nomination-code";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  accessMessage,
  COMMENT_MAX,
  JUSTIFICATION_MAX,
  JUSTIFICATION_MIN,
  jurorCategoryProgress,
  loadEvaluationContext,
  nextCategoryHref,
} from "@/lib/evaluation-service";
import { ownPendingJustification } from "@/lib/justification-service";
import { categoryLock, lockMessage, missingDossierItems } from "@/lib/voting-rules";
import { CategoryLockCard } from "../../category-lock";
import { GROUP_LABELS, groupOf } from "@/lib/scoring/matrix";
import { ownRecusal, RECUSAL_REASON_MAX, RECUSAL_REASON_MIN } from "@/lib/recusal-service";
import { consultationSummary, getDossier } from "@/lib/dossier-service";
import { posterUrls } from "@/lib/poster-service";
import { DocumentManager } from "./document-manager";
import { DossierPanel } from "./dossier-panel";
import { EvaluationForm } from "./evaluation-form";
import { DiscussionPanel } from "./discussion-panel";
import { COMMENT_BODY_MAX, getDiscussion } from "@/lib/comment-service";
import { NomineeAdminPanel } from "./nominee-admin-panel";
import { RecusalPanel } from "./recusal-panel";

export const metadata: Metadata = { title: "Évaluation" };

type Params = PageProps<"/categories/[numero]/[nomination]">["params"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function EvaluationPage({ params }: PageProps<"/categories/[numero]/[nomination]">) {
  return (
    <Suspense
      fallback={
        <div className="grid gap-6 xl:grid-cols-[20rem_1fr]">
          <SkeletonBlock className="h-80" />
          <SkeletonBlock className="h-[36rem]" />
        </div>
      }
    >
      <Evaluation params={params} />
    </Suspense>
  );
}

async function Evaluation({ params }: { params: Params }) {
  const { numero, nomination } = await params;
  const number = Number(numero);
  if (!Number.isInteger(number) || number < 1 || number > 99 || !UUID.test(nomination)) notFound();

  const user = await requireUser();
  const ctx = await loadEvaluationContext(db, user, number, nomination);
  if (!ctx) notFound();

  const { category, nominee } = ctx;
  const categoryLabel = `Catégorie ${String(category.number).padStart(2, "0")}`;
  // Jurés et présidentes votent : grille de saisie et récusation.
  const isJuror = isVotingRole(user.role);
  // Une catégorie à la fois : un juré ne peut pas ouvrir une autre catégorie tant que la sienne n'est pas terminée.
  const lock = isJuror ? await categoryLock(db, user.id, category.id) : null;
  if (lock && user.role === "juror") return <CategoryLockCard open={lock} />;
  const [recusal, dossier, nextCategory, progress, missingItems, pendingJustification] = await Promise.all([
    isJuror ? ownRecusal(db, user, ctx.nominationId) : null,
    getDossier(db, user, ctx.nominationId),
    nextCategoryHref(db, user, category.number),
    isJuror ? jurorCategoryProgress(db, user, category.id) : null,
    isJuror ? missingDossierItems(db, user.id, ctx.nominationId) : [],
    isJuror ? ownPendingJustification(db, user.id, category.id) : null,
  ]);
  const discussion = await getDiscussion(db, user, ctx.nominationId);
  const group = groupOf(category);
  // Repères pour le juré : famille en cours, avancement dans la catégorie, étape suivante.
  const journey = {
    group: GROUP_LABELS[group],
    category: category.number,
    done: progress?.done ?? 0,
    total: progress?.total ?? 0,
    next: nextCategory
      ? { number: nextCategory.number, name: nextCategory.name, group: GROUP_LABELS[nextCategory.group], sameGroup: nextCategory.group === group }
      : null,
  };
  const consultation = consultationSummary(dossier);
  const evaluationStatus = ctx.evaluation?.status ?? null;
  const canDeclareRecusal =
    isJuror &&
    (ctx.campaign.status === "preparation" || ctx.campaign.status === "open") &&
    (evaluationStatus === null || evaluationStatus === "draft");

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="mb-4 flex flex-wrap items-center gap-1 text-xs font-medium text-muted">
        <Link href="/categories" className="hover:underline">
          Catégories
        </Link>
        <span aria-hidden>/</span>
        <Link href={`/categories/${category.number}`} className="hover:underline">
          {categoryLabel}
        </Link>
        <span aria-hidden>/</span>
        <span className="text-ink">{nominee.displayName}</span>
      </nav>

      <div className="grid gap-6 xl:grid-cols-[20rem_1fr]">
        {/* Fiche de la nominée : uniquement les informations présentes dans la source. */}
        <aside className="space-y-4 xl:sticky xl:top-10 xl:self-start">
          <section className="card p-6">
            <div className="flex flex-col items-center text-center">
              <PosterAvatar
                name={nominee.displayName}
                poster={posterUrls(ctx.nominationId, ctx.posterHash)}
                fallbackSrc={nominee.photoUrl}
                size={112}
                caption={`${nominee.displayName} · ${categoryLabel}`}
              />
              {ctx.posterHash && <p className="mt-2 text-xs text-muted">Touchez la photo pour voir l&apos;affiche officielle</p>}
              <p className="eyebrow mt-4">{categoryLabel}</p>
              <h1 className="mt-1 text-xl font-bold">{nominee.displayName}</h1>
              {nominee.headline && <p className="mt-1 text-sm text-muted">{nominee.headline}</p>}
              {(dossier?.structure ?? nominee.organization) && (
                <p className="text-sm text-muted">{dossier?.structure ?? nominee.organization}</p>
              )}
              {/* Seul un code au format officiel est affiché (jamais « À confirmer » ni un identifiant provisoire). */}
              {officialCode(ctx.externalCode) && (
                <span className="pill mt-2 bg-ground font-mono text-muted">{officialCode(ctx.externalCode)}</span>
              )}
            </div>

            {nominee.bio && <p className="mt-5 whitespace-pre-line text-sm leading-relaxed">{nominee.bio}</p>}

            {ctx.links.length > 0 && (
              <ul className="mt-5 space-y-2">
                {ctx.links.map((l) => (
                  <li key={l.id}>
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="flex items-center justify-between rounded-full bg-ground px-4 py-2 text-sm font-semibold hover:bg-sand"
                    >
                      <span className="capitalize">{l.type}</span>
                      <span aria-hidden>↗</span>
                      <span className="sr-only">(nouvel onglet)</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5 text-sm">
            <p className="font-semibold">{category.name}</p>
            {category.description && (
              <p className="mt-2 leading-relaxed text-muted">
                <span className="sr-only">Définition officielle : </span>
                {category.description}
              </p>
            )}
            {ctx.otherCategories.length > 0 && (
              <div className="mt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">Également nommée en</p>
                <ul className="mt-1 space-y-1 text-muted">
                  {ctx.otherCategories.map((c) => (
                    <li key={c.number}>
                      {String(c.number).padStart(2, "0")} · {c.name}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted">Chaque catégorie est évaluée séparément.</p>
              </div>
            )}
            <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-4 text-xs font-semibold">
              {ctx.previous ? (
                <Link href={`/categories/${category.number}/${ctx.previous.id}`} className="hover:underline">
                  ← Précédente
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted tabular-nums">
                {ctx.position.index} / {ctx.position.total}
              </span>
              {ctx.next ? (
                <Link href={`/categories/${category.number}/${ctx.next.id}`} className="hover:underline">
                  Suivante →
                </Link>
              ) : (
                <span />
              )}
            </div>
          </section>

          {isJuror && (
            <RecusalPanel
              nominationId={ctx.nominationId}
              nomineeName={nominee.displayName}
              recusal={recusal ? { reason: recusal.reason, createdAt: recusal.createdAt.toISOString() } : null}
              canDeclare={canDeclareRecusal}
              hasDraft={evaluationStatus === "draft"}
              reasonMin={RECUSAL_REASON_MIN}
              reasonMax={RECUSAL_REASON_MAX}
            />
          )}

          {can(user.role, "nominations.manage") && (
            <NomineeAdminPanel
              nominationId={ctx.nominationId}
              fiche={{
                displayName: nominee.displayName,
                code: officialCode(ctx.externalCode),
                country: dossier?.country ?? null,
                structure: dossier?.structure ?? nominee.organization,
                domain: dossier?.domain ?? null,
                presentation: dossier?.presentation ?? nominee.bio,
                status: dossier?.ficheStatus ?? null,
                fields: Object.fromEntries(
                  FICHE_FIELDS.flatMap((f) => {
                    const value = dossier?.fields.find((x) => x.label === f.label)?.value ?? (f.key === "profession" ? nominee.headline : null);
                    return value ? [[f.key, value]] : [];
                  }),
                ),
                fromDrive: Boolean(dossier?.hasFiche),
              }}
              otherCategories={ctx.otherCategories.length}
              withdrawn={ctx.withdrawn ? { at: ctx.withdrawn.at.toISOString(), reason: ctx.withdrawn.reason } : null}
              nameMax={NOMINEE_LIMITS.displayName}
              posterThumb={posterUrls(ctx.nominationId, ctx.posterHash)?.thumb ?? null}
            />
          )}
        </aside>

        <div className="min-w-0 space-y-6">
        <DossierPanel nominationId={ctx.nominationId} dossier={dossier} />
        {can(user.role, "nominations.manage") && (
          <DocumentManager
            nominationId={ctx.nominationId}
            documents={(dossier?.documents ?? []).flatMap((d) => (d.source === "drive" ? [] : [{ id: d.id, name: d.name, kind: d.kind, source: d.source }]))}
          />
        )}
        <EvaluationForm
          consultation={consultation}
          key={`${ctx.nominationId}-${ctx.evaluation?.status ?? "none"}`}
          nominationId={ctx.nominationId}
          nomineeName={nominee.displayName}
          criteria={ctx.criteria}
          initialScores={ctx.scores}
          initialComment={ctx.evaluation?.comment ?? ""}
          status={(ctx.evaluation?.status as "draft" | "submitted" | "resubmitted" | "reopened" | undefined) ?? "todo"}
          submittedAt={ctx.evaluation?.submittedAt?.toISOString() ?? null}
          officialTotal={ctx.evaluation?.totalScore ?? null}
          blockedReason={isJuror ? (accessMessage(ctx.access) ?? (lock ? lockMessage(lock) : null)) : null}
          readOnlyForStaff={!isJuror}
          nextHref={ctx.next ? `/categories/${category.number}/${ctx.next.id}` : `/categories/${category.number}`}
          nextCategoryHref={nextCategory?.href ?? null}
          journey={journey}
          commentMax={COMMENT_MAX}
          missingItems={missingItems}
          pendingJustification={Boolean(pendingJustification)}
          justificationMin={JUSTIFICATION_MIN}
          justificationMax={JUSTIFICATION_MAX}
        />
        {discussion && (
          <DiscussionPanel
            // Rechargé quand l'évaluation est soumise : la discussion s'ouvre alors.
            key={`${ctx.nominationId}-${ctx.evaluation?.status ?? "none"}`}
            nominationId={ctx.nominationId}
            max={COMMENT_BODY_MAX}
            discussion={{
              canRead: discussion.access.canRead,
              canPost: discussion.access.canPost,
              reason: discussion.access.reason,
              total: discussion.total,
              threads: discussion.threads.map((t) => ({
                id: t.id,
                author: t.author,
                body: t.body,
                createdAt: t.createdAt.toISOString(),
                mine: t.mine,
                canDelete: t.canDelete,
                replies: t.replies.map((r) => ({
                  id: r.id,
                  author: r.author,
                  body: r.body,
                  createdAt: r.createdAt.toISOString(),
                  mine: r.mine,
                  canDelete: r.canDelete,
                })),
              })),
            }}
          />
        )}
        </div>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { Avatar } from "@/components/avatar";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getCategoryTracking, listAssignableJurors, type CellStatus } from "@/lib/tracking-service";
import { AssignmentForm } from "./assignment-form";
import { CellLegend, ManageCell, StatusDot, type Mode } from "./tracking-cells";

/** Action possible pour un Super Admin selon le statut de la case ; null = lecture seule. */
function cellMode(status: CellStatus, canReopen: boolean, canManageRecusals: boolean, hasEvaluationId: boolean): Mode | null {
  if ((status === "submitted" || status === "resubmitted") && canReopen && hasEvaluationId) return "reopen";
  if ((status === "todo" || status === "draft") && canManageRecusals) return "declare";
  if (status === "recused" && canManageRecusals) return "lift";
  return null;
}

export const metadata: Metadata = { title: "Suivi d'une catégorie" };

type Params = PageProps<"/admin/suivi/[numero]">["params"];

export default function CategoryTrackingPage({ params }: PageProps<"/admin/suivi/[numero]">) {
  return (
    <Suspense fallback={<SkeletonBlock className="h-96" />}>
      <CategoryTracking params={params} />
    </Suspense>
  );
}

async function CategoryTracking({ params }: { params: Params }) {
  const { numero } = await params;
  const number = Number(numero);
  if (!Number.isInteger(number) || number < 1 || number > 99) notFound();

  const user = await requireUser();
  if (!can(user.role, "progress.viewGlobal")) return <AccessDenied />;
  const t = await getCategoryTracking(db, user, number);
  if (!t) notFound();
  const assignable = await listAssignableJurors(db, user, t.category.id);

  const num = String(t.category.number).padStart(2, "0");

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="mb-4 text-xs font-medium text-muted">
        <Link href="/admin/suivi" className="hover:underline">
          Suivi des évaluations
        </Link>{" "}
        / Catégorie {num}
      </nav>
      <PageHeader
        eyebrow={`Catégorie ${num}`}
        title={t.category.name}
        description={
          <>
            {t.counts.submitted} évaluation{t.counts.submitted > 1 ? "s" : ""} soumise{t.counts.submitted > 1 ? "s" : ""} sur{" "}
            {t.counts.expected} attendue{t.counts.expected > 1 ? "s" : ""}
            {t.counts.drafts > 0 && `, ${t.counts.drafts} en brouillon`}. Seuls les statuts sont affichés, jamais les notes.
          </>
        }
      />

      {assignable && (
        <section className="card mb-6 p-6">
          <h2 className="text-sm font-semibold">Jurés affectés</h2>
          <p className="mb-4 mt-1 text-sm text-muted">
            Un juré ne peut pas être retiré d&apos;une catégorie où il a déjà commencé à évaluer.
          </p>
          <AssignmentForm categoryId={t.category.id} jurors={assignable} />
        </section>
      )}

      {t.jurors.length === 0 ? (
        <EmptyState title="Aucun juré actif n'est affecté à cette catégorie.">
          La catégorie ne pourra pas être traitée tant qu&apos;aucun juré actif n&apos;y est affecté.
        </EmptyState>
      ) : (
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 p-6 pb-3">
            <div className="space-y-1">
              <CellLegend />
              <p className="text-xs text-muted">
                <span className="font-bold text-danger">!</span> soumise sans avoir ouvert le dossier (consultation recommandée, non obligatoire)
              </p>
            </div>
            {(t.canReopen || t.canManageRecusals) && (
              <p className="text-xs text-muted">
                Cliquez sur une case pour {t.canReopen ? "rouvrir une évaluation soumise, " : ""}déclarer ou lever une récusation.
              </p>
            )}
          </div>
          <div className="overflow-x-auto pb-2">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 z-10 bg-card px-6 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted">
                    Nomination
                  </th>
                  {t.jurors.map((j) => (
                    <th key={j.id} scope="col" className="px-2 py-3">
                      <span className="flex flex-col items-center gap-1" title={j.name}>
                        <Avatar name={j.name} size={30} />
                        <span className="max-w-20 truncate text-[0.6875rem] font-semibold text-muted">{j.name.split(" ")[0]}</span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.nominations.map((n) => (
                  <tr key={n.id} className="group">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 max-w-64 truncate border-t border-line bg-card px-6 py-2.5 text-left font-medium group-hover:bg-ground"
                    >
                      {n.name}
                    </th>
                    {t.jurors.map((j) => {
                      const cell = t.cells[`${n.id}:${j.id}`] ?? {
                        status: "todo" as CellStatus,
                        submittedAt: null,
                        evaluationId: null,
                        recusalReason: null,
                        dossierOpened: false,
                      };
                      const unread = (cell.status === "submitted" || cell.status === "resubmitted") && !cell.dossierOpened;
                      const mode = cellMode(cell.status, t.canReopen, t.canManageRecusals, Boolean(cell.evaluationId));
                      return (
                        <td key={j.id} className="border-t border-line px-2 py-2.5 text-center group-hover:bg-ground">
                          {mode ? (
                            <ManageCell
                              mode={mode}
                              status={cell.status}
                              nominationId={n.id}
                              jurorId={j.id}
                              evaluationId={cell.evaluationId}
                              nominee={n.name}
                              juror={j.name}
                              submittedAt={cell.submittedAt?.toISOString() ?? null}
                              recusalReason={cell.recusalReason}
                            />
                          ) : (
                            <StatusDot status={cell.status} label={`${n.name} — ${j.name}`} />
                          )}
                          {unread && (
                            <span title="Soumise sans avoir ouvert le dossier" className="ml-0.5 align-top text-[0.625rem] font-bold text-danger">
                              !<span className="sr-only"> soumise sans consultation du dossier</span>
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

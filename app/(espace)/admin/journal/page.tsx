import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { firstValue, parseAuditFilters, toQuery, type RawFilters } from "@/lib/audit-filters";
import { AUDIT_GROUPS } from "@/lib/audit-labels";
import { countAuditLogs, failedLoginSummary, listAuditActors, listAuditLogs } from "@/lib/audit-service";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Journal d'activité" };

type SearchParams = PageProps<"/admin/journal">["searchParams"];

const TZ = "Africa/Libreville";
const dayFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });
const timeFormat = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: TZ });

export default function JournalPage({ searchParams }: PageProps<"/admin/journal">) {
  return (
    <Suspense fallback={<SkeletonBlock className="h-[32rem]" />}>
      <Journal searchParams={searchParams} />
    </Suspense>
  );
}

async function Journal({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  if (!can(user.role, "audit.view")) return <AccessDenied />;

  const sp = await searchParams;
  const raw: RawFilters = {
    groupe: firstValue(sp.groupe),
    auteur: firstValue(sp.auteur),
    du: firstValue(sp.du),
    au: firstValue(sp.au),
    avant: firstValue(sp.avant),
  };
  const { filters, clean } = parseAuditFilters(raw);
  const withoutCursor: RawFilters = { ...clean, avant: undefined };
  const filtered = Boolean(clean.groupe || clean.auteur || clean.du || clean.au);

  const [{ entries, nextCursor }, total, actors, failed] = await Promise.all([
    listAuditLogs(db, user, filters, 50),
    countAuditLogs(db, user, filters),
    listAuditActors(db, user),
    failedLoginSummary(db, user, 24),
  ]);

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Journal d'activité"
        description="Historique des actions sensibles : comptes, évaluations, récusations, campagne. Il ne peut être ni modifié ni effacé, et ne contient aucune note."
        actions={
          <a href={`/api/audit/export${toQuery(withoutCursor)}`} className="btn btn-gold" download>
            Exporter en CSV
          </a>
        }
      />

      <section className="mb-6 grid gap-4 lg:grid-cols-[1fr_22rem]">
        <form method="get" className="card grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_auto_auto_auto] xl:items-end">
          <Field label="Type d'action" htmlFor="f-groupe">
            <select id="f-groupe" name="groupe" defaultValue={clean.groupe ?? ""} className="field !py-2">
              <option value="">Toutes</option>
              {Object.entries(AUDIT_GROUPS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Auteur" htmlFor="f-auteur">
            <select id="f-auteur" name="auteur" defaultValue={clean.auteur ?? ""} className="field !py-2">
              <option value="">Tout le monde</option>
              {actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Du" htmlFor="f-du">
            <input id="f-du" name="du" type="date" defaultValue={clean.du} className="field !py-2" />
          </Field>
          <Field label="Au" htmlFor="f-au">
            <input id="f-au" name="au" type="date" defaultValue={clean.au} className="field !py-2" />
          </Field>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary !py-2.5">
              Filtrer
            </button>
            {filtered && (
              <Link href="/admin/journal" className="btn btn-ghost !py-2.5">
                Effacer
              </Link>
            )}
          </div>
        </form>

        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">Connexions échouées · {failed.hours} h</p>
          <p className={`mt-1 text-3xl font-bold tabular-nums ${failed.total >= 10 ? "text-danger" : ""}`}>{failed.total}</p>
          {failed.byEmail.length > 0 ? (
            <ul className="mt-2 space-y-1 text-xs">
              {failed.byEmail.map((f) => (
                <li key={f.email} className="flex justify-between gap-3">
                  <span className="truncate text-muted">{f.email}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{f.attempts}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-muted">Aucune tentative échouée.</p>
          )}
          <p className="mt-3 text-[0.6875rem] text-muted">Au-delà de 5 échecs en 15 min, une adresse est bloquée temporairement.</p>
        </div>
      </section>

      <p className="mb-3 text-sm text-muted">
        {total} entrée{total > 1 ? "s" : ""}
        {filtered && " correspondant aux filtres"}
        {clean.avant && " · entrées plus anciennes"}
      </p>

      {entries.length === 0 ? (
        <EmptyState title="Aucune entrée." >{filtered ? "Aucune action ne correspond à ces filtres." : undefined}</EmptyState>
      ) : (
        <section className="card overflow-hidden">
          <ol className="divide-y divide-line">
            {entries.map((e) => (
              <li key={e.id} className="grid gap-x-6 gap-y-1 px-5 py-3.5 sm:grid-cols-[8.5rem_1fr] lg:grid-cols-[8.5rem_14rem_1fr_7rem]">
                <p className="text-xs tabular-nums text-muted">
                  <time dateTime={e.createdAt.toISOString()}>
                    <span className="block font-semibold text-ink">{dayFormat.format(e.createdAt)}</span>
                    {timeFormat.format(e.createdAt)}
                  </time>
                </p>
                <div className="min-w-0">
                  <span className={`pill !px-2.5 ${e.sensitive ? "bg-danger/10 text-danger" : "bg-ground text-ink"}`}>{e.actionLabel}</span>
                  <p className="mt-1 truncate text-xs text-muted">par {e.actor?.name ?? "Système"}</p>
                </div>
                <div className="min-w-0 text-sm sm:col-start-2 lg:col-start-auto">
                  {e.entityLabel && <p className="font-medium">{e.entityLabel}</p>}
                  {e.details && <p className="break-words text-muted">{e.details}</p>}
                  {!e.entityLabel && !e.details && <p className="text-muted">—</p>}
                </div>
                <p className="hidden text-right font-mono text-[0.6875rem] text-muted lg:block">{e.ip ?? ""}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      <nav aria-label="Pagination du journal" className="mt-4 flex justify-between gap-3">
        {clean.avant ? (
          <Link href={`/admin/journal${toQuery(withoutCursor)}`} className="btn btn-ghost">
            ← Plus récentes
          </Link>
        ) : (
          <span />
        )}
        {nextCursor && (
          <Link href={`/admin/journal${toQuery({ ...withoutCursor, avant: String(nextCursor) })}`} className="btn btn-ghost">
            Plus anciennes →
          </Link>
        )}
      </nav>
    </>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-semibold text-muted">
        {label}
      </label>
      {children}
    </div>
  );
}

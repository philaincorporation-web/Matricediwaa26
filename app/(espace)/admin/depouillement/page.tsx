import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState, PageHeader, SkeletonBlock, StatCard } from "@/components/page-header";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getCounting } from "@/lib/results-service";
import { formatPoints } from "@/lib/scoring/compute";
import { CONFIRM_WORDS } from "./confirm-words";
import { CountingButton, QuorumForm } from "./counting-controls";
import { QuorumPanel } from "./quorum-panel";
import { ReopenVoting } from "./reopen-voting";
import { getQuorumOverview, lateJurorCounts } from "@/lib/quorum-service";
import { countPendingJustifications } from "@/lib/justification-service";

export const metadata: Metadata = { title: "Dépouillement" };

const STEPS = [
  { status: "closed", label: "Notation clôturée" },
  { status: "counting_authorized", label: "Dépouillement autorisé" },
  { status: "results_validated", label: "Résultats validés" },
  { status: "results_published", label: "Résultats publiés" },
] as const;

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Africa/Libreville" });

export default function CountingPage() {
  return (
    <Suspense fallback={<SkeletonBlock className="h-[32rem]" />}>
      <Counting />
    </Suspense>
  );
}

async function Counting() {
  const user = await requireUser();
  if (!can(user.role, "results.view")) return <AccessDenied />;
  const [data, overview, pendingJustifications] = await Promise.all([getCounting(db, user), getQuorumOverview(db, user), countPendingJustifications(db)]);
  // Jurés en retard (comptes seuls) : utile pour décider de rouvrir la notation.
  const lateJurors = data?.campaign.status === "counting_authorized" ? await lateJurorCounts(db, data.campaign.id) : [];
  if (!data) return <EmptyState title="Aucune campagne configurée." />;
  const quorumPanel = overview && (
    <QuorumPanel
      rows={overview.rows}
      currentQuorum={overview.quorum}
      jurors={overview.jurors?.map((j) => ({ ...j, lastReminderAt: j.lastReminderAt?.toISOString() ?? null })) ?? null}
      remindersOpen={overview.remindersOpen}
      status={overview.status}
    />
  );
  const { campaign } = data;
  const stepIndex = STEPS.findIndex((s) => s.status === campaign.status);

  const header = (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Dépouillement"
        description="Calculez les résultats du jury, validez-les, puis publiez-les. Le vote du public n'entre pas en compte ici."
      />
      {pendingJustifications > 0 && (
        <p role="status" className="mb-6 rounded-2xl bg-champagne px-5 py-3 text-sm">
          <strong>
            {pendingJustifications} justification{pendingJustifications > 1 ? "s" : ""} « mêmes notes partout » en attente.
          </strong>{" "}
          Les votes concernés ne sont pas comptés et les résultats ne peuvent pas être validés tant qu&apos;une décision n&apos;est pas prise.{" "}
          <Link href="/admin/justifications" className="font-semibold underline">
            Voir les justifications
          </Link>
        </p>
      )}
    </>
  );

  const stepper = (
    <ol className="card mb-6 grid gap-3 p-5 sm:grid-cols-4">
      {STEPS.map((s, i) => {
        const done = stepIndex >= i;
        return (
          <li key={s.status} className="flex items-center gap-3">
            <span
              aria-hidden
              className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold ${
                stepIndex === i ? "bg-gold text-ink" : done ? "bg-ink text-white" : "bg-sand text-muted"
              }`}
            >
              {i + 1}
            </span>
            <span className={`text-sm ${stepIndex === i ? "font-bold" : done ? "font-medium" : "text-muted"}`}>
              {s.label}
              {stepIndex === i && <span className="sr-only"> (étape en cours)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );

  if (!data.allowed) {
    return (
      <>
        {header}
        {stepper}
        <section className="card max-w-2xl p-6">
          {campaign.status === "closed" ? (
            <>
              <p className="font-semibold">La notation est clôturée.</p>
              <p className="mt-1 text-sm text-muted">
                Une fois le dépouillement autorisé, les Super Admins voient les résultats et les notes de chaque juré.
              </p>
              <div className="mt-5">
                <CountingButton
                  intent="authorize"
                  label="Autoriser le dépouillement"
                  title="Autoriser le dépouillement ?"
                  confirmWord={CONFIRM_WORDS.authorize}
                  campaignId={campaign.id}
                  variant="gold"
                  points={[
                    "Les Super Admins pourront voir les résultats et les notes de chaque juré.",
                    "La notation sera fermée. Elle pourra être rouverte avec un motif tant que les résultats ne sont pas validés.",
                  ]}
                />
              </div>
            </>
          ) : (
            <>
              <p className="font-semibold">Le dépouillement n&apos;est pas encore possible.</p>
              <p className="mt-1 text-sm text-muted">
                La notation doit d&apos;abord être clôturée depuis{" "}
                <Link href="/admin/campagne" className="font-semibold underline">
                  Paramètres de campagne
                </Link>
                .
              </p>
            </>
          )}
        </section>
        <div className="mt-6">{quorumPanel}</div>
      </>
    );
  }

  const { results } = data;
  const totalNominations = results.reduce((s, c) => s + c.nominations.length, 0);
  const ranked = results.reduce((s, c) => s + c.rankedCount, 0);
  const tiedCategories = results.filter((c) => c.hasTie);
  const validated = campaign.status === "results_validated" || campaign.status === "results_published";

  return (
    <>
      {header}
      {stepper}

      <section className="mb-6 grid gap-4 xl:grid-cols-[1fr_24rem]">
        <div className="card space-y-4 p-6 text-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Méthode de consolidation</p>
            <p className="mt-1">{data.method}</p>
            <p className="mt-1 text-xs text-muted">
              Méthode prévue par le cahier des charges, confirmée par l&apos;organisation lors de la validation.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Égalités</p>
            <p className="mt-1">{data.tiePolicy}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Quorum</p>
            {validated ? (
              <p className="mt-1">
                {campaign.quorum === null ? "Toutes les évaluations attendues" : `${campaign.quorum} évaluation(s) minimum`} — figé par la validation.
              </p>
            ) : (
              <div className="mt-2">
                <QuorumForm quorum={campaign.quorum} />
              </div>
            )}
          </div>
        </div>

        <div className="card flex flex-col gap-4 p-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">Intégrité</p>
          {validated ? (
            <>
              <p className={`pill w-fit ${data.integrity ? "bg-success/10 text-success" : "bg-danger/10 text-danger"}`}>
                {data.integrity ? "Résultats conformes à la validation" : "Écart avec les résultats validés"}
              </p>
              <p className="text-xs text-muted">
                Validés le {campaign.resultsValidatedAt ? dateFormat.format(campaign.resultsValidatedAt) : "—"}
                {campaign.resultsPublishedAt && <> · publiés le {dateFormat.format(campaign.resultsPublishedAt)}</>}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">Les résultats ne sont pas encore figés. L&apos;empreinte ci-dessous change si une donnée change.</p>
          )}
          <p className="break-all rounded-xl bg-ground px-3 py-2 font-mono text-[0.6875rem]">{campaign.resultsFingerprint ?? data.fingerprint}</p>

          <div className="mt-auto flex flex-wrap gap-2">
            {campaign.status === "counting_authorized" && (
              <CountingButton
                intent="validate"
                label="Valider les résultats"
                title="Valider et figer les résultats ?"
                confirmWord={CONFIRM_WORDS.validate}
                variant="gold"
                points={[
                  `L'organisation accepte la méthode : « ${data.method} »`,
                  `${ranked} nomination(s) classée(s) sur ${totalNominations}.`,
                  tiedCategories.length > 0
                    ? `Égalités non départagées dans ${tiedCategories.length} catégorie(s) : ${tiedCategories.map((c) => String(c.number).padStart(2, "0")).join(", ")}.`
                    : "Aucune égalité.",
                  "Les résultats seront figés et le quorum ne pourra plus changer.",
                ]}
              />
            )}
            {campaign.status === "counting_authorized" && can(user.role, "campaign.manage") && (
              <ReopenVoting
                lateJurors={lateJurors.length}
                missing={lateJurors.reduce((s, j) => s + j.missing, 0)}
              />
            )}
            {campaign.status === "results_validated" && (
              <>
                <CountingButton
                  intent="publish"
                  label="Publier les résultats"
                  title="Publier les résultats ?"
                  confirmWord={CONFIRM_WORDS.publish}
                  variant="gold"
                  points={[
                    "Tous les membres verront les classements et les moyennes, jamais les notes de chacun.",
                    "Chacun recevra une notification.",
                    "Il ne sera plus possible de revenir en arrière.",
                  ]}
                />
                <CountingButton
                  intent="revoke"
                  label="Annuler la validation"
                  title="Annuler la validation ?"
                  variant="ghost"
                  points={["Les résultats figés sont supprimés ; le dépouillement redevient modifiable (quorum).", "L'opération et son motif sont journalisés."]}
                />
              </>
            )}
            <a href="/api/results/export" className="btn btn-ghost" download>
              Procès-verbal CSV
            </a>
          </div>
        </div>
      </section>

      <section className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Nominations classées" value={`${ranked} / ${totalNominations}`} />
        <StatCard label="Quorum non atteint" value={totalNominations - ranked} hint="non classées" />
        <StatCard label="Catégories avec égalité" value={tiedCategories.length} hint={tiedCategories.length > 0 ? "à départager par le jury" : undefined} />
      </section>

      {/* Avant validation : effet du quorum et jurés concernés. */}
      {!validated && quorumPanel}

      <div className="space-y-4">
        {results.map((cat) => (
          <section key={cat.id} className="card overflow-hidden">
            <header className="flex flex-wrap items-center gap-3 p-5 pb-3">
              <span className="text-2xl font-extrabold text-gold-ink tabular-nums">{String(cat.number).padStart(2, "0")}</span>
              <h2 className="flex-1 font-bold">{cat.name}</h2>
              {cat.hasTie && <span className="pill bg-danger/10 text-danger">Égalité à départager</span>}
            </header>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wider text-muted">
                    <th scope="col" className="w-16 px-5 py-2">Rang</th>
                    <th scope="col" className="px-3 py-2">Nomination</th>
                    <th scope="col" className="px-3 py-2 text-right">Moyenne</th>
                    <th scope="col" className="px-3 py-2 text-right">Évaluations</th>
                    <th scope="col" className="px-5 py-2">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {cat.nominations.map((n) => (
                    <tr key={n.nominationId} className={n.rank === 1 ? "bg-champagne/40" : ""}>
                      <td className="px-5 py-2.5 font-bold tabular-nums">{n.rank ?? "—"}</td>
                      <td className="px-3 py-2.5">
                        <Link href={`/admin/depouillement/${n.nominationId}`} className="font-medium hover:underline">
                          {n.nomineeName}
                        </Link>
                        {n.tied && (
                          <p className="text-xs text-muted">
                            Aide au départage : spécifique {formatPoints(n.criterionAverages.specific ?? 0)} / 30 · Impact{" "}
                            {formatPoints(n.criterionAverages.impact ?? 0)} / 25
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                        {n.average === null ? "—" : formatPoints(n.average)}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-muted">
                        {n.submitted} / {n.expected}
                      </td>
                      <td className="px-5 py-2.5">
                        {n.quorumMet ? (
                          n.tied ? <span className="pill bg-danger/10 text-danger">Ex æquo</span> : <span className="pill bg-success/10 text-success">Classée</span>
                        ) : (
                          <span className="pill bg-ground text-muted">Quorum non atteint</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { Avatar } from "@/components/avatar";
import { PageHeader, SkeletonBlock } from "@/components/page-header";
import { AccessDenied } from "@/components/access-denied";
import { can, isVotingRole, ROLE_LABELS } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { countCategories, listMembers } from "@/lib/queries";
import { CreateMemberForm, MemberActions } from "./member-forms";
import { TrendsAccessForAll, TrendsAccessToggles } from "./trends-access";

export const metadata: Metadata = { title: "Membres et comptes" };

const STATUS_LABELS = {
  invited: { label: "Invitation envoyée", className: "bg-champagne text-gold-ink" },
  active: { label: "Actif", className: "bg-success/10 text-success" },
  suspended: { label: "Suspendu", className: "bg-danger/10 text-danger" },
  revoked: { label: "Révoqué", className: "bg-ground text-muted" },
} as const;

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Libreville" });

export default function MembersPage() {
  // Tout le contenu, en-tête compris, n'est rendu qu'après vérification des droits.
  return (
    <Suspense fallback={<SkeletonBlock className="h-96" />}>
      <Members />
    </Suspense>
  );
}

async function Members() {
  const actor = await requireUser();
  if (!can(actor.role, "accounts.manage")) return <AccessDenied />;
  const [members, totalCategories] = await Promise.all([listMembers(), countCategories()]);

  return (
    <>
      <PageHeader
        eyebrow="Organisation"
        title="Membres et comptes"
        description="Créez les comptes du jury et de l'organisation. Chacun reçoit un lien personnel, valable 72 heures, pour choisir son mot de passe."
      />
    <div className="grid gap-6 xl:grid-cols-[22rem_1fr]">
      <section className="card h-fit p-6">
        <h2 className="text-sm font-semibold">Nouveau compte</h2>
        <CreateMemberForm canGrantSuperAdmin={can(actor.role, "roles.grantSuperAdmin")} />
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between p-6 pb-2">
          <h2 className="text-sm font-semibold">Comptes</h2>
          <span className="pill bg-ground text-muted">{members.length}</span>
        </div>
        {can(actor.role, "trends.manageAccess") && (
          <div className="px-6 pb-2">
            <TrendsAccessForAll />
          </div>
        )}
        <ul className="divide-y divide-line">
          {members.map((m) => {
            const status = STATUS_LABELS[m.status];
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-4 px-6 py-4">
                <Avatar name={m.name} size={40} />
                <div className="min-w-48 flex-1">
                  <p className="text-sm font-semibold">
                    {m.name}
                    {m.id === actor.id && <span className="ml-2 text-xs font-medium text-muted">(vous)</span>}
                  </p>
                  <p className="text-xs text-muted">{m.email}</p>
                  <p className="mt-1 text-xs text-muted">
                    {isVotingRole(m.role) && `${m.assignedCategories} catégorie${m.assignedCategories > 1 ? "s" : ""} · `}
                    {m.lastLoginAt ? `Dernière connexion ${dateFormat.format(m.lastLoginAt)}` : "Aucune connexion pour l’instant"}
                  </p>
                  {can(actor.role, "trends.manageAccess") && isVotingRole(m.role) && (
                    <div className="mt-2">
                      <TrendsAccessToggles userId={m.id} trends={m.trendsEnabled} exportEnabled={m.trendsExportEnabled} />
                    </div>
                  )}
                </div>
                <span className="pill bg-ground text-ink">{ROLE_LABELS[m.role]}</span>
                <span className={`pill ${status.className}`}>{status.label}</span>
                {m.id !== actor.id && (m.role !== "super_admin" || can(actor.role, "roles.grantSuperAdmin")) && (
                  <MemberActions
                    userId={m.id}
                    name={m.name}
                    status={m.status}
                    role={m.role}
                    canGrantSuperAdmin={can(actor.role, "roles.grantSuperAdmin")}
                    missingCategories={isVotingRole(m.role) ? Math.max(totalCategories - m.assignedCategories, 0) : 0}
                    isSelf={m.id === actor.id}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
    </>
  );
}

/**
 * Catalogue des actions journalisées et mise en phrases — sans dépendance, partagé
 * entre la page du journal, l'export CSV et les tests.
 */

export const AUDIT_GROUPS = {
  connexions: "Connexions",
  comptes: "Comptes et rôles",
  evaluations: "Évaluations",
  jury: "Jury et récusations",
  campagne: "Campagne et référentiel",
  profil: "Profils",
  resultats: "Dépouillement et résultats",
  journal: "Journal",
} as const;

export type AuditGroup = keyof typeof AUDIT_GROUPS;

export const AUDIT_ACTIONS: Record<string, { label: string; group: AuditGroup; sensitive?: boolean }> = {
  "auth.login": { label: "Connexion", group: "connexions" },
  "auth.logout": { label: "Déconnexion", group: "connexions" },
  "account.created": { label: "Compte créé", group: "comptes" },
  "account.bootstrap_super_admin": { label: "Premier Super Admin créé", group: "comptes", sensitive: true },
  "account.activation_link_regenerated": { label: "Nouveau lien d'activation", group: "comptes" },
  "account.password_reset_link": { label: "Lien de nouveau mot de passe créé", group: "comptes", sensitive: true },
  "account.password_reset": { label: "Mot de passe réinitialisé", group: "comptes" },
  "account.password_reset_requested": { label: "Mot de passe oublié : lien envoyé par e-mail", group: "comptes" },
  "account.activated": { label: "Compte activé", group: "comptes" },
  "account.active": { label: "Compte réactivé", group: "comptes", sensitive: true },
  "account.suspended": { label: "Compte suspendu", group: "comptes", sensitive: true },
  "account.revoked": { label: "Compte révoqué", group: "comptes", sensitive: true },
  "account.deleted": { label: "Compte supprimé", group: "comptes", sensitive: true },
  "account.role_changed": { label: "Rôle modifié", group: "comptes", sensitive: true },
  "evaluation.submitted": { label: "Évaluation soumise", group: "evaluations" },
  "evaluation.resubmitted": { label: "Évaluation corrigée et resoumise", group: "evaluations" },
  "evaluation.reopened": { label: "Évaluation rouverte", group: "evaluations", sensitive: true },
  "justification.submitted": { label: "Mêmes notes partout : justification envoyée", group: "evaluations" },
  "justification.approved": { label: "Justification acceptée", group: "evaluations" },
  "justification.rejected": { label: "Justification refusée, notes rouvertes", group: "evaluations", sensitive: true },
  "jury.assigned_all": { label: "Affectation à toutes les catégories", group: "jury" },
  "jury.assignments_changed": { label: "Affectations modifiées", group: "jury" },
  "jury.recusal_declared": { label: "Récusation déclarée", group: "jury" },
  "jury.recusal_lifted": { label: "Récusation levée", group: "jury", sensitive: true },
  "campaign.status_changed": { label: "Statut de campagne modifié", group: "campagne", sensitive: true },
  "matrix.updated": { label: "Grille de notation mise à jour", group: "campagne", sensitive: true },
  "jury.notified": { label: "Message envoyé au jury", group: "campagne", sensitive: false },
  "jury.reminded": { label: "Relance du jury", group: "campagne", sensitive: false },
  "counting.cancelled": { label: "Dépouillement annulé, notation rouverte", group: "campagne", sensitive: true },
  "category.specific_criterion_set": { label: "Critère spécifique défini", group: "campagne" },
  "referential.imported": { label: "Référentiel importé", group: "campagne" },
  "dossiers.imported": { label: "Dossiers de candidature importés", group: "campagne" },
  "posters.imported": { label: "Affiches officielles importées", group: "campagne" },
  "chat.cleared": { label: "Chat vidé", group: "campagne" },
  "trends.exported": { label: "Tendances exportées (Excel)", group: "campagne", sensitive: true },
  "trends.access_changed": { label: "Accès aux tendances modifié", group: "comptes" },
  "nominee.updated": { label: "Nominée modifiée", group: "campagne" },
  "fiche.updated": { label: "Fiche technique complétée", group: "campagne" },
  "nomination.withdrawn": { label: "Nomination retirée", group: "campagne", sensitive: true },
  "nomination.restored": { label: "Nomination rétablie", group: "campagne" },
  "nomination.created": { label: "Nomination ajoutée", group: "campagne", sensitive: true },
  "poster.uploaded": { label: "Affiche envoyée", group: "campagne" },
  "document.added": { label: "Pièce justificative ajoutée", group: "campagne" },
  "document.removed": { label: "Pièce justificative supprimée", group: "campagne" },
  "poster.removed": { label: "Affiche retirée", group: "campagne" },
  "profile.avatar_updated": { label: "Photo de profil modifiée", group: "profil" },
  "profile.avatar_deleted": { label: "Photo de profil supprimée", group: "profil" },
  "results.quorum_changed": { label: "Quorum modifié", group: "resultats", sensitive: true },
  "results.detail_viewed": { label: "Notes individuelles consultées", group: "resultats" },
  "votes.individual_viewed": { label: "Votes du jury consultés", group: "evaluations", sensitive: true },
  "results.validated": { label: "Résultats validés", group: "resultats", sensitive: true },
  "results.validation_revoked": { label: "Validation annulée", group: "resultats", sensitive: true },
  "results.published": { label: "Résultats publiés", group: "resultats", sensitive: true },
  "results.exported": { label: "Procès-verbal exporté", group: "resultats" },
  "votes.reset": { label: "Votes réinitialisés", group: "evaluations", sensitive: true },
  "audit.exported": { label: "Journal exporté", group: "journal" },
};

export function actionsOfGroup(group: AuditGroup): string[] {
  return Object.entries(AUDIT_ACTIONS)
    .filter(([, a]) => a.group === group)
    .map(([code]) => code);
}

export function actionLabel(code: string) {
  return AUDIT_ACTIONS[code]?.label ?? code;
}

const ROLE: Record<string, string> = {
  super_admin: "Super Admin",
  admin: "Administrateur",
  juror: "Membre du jury",
  jury_president: "Présidente du jury",
  jury_honorary_president: "Présidente honoraire du jury",
};
const ACCOUNT: Record<string, string> = { invited: "invité", active: "actif", suspended: "suspendu", revoked: "révoqué" };
const CAMPAIGN: Record<string, string> = {
  preparation: "En préparation",
  open: "Ouverte",
  closed: "Clôturée",
  counting_authorized: "Dépouillement autorisé",
  results_validated: "Résultats validés",
  results_published: "Résultats publiés",
};

const str = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" ? v : null);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

/** Détail lisible d'une entrée, à partir de ses métadonnées. Ne contient jamais de note (le journal n'en stocke pas). */
export function describeDetails(action: string, metadata: unknown): string | null {
  const m = (metadata && typeof metadata === "object" ? metadata : {}) as Record<string, unknown>;
  switch (action) {
    case "account.created":
      return str(m.role) ? `Rôle : ${ROLE[m.role as string] ?? m.role}` : null;
    case "account.role_changed":
      return `${ROLE[str(m.from) ?? ""] ?? m.from} → ${ROLE[str(m.to) ?? ""] ?? m.to}`;
    case "account.active":
      if (m.from === "revoked" && m.to === "invited") return "Compte révoqué avant activation : un nouveau lien est à envoyer";
      return str(m.from) ? `Statut précédent : ${ACCOUNT[m.from as string] ?? m.from}` : null;
    case "account.deleted":
      return m.mode === "anonymized" ? "Données personnelles effacées, historique conservé" : "Compte effacé";
    case "account.suspended":
    case "account.revoked":
      return str(m.from) ? `Statut précédent : ${ACCOUNT[m.from as string] ?? m.from}` : null;
    case "counting.cancelled":
      return `Motif : ${str(m.reason) ?? "—"}${num(m.notified) ? ` · ${m.notified} juré(s) prévenu(s)` : ""}`;
    case "jury.reminded":
      return `${num(m.recipients) ?? 0} membre(s) du jury relancé(s)`;
    case "jury.notified":
      return `« ${str(m.subject) ?? ""} » · ${num(m.recipients) ?? 0} destinataire(s)`;
    case "matrix.updated":
      return `Version ${m.version ?? ""} · ${num(m.changed) ?? 0} évaluation(s) recalculée(s) sur ${num(m.evaluations) ?? 0}`;
    case "campaign.status_changed":
      return `${CAMPAIGN[str(m.from) ?? ""] ?? m.from} → ${CAMPAIGN[str(m.to) ?? ""] ?? m.to}`;
    case "category.specific_criterion_set":
      return str(m.from) ? `« ${m.from} » → « ${m.to} »` : `« ${m.to} »`;
    case "jury.assignments_changed": {
      const added = arr(m.added).length;
      const removed = arr(m.removed).length;
      return [added && `${added} ajout(s)`, removed && `${removed} retrait(s)`].filter(Boolean).join(", ") || null;
    }
    case "jury.assigned_all":
      return num(m.categories) !== null ? `${m.categories} catégories` : null;
    case "jury.recusal_declared":
      return [m.selfDeclared ? "Déclarée par le juré" : "Enregistrée par l'organisation", str(m.reason) && `motif : ${m.reason}`, m.draftDiscarded && "brouillon supprimé"]
        .filter(Boolean)
        .join(" · ");
    case "jury.recusal_lifted":
      return str(m.previousReason) ? `Motif initial : ${m.previousReason}` : null;
    case "evaluation.reopened":
      return str(m.reason) ? `Motif : ${m.reason}` : null;
    case "referential.imported":
      return `${m.source ?? "source"} · ${m.categories ?? "?"} catégories · ${m.nominations ?? "?"} nominations · ${m.createdNominations ?? 0} créée(s)`;
    case "dossiers.imported":
      return `${m.family ?? ""} · ${m.imported ?? 0} dossier(s) · ${m.withoutDocuments ?? 0} sans pièce${num(m.unmatched) ? ` · ${m.unmatched} non rattaché(s)` : ""}`;
    case "fiche.updated":
      return [m.nominee, m.from && `${m.from} → ${m.to}`, m.code && `code ${m.code}`, `${m.fields ?? 0} rubrique(s)`, m.status && `fiche ${String(m.status).toLowerCase()}`]
        .filter(Boolean)
        .join(" · ");
    case "nominee.updated":
      return m.from ? `${m.from} → ${m.to}` : null;
    case "nomination.withdrawn":
      return `${m.nominee ?? "?"} · catégorie ${String(m.category ?? "?").padStart(2, "0")} · motif : ${m.reason ?? "—"}`;
    case "document.added":
      return `${m.nominee ?? "?"} · « ${m.name ?? "?"} » (${m.kind ?? "?"}${m.host ? ` · ${m.host}` : ""})`;
    case "document.removed":
      return m.name ? `« ${m.name} »` : null;
    case "poster.uploaded":
      return `${m.nominee ?? "?"}${num(m.bytes) !== null ? ` · ${Math.round((m.bytes as number) / 1024)} Ko` : ""}`;
    case "nomination.created":
      return `${m.nominee ?? "?"} · catégorie ${String(m.category ?? "?").padStart(2, "0")}${m.reusedNominee ? " (fiche existante)" : ""}`;
    case "nomination.restored":
      return `${m.nominee ?? "?"} · catégorie ${String(m.category ?? "?").padStart(2, "0")}`;
    case "trends.access_changed": {
      const parts = [
        typeof m.trends === "boolean" && `tendances ${m.trends ? "ouvertes" : "fermées"}`,
        typeof m.export === "boolean" && `Excel ${m.export ? "autorisé" : "bloqué"}`,
      ].filter(Boolean);
      return `${parts.join(" · ")}${m.all ? ` · tous les membres du jury (${m.members ?? "?"})` : ""}`;
    }
    case "trends.exported":
      return `${m.categories ?? 0} catégorie(s)${m.full ? " · toutes les catégories" : ""}`;
    case "chat.cleared":
      return `${m.deleted ?? 0} message(s) supprimé(s)`;
    case "posters.imported":
      return `${m.matched ?? 0} affiche(s) rattachée(s) sur ${m.published ?? "?"} publiée(s) · ${m.updated ?? 0} mise(s) à jour${num(m.withoutPoster) ? ` · ${m.withoutPoster} nomination(s) sans affiche` : ""}`;
    case "profile.avatar_updated":
      return num(m.bytes) !== null ? `${Math.round((m.bytes as number) / 1024)} Ko` : null;
    case "results.quorum_changed":
      return `${m.from ?? "toutes les évaluations attendues"} → ${m.to ?? "toutes les évaluations attendues"}`;
    case "results.validated":
      return [str(m.fingerprint) && `empreinte ${(m.fingerprint as string).slice(0, 16)}…`, num(m.ranked) !== null && `${m.ranked} nominations classées`, arr(m.categoriesWithTie).length > 0 && `égalités : catégories ${arr(m.categoriesWithTie).join(", ")}`]
        .filter(Boolean)
        .join(" · ");
    case "votes.reset":
      return `${m.evaluations ?? 0} évaluation(s) effacée(s) (${m.submitted ?? 0} soumise(s)) · motif : ${m.reason ?? "—"}${m.previousStatus !== m.newStatus ? ` · campagne repassée « en préparation »` : ""}`;
    case "results.validation_revoked":
      return str(m.reason) ? `Motif : ${m.reason}` : null;
    case "results.published":
      return str(m.fingerprint) ? `empreinte ${(m.fingerprint as string).slice(0, 16)}…` : null;
    case "audit.exported":
      return num(m.rows) !== null ? `${m.rows} ligne(s)${str(m.filters) ? ` · filtres : ${m.filters}` : ""}` : null;
    default:
      return null;
  }
}

/** Cellule CSV sûre : guillemets doublés, et neutralisation des formules (=, +, -, @) à l'ouverture dans un tableur. */
export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

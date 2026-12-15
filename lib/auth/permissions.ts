import type { UserRole } from "@/lib/db/schema";

/** Membres du jury qui votent : jurés et présidentes. */
export const VOTING_ROLES = ["juror", "jury_president", "jury_honorary_president"] as const satisfies readonly UserRole[];
/** Présidentes : membres du jury aux droits d'organisation du Super Admin, sauf la réinitialisation des votes. */
export const PRESIDENT_ROLES = ["jury_president", "jury_honorary_president"] as const satisfies readonly UserRole[];

const DIRECTION = ["super_admin", ...PRESIDENT_ROLES] as const;
const EVERYONE = ["super_admin", "admin", ...VOTING_ROLES] as const;

/**
 * Matrice des autorisations (cahier des charges §4.4, complétée pour les présidentes du jury) — source unique.
 * Les cas « selon décision de l'organisation » sont fermés par défaut.
 */
export const PERMISSIONS = {
  "accounts.manage": DIRECTION,
  /** Nommer, modifier ou révoquer un Super Admin : réservé aux Super Admins (sinon contournement possible). */
  "roles.grantSuperAdmin": ["super_admin"],
  "categories.view": EVERYONE,
  "nominees.view": EVERYONE,
  "evaluations.submit": VOTING_ROLES,
  "evaluations.viewOwn": VOTING_ROLES,
  "evaluations.reopen": DIRECTION,
  "recusals.manage": DIRECTION,
  "progress.viewGlobal": ["super_admin", "admin", ...PRESIDENT_ROLES],
  "progress.viewAggregated": EVERYONE,
  "presence.view": EVERYONE,
  "chat.use": EVERYONE,
  /** Vider le chat (tous les messages) : Super Admin uniquement. */
  "chat.clear": ["super_admin"],
  /** Modifier les informations d'une nominée, retirer ou rétablir une nomination : Super Admins et présidentes. */
  "nominations.manage": DIRECTION,
  "campaign.manage": DIRECTION,
  "audit.view": DIRECTION,
  "results.view": DIRECTION,
  /** Tendances provisoires de toutes les catégories pendant le vote (les jurés : seulement leurs catégories terminées). */
  "trends.viewAll": DIRECTION,
  /** Ouvrir ou fermer, membre par membre, les tendances et leur export Excel. */
  "trends.manageAccess": ["super_admin"],
  /** Voir les évaluations manquantes de chaque juré et les relancer : Super Admin uniquement. */
  "jury.remind": ["super_admin"],
  /** Liste des membres du jury ayant terminé toutes leurs évaluations : Super Admins et présidentes. */
  "jury.viewCompleted": DIRECTION,
  /** Consulter les notes de chaque membre du jury, à tout moment, pour en vérifier la pertinence : Super Admin uniquement. */
  "votes.viewIndividual": ["super_admin"],
  /** Valider ou refuser les justifications « mêmes notes à toutes les nominées » : Super Admins et présidentes. */
  "justifications.review": DIRECTION,
  /** Effacer toutes les évaluations (phase de test) : Super Admin uniquement. */
  "votes.reset": ["super_admin"],
} as const satisfies Record<string, readonly UserRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: UserRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly UserRole[]).includes(role);
}

export function isVotingRole(role: UserRole): boolean {
  return (VOTING_ROLES as readonly UserRole[]).includes(role);
}

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: "Super Admin",
  admin: "Administrateur",
  juror: "Membre du jury",
  jury_president: "Présidente du jury",
  jury_honorary_president: "Présidente honoraire du jury",
};

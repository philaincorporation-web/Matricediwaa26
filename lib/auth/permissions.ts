import type { UserRole } from "@/lib/db/schema";

/**
 * Matrice des autorisations (cahier des charges §4.4) — source unique.
 * Les cas « selon décision de l'organisation » sont fermés par défaut.
 */
export const PERMISSIONS = {
  "accounts.manage": ["super_admin"],
  "roles.grantSuperAdmin": ["super_admin"],
  "categories.view": ["super_admin", "admin", "juror"],
  "nominees.view": ["super_admin", "admin", "juror"],
  "evaluations.submit": ["juror"],
  "evaluations.viewOwn": ["juror"],
  "progress.viewGlobal": ["super_admin", "admin"],
  "progress.viewAggregated": ["super_admin", "admin", "juror"],
  "presence.view": ["super_admin", "admin", "juror"],
  "chat.use": ["super_admin", "admin", "juror"],
  "campaign.manage": ["super_admin"],
  "audit.view": ["super_admin"],
  "results.view": ["super_admin"],
} as const satisfies Record<string, readonly UserRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: UserRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly UserRole[]).includes(role);
}

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: "Super Admin",
  admin: "Administrateur",
  juror: "Membre du jury",
};

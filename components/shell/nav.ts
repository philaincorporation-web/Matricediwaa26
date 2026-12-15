import type { Permission } from "@/lib/auth/permissions";

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  /** Permission requise pour afficher l'entrée (la page la revérifie côté serveur). */
  permission?: Permission;
  /** Rubrique prévue mais pas encore livrée. */
  soon?: boolean;
};

export type IconName =
  | "home"
  | "grid"
  | "list"
  | "matrix"
  | "bell"
  | "chat"
  | "user"
  | "users"
  | "chart"
  | "log"
  | "settings"
  | "trophy"
  | "ballot"
  | "shield";

export const NAV_SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: "Jury",
    items: [
      { href: "/tableau-de-bord", label: "Vue d'ensemble", icon: "home" },
      { href: "/categories", label: "Catégories", icon: "grid", permission: "categories.view" },
      { href: "/criteres", label: "Critères et matrice", icon: "matrix" },
      { href: "/notifications", label: "Notifications", icon: "bell" },
      { href: "/chat", label: "Chat du jury", icon: "chat", permission: "chat.use" },
      { href: "/resultats", label: "Résultats", icon: "trophy", permission: "categories.view" },
    ],
  },
  {
    title: "Organisation",
    items: [
      { href: "/admin/membres", label: "Membres et comptes", icon: "users", permission: "accounts.manage" },
      { href: "/admin/suivi", label: "Suivi des évaluations", icon: "chart", permission: "progress.viewGlobal" },
      { href: "/admin/votes", label: "Votes du jury", icon: "list", permission: "votes.viewIndividual" },
      { href: "/admin/justifications", label: "Justifications", icon: "shield", permission: "justifications.review" },
      { href: "/admin/depouillement", label: "Dépouillement", icon: "ballot", permission: "results.view" },
      { href: "/admin/journal", label: "Journal d'activité", icon: "log", permission: "audit.view" },
      { href: "/admin/campagne", label: "Paramètres de campagne", icon: "settings", permission: "campaign.manage" },
    ],
  },
];

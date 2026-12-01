"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { logout } from "@/app/actions/auth";
import { PushEndpointField } from "@/components/push-endpoint-field";
import { Avatar } from "@/components/avatar";
import { usePresence } from "@/components/presence";
import { Logo } from "@/components/logo";
import { Icon } from "./icon";
import type { NavItem } from "./nav";

export type SidebarUser = { name: string; roleLabel: string; avatarUrl: string | null };

export function Sidebar({
  sections,
  user,
  badges = {},
}: {
  sections: { title: string; items: NavItem[] }[];
  user: SidebarUser;
  badges?: Record<string, number>;
}) {
  const pathname = usePathname();
  const { unread } = usePresence();
  // Deux sources : le rendu serveur (après chaque action) et le signal de présence (toutes les 30 s).
  // On affiche la plus récente, pour qu'un « tout marquer comme lu » ne soit pas contredit par un signal plus ancien.
  // Un nouveau rendu serveur l'emporte sur tous les signaux reçus avant lui.
  const [server, setServer] = useState({ badges, afterBeat: unread?.at ?? 0 });
  if (server.badges !== badges) setServer({ badges, afterBeat: unread?.at ?? 0 });
  const liveBadges: Record<string, number> =
    unread && unread.at > server.afterBeat ? { ...badges, "/notifications": unread.notifications, "/chat": unread.chat } : badges;
  // Le tiroir mobile est lié à la page où il a été ouvert : il se ferme seul après navigation.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;
  const setOpen = (value: boolean) => setOpenedOn(value ? pathname : null);

  return (
    <>
      {/* Barre mobile */}
      <div className="sticky top-0 z-30 flex items-center justify-between bg-night px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:hidden">
        <Logo width={92} />
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-full p-2 text-white hover:bg-white/10"
          aria-label="Ouvrir le menu"
          aria-expanded={open}
          aria-controls="sidebar"
        >
          <svg viewBox="0 0 24 24" className="size-6" stroke="currentColor" strokeWidth={2} fill="none" aria-hidden>
            <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {open && (
        <button
          type="button"
          aria-label="Fermer le menu"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-night/50 lg:hidden"
        />
      )}

      <aside
        id="sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col bg-night p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] text-white transition-transform lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="px-3 pb-6 pt-3">
          <Logo width={132} />
          <p className="mt-3 text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-gold">
            Espace jury · 2026
          </p>
        </div>

        <nav aria-label="Navigation principale" className="flex-1 space-y-6 overflow-y-auto">
          {sections.map((section) => (
            <div key={section.title}>
              <p className="px-3 pb-2 text-[0.6875rem] font-semibold uppercase tracking-wider text-white/45">
                {section.title}
              </p>
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  if (item.soon) {
                    return (
                      <li key={item.href}>
                        <span className="flex items-center gap-3 rounded-full px-3 py-2 text-sm text-white/40">
                          <Icon name={item.icon} />
                          {item.label}
                          <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[0.625rem] font-semibold">
                            Bientôt
                          </span>
                        </span>
                      </li>
                    );
                  }
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={`flex items-center gap-3 rounded-full px-3 py-2 text-sm font-medium transition-colors ${
                          active ? "bg-gold text-ink" : "text-white/80 hover:bg-white/10 hover:text-white"
                        }`}
                      >
                        <Icon name={item.icon} />
                        {item.label}
                        {(liveBadges[item.href] ?? 0) > 0 && (
                          <span
                            className={`ml-auto min-w-5 rounded-full px-1.5 text-center text-[0.6875rem] font-bold tabular-nums ${
                              active ? "bg-ink text-gold" : "bg-gold text-ink"
                            }`}
                          >
                            {liveBadges[item.href] > 99 ? "99+" : liveBadges[item.href]}
                            <span className="sr-only"> non lues</span>
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="mt-4 rounded-2xl bg-white/5 p-3">
          <Link href="/profil" className="flex items-center gap-3 rounded-xl p-1 hover:bg-white/5">
            <Avatar name={user.name} src={user.avatarUrl} size={36} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{user.name}</span>
              <span className="block truncate text-xs text-white/60">{user.roleLabel}</span>
            </span>
          </Link>
          <form action={logout} className="mt-2">
            <PushEndpointField />
            <button type="submit" className="w-full rounded-full px-3 py-2 text-left text-xs font-semibold text-white/70 hover:bg-white/10 hover:text-white">
              Se déconnecter
            </button>
          </form>
        </div>
      </aside>
    </>
  );
}

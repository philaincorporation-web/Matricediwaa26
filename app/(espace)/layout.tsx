import { Suspense } from "react";
import { PresenceBar, PresenceProvider } from "@/components/presence";
import { InstallBanner } from "@/components/install-banner";
import { PushSync } from "@/components/pwa";
import { NAV_SECTIONS } from "@/components/shell/nav";
import { Sidebar } from "@/components/shell/sidebar";
import { can, ROLE_LABELS } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { unreadChatCount } from "@/lib/chat-service";
import { db } from "@/lib/db";
import { unreadCount } from "@/lib/notification-service";

export default function EspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <PresenceProvider>
      <div className="lg:grid lg:grid-cols-[18rem_1fr]">
        {/* La session est lue derrière une frontière Suspense : le reste de la page n'attend pas. */}
        <Suspense fallback={<SidebarSkeleton />}>
          <SidebarForUser />
        </Suspense>
        <main className="min-w-0 px-4 py-6 sm:px-8 lg:px-10 lg:py-8">
          <div className="mb-6 flex justify-end">
            <PresenceBar />
          </div>
          <InstallBanner />
          {children}
        </main>
        <PushSync />
      </div>
    </PresenceProvider>
  );
}

async function SidebarForUser() {
  const user = await requireUser();
  // Les compteurs sont secondaires : une panne ne doit jamais empêcher l'affichage de l'espace.
  const [unread, unreadChat] = await Promise.all([
    badgeCount("notifications", () => unreadCount(db, user)),
    badgeCount("chat", () => unreadChatCount(db, user)),
  ]);
  const sections = NAV_SECTIONS.map((s) => ({
    ...s,
    items: s.items.filter((i) => !i.permission || can(user.role, i.permission)),
  })).filter((s) => s.items.length > 0);

  return (
    <Sidebar
      sections={sections}
      badges={{ "/notifications": unread, "/chat": unreadChat }}
      user={{ name: user.name, roleLabel: ROLE_LABELS[user.role], avatarUrl: user.avatarUrl }}
    />
  );
}

async function badgeCount(name: string, load: () => Promise<number>): Promise<number> {
  try {
    return await load();
  } catch (error) {
    console.error(`[barre latérale] compteur « ${name} » indisponible`, error);
    return 0;
  }
}

function SidebarSkeleton() {
  return <aside aria-hidden className="hidden h-dvh bg-night lg:block" />;
}

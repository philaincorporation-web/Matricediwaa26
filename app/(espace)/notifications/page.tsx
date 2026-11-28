import type { Metadata } from "next";
import { Suspense } from "react";
import { NotificationList } from "@/components/notification-list";
import { EmptyState, PageHeader, SkeletonBlock } from "@/components/page-header";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listNotifications } from "@/lib/notification-service";
import { markAllReadAction } from "./actions";

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsPage() {
  return (
    <Suspense fallback={<SkeletonBlock className="h-96 max-w-3xl" />}>
      <Notifications />
    </Suspense>
  );
}

async function Notifications() {
  const user = await requireUser();
  const items = await listNotifications(db, user, 100);
  const unread = items.filter((n) => !n.read).length;

  return (
    <>
      <PageHeader
        eyebrow="Activité"
        title="Notifications"
        description={unread > 0 ? `${unread} non lue${unread > 1 ? "s" : ""}.` : "Tout est lu."}
        actions={
          unread > 0 && (
            <form action={markAllReadAction}>
              <button type="submit" className="btn btn-ghost">
                Tout marquer comme lu
              </button>
            </form>
          )
        }
      />
      {items.length === 0 ? (
        <EmptyState title="Aucune notification pour le moment.">
          Vous serez prévenu(e) ici des soumissions, des affectations et de l&apos;avancement des catégories.
        </EmptyState>
      ) : (
        <section className="card max-w-3xl overflow-hidden">
          <NotificationList items={items} />
        </section>
      )}
    </>
  );
}

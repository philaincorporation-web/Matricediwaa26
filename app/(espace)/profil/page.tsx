import type { Metadata } from "next";
import { Suspense } from "react";
import { logout } from "@/app/actions/auth";
import { PushEndpointField } from "@/components/push-endpoint-field";
import { Avatar } from "@/components/avatar";
import { PageHeader, SkeletonBlock } from "@/components/page-header";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { InstallApp, PushSettings } from "@/components/pwa";
import { vapidPublicKey } from "@/lib/push";
import { AvatarUploader } from "./avatar-uploader";

export const metadata: Metadata = { title: "Mon profil" };

export default function ProfilePage() {
  return (
    <>
      <PageHeader eyebrow="Compte" title="Mon profil" />
      <Suspense fallback={<SkeletonBlock className="h-56 max-w-xl" />}>
        <Profile />
      </Suspense>
    </>
  );
}

async function Profile() {
  const user = await requireUser();
  return (
    <section className="card max-w-xl p-6">
      <div className="flex items-center gap-4">
        <Avatar name={user.name} src={user.avatarUrl} size={64} />
        <div>
          <p className="text-lg font-bold">{user.name}</p>
          <p className="text-sm text-muted">{user.email}</p>
          <span className="pill mt-2 bg-champagne text-gold-ink">{ROLE_LABELS[user.role]}</span>
        </div>
      </div>
      <div className="mt-6 border-t border-line pt-6">
        <p className="mb-1 text-sm font-semibold">Photo de profil</p>
        <p className="mb-4 text-xs text-muted">
          Les autres membres la voient dans le chat et dans la liste des personnes en ligne.
        </p>
        <AvatarUploader name={user.name} avatarUrl={user.avatarUrl} />
      </div>
      <div className="mt-6 border-t border-line pt-6">
        <p className="mb-1 text-sm font-semibold">Application sur l&apos;écran d&apos;accueil</p>
        <p className="mb-4 text-xs text-muted">
          Ajoutez l&apos;espace jury à votre écran d&apos;accueil pour l&apos;ouvrir comme une application. Vos notes ne sont
          jamais stockées sur le téléphone.
        </p>
        <InstallApp />
      </div>
      <div className="mt-6 border-t border-line pt-6">
        <p className="mb-1 text-sm font-semibold">Notifications sur cet appareil</p>
        <p className="mb-4 text-xs text-muted">
          Recevez les nouvelles du jury (votes, catégories terminées…) même quand l&apos;application est fermée. À activer
          sur chaque appareil.
        </p>
        <PushSettings vapidPublicKey={vapidPublicKey()} />
      </div>
      <form action={logout} className="mt-6">
        <PushEndpointField />
        <button type="submit" className="btn btn-ghost">
          Se déconnecter
        </button>
      </form>
    </section>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader, SkeletonBlock } from "@/components/page-header";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { GENERAL_ROOM_NAME, MESSAGE_MAX } from "@/lib/chat-service";
import { ChatRoom } from "./chat-room";

export const metadata: Metadata = { title: "Chat du jury" };

export default function ChatPage() {
  return (
    <Suspense fallback={<SkeletonBlock className="h-[70dvh]" />}>
      <Chat />
    </Suspense>
  );
}

async function Chat() {
  const user = await requireUser();
  if (!can(user.role, "chat.use")) return <AccessDenied />;
  return (
    <>
      <PageHeader
        eyebrow="Collaboration"
        title="Chat du jury"
        description={`${GENERAL_ROOM_NAME} · espace commun au jury et à l'organisation. Questions, anomalies, recommandations : jamais de notes.`}
      />
      <ChatRoom messageMax={MESSAGE_MAX} />
    </>
  );
}

import type { Metadata } from "next";
import { Suspense } from "react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader, SkeletonBlock } from "@/components/page-header";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { MESSAGE_MAX } from "@/lib/chat-service";
import { ChatRoom } from "./chat-room";
import { ClearChat } from "./clear-chat";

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
        description="Pour échanger entre membres du jury et avec l'organisation. Une seule règle : on n'y parle pas des notes."
        actions={can(user.role, "chat.clear") ? <ClearChat /> : undefined}
      />
      <ChatRoom messageMax={MESSAGE_MAX} />
    </>
  );
}

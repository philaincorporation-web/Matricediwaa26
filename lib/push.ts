import "server-only";
import { after } from "next/server";
import { sendNotification } from "web-push";
import { db } from "@/lib/db";
import { dispatchPendingPush, type PushSender } from "@/lib/push-service";

/** Identité de l'expéditeur demandée par les services push (Safari refuse localhost). */
const VAPID_SUBJECT = "https://matricediwaa26.vercel.app";

export function vapidPublicKey() {
  return process.env.VAPID_PUBLIC_KEY?.trim() || null;
}

/** Expéditeur réel ; null si les clés VAPID ne sont pas configurées (les notifications restent dans l'application). */
function webPushSender(): PushSender | null {
  const publicKey = vapidPublicKey();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  return async (target, payload) => {
    const res = await sendNotification(target, JSON.stringify(payload), {
      vapidDetails: { subject: VAPID_SUBJECT, publicKey, privateKey },
      // Une notification de vote n'a plus d'intérêt au-delà de quelques heures.
      TTL: 6 * 60 * 60,
      urgency: "high",
      timeout: 10_000,
    });
    return { statusCode: res.statusCode };
  };
}

/**
 * Envoie les notifications en attente une fois la réponse partie : l'action de l'utilisateur
 * (un vote, une réouverture…) n'est jamais ralentie ni mise en échec par un service push.
 */
export function schedulePushDispatch() {
  after(async () => {
    try {
      await dispatchPendingPush(db, webPushSender());
    } catch (error) {
      console.error("[push] envoi impossible", error);
    }
  });
}

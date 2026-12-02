import { openNotificationAction } from "@/app/(espace)/notifications/actions";
import type { NotificationItem } from "@/lib/notification-service";

const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Libreville",
});

const TONE: Record<string, string> = {
  "evaluation.submitted": "bg-success",
  "category.completed": "bg-gold",
  "evaluation.reopened": "bg-danger",
  "jury.recusal_declared": "bg-faint",
  "jury.recusal_lifted": "bg-faint",
  "jury.assigned": "bg-petrol",
  "nomination.added": "bg-gold",
  "evaluation.cast": "bg-gold-soft",
  "votes.reset": "bg-danger",
  "comment.posted": "bg-petrol",
  "comment.reply": "bg-petrol",
  "evaluation.reminder": "bg-gold",
  "voting.reopened": "bg-success",
};

export function NotificationList({ items, compact }: { items: NotificationItem[]; compact?: boolean }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((n) => (
        <li key={n.id}>
          <form action={openNotificationAction}>
            <input type="hidden" name="id" value={n.id} />
            <button
              type="submit"
              className={`flex w-full items-start gap-3 text-left transition-colors hover:bg-ground ${compact ? "px-1 py-3" : "px-6 py-4"}`}
            >
              <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full ${n.read ? "bg-sand" : (TONE[n.type] ?? "bg-gold")}`} />
              <span className="min-w-0 flex-1">
                <span className={`block text-sm ${n.read ? "text-muted" : "font-semibold"}`}>{n.title}</span>
                {n.body && !compact && <span className="mt-0.5 block text-sm text-muted">{n.body}</span>}
                <span className="mt-0.5 block text-xs text-muted">
                  {dateFormat.format(n.createdAt)}
                  {!n.read && <span className="sr-only"> · non lue</span>}
                </span>
              </span>
              {n.href && (
                <span aria-hidden className="text-sm text-muted">
                  →
                </span>
              )}
            </button>
          </form>
        </li>
      ))}
    </ul>
  );
}

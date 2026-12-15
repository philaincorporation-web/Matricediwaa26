import { GAP_ALERT } from "@/lib/juror-votes-service";
import { formatPoints } from "@/lib/scoring/compute";

/** Écart avec la moyenne des autres jurés, signé, en rouge au-delà du seuil. */
export function Gap({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted">—</span>;
  const strong = Math.abs(value) >= GAP_ALERT;
  return (
    <span className={`tabular-nums ${strong ? "font-bold text-danger" : ""}`}>
      {value > 0 ? "+" : value < 0 ? "−" : ""}
      {formatPoints(Math.abs(value))}
    </span>
  );
}

/**
 * Visualisations « en points » : chaque point est une unité réelle (une nomination,
 * une catégorie…), jamais une valeur décorative.
 */

type Tone = "gold" | "ink" | "success";

const FILL: Record<Tone, string> = {
  gold: "bg-gold",
  ink: "bg-ink",
  success: "bg-success",
};

/** Rangée de points : `filled` sur `total`, avec une étape intermédiaire optionnelle (brouillons). */
export function DotRow({
  total,
  filled,
  partial = 0,
  tone = "gold",
  label,
  size = "md",
}: {
  total: number;
  filled: number;
  partial?: number;
  tone?: Tone;
  label: string;
  size?: "sm" | "md";
}) {
  const dot = size === "sm" ? "size-1.5" : "size-2.5";
  return (
    <div role="img" aria-label={label} className="flex flex-wrap gap-1">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={`${dot} rounded-full ${
            i < filled ? FILL[tone] : i < filled + partial ? "bg-gold-soft" : "bg-sand"
          }`}
        />
      ))}
    </div>
  );
}

/** Anneau de points : un point par unité, les `filled` premiers en or. */
export function DotRing({
  total,
  filled,
  size = 168,
  label,
  children,
}: {
  total: number;
  filled: number;
  size?: number;
  label: string;
  children?: React.ReactNode;
}) {
  const r = size / 2 - 10;
  const c = size / 2;
  const dotR = Math.max(3, Math.min(7, (Math.PI * r) / Math.max(total, 1) / 2.2));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label}>
        {Array.from({ length: total }, (_, i) => {
          const a = (i / Math.max(total, 1)) * Math.PI * 2 - Math.PI / 2;
          return (
            <circle
              key={i}
              cx={c + r * Math.cos(a)}
              cy={c + r * Math.sin(a)}
              r={dotR}
              className={i < filled ? "fill-gold" : "fill-sand"}
            />
          );
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function Avatar({
  name,
  src,
  size = 36,
  ring,
  color,
}: {
  name: string;
  src?: string | null;
  size?: number;
  ring?: boolean;
  /** Photo en couleur (nominées) ; les avatars des membres restent en niveaux de gris. */
  color?: boolean;
}) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.36) };
  const ringClass = ring ? "ring-2 ring-card" : "";
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- source externe ou Blob, dimensions connues
    return <img src={src} alt="" style={style} className={`rounded-full object-cover ${color ? "" : "grayscale"} ${ringClass}`} />;
  }
  return (
    <span
      aria-hidden
      style={style}
      className={`grid shrink-0 place-items-center rounded-full bg-champagne font-bold text-gold-ink ${ringClass}`}
    >
      {initials(name)}
    </span>
  );
}

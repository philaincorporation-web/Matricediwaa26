/**
 * Gabarit des affiches officielles DIWAA 2026 (carrées) : position du cadre photo, en proportion du côté.
 * Partagé par l'import depuis le site et par l'envoi manuel d'une affiche.
 */
export const PHOTO_FRAME = { left: 0.118, top: 0.445, size: 0.281 };

/** Origine enregistrée pour une affiche envoyée à la main : l'import depuis le site ne la remplace jamais. */
export const MANUAL_POSTER_SOURCE = "manuel";

/** Limites (identiques aux contraintes de la base). */
export const POSTER_MAX_BYTES = 1_500_000;
export const THUMB_MAX_BYTES = 100_000;

/**
 * Zone carrée de l'image à montrer dans la pastille : le cadre photo pour une affiche officielle (carrée),
 * sinon un carré centré, pris vers le haut de l'image (où se trouve d'ordinaire le visage).
 */
export function thumbnailCrop(width: number, height: number) {
  const side = Math.min(width, height);
  if (Math.abs(width - height) / Math.max(width, height) < 0.02) {
    return {
      left: Math.round(side * PHOTO_FRAME.left),
      top: Math.round(side * PHOTO_FRAME.top),
      size: Math.round(side * PHOTO_FRAME.size),
    };
  }
  return { left: Math.round((width - side) / 2), top: Math.round((height - side) * 0.15), size: side };
}

import "server-only";
import { headers } from "next/headers";

/**
 * Adresse publique du site, pour les liens envoyés (activation, mot de passe, relances).
 * En ligne, jamais tirée des en-têtes de la requête : APP_URL, sinon l'adresse fixée par Vercel, sinon refus.
 */
export async function appOrigin() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.NODE_ENV === "production") {
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    if (vercel) return `https://${vercel}`;
    throw new Error("Adresse du site non configurée (APP_URL).");
  }
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

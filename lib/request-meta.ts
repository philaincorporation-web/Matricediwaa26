import "server-only";
import { headers } from "next/headers";
import { isIP } from "node:net";

export async function getRequestMeta() {
  const h = await headers();
  // Adresse posée par Vercel en priorité (le navigateur ne peut pas la choisir), puis les en-têtes classiques.
  const forwarded =
    h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded && isIP(forwarded) ? forwarded : null;
  return { ip, userAgent: h.get("user-agent")?.slice(0, 400) ?? null };
}

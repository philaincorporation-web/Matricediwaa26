import "server-only";
import { headers } from "next/headers";
import { isIP } from "node:net";

export async function getRequestMeta() {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip");
  const ip = forwarded && isIP(forwarded) ? forwarded : null;
  return { ip, userAgent: h.get("user-agent")?.slice(0, 400) ?? null };
}

import type { MetadataRoute } from "next";

/** Manifeste de l'application installable (écran d'accueil, plein écran). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Espace jury · DIWAA 2026",
    short_name: "Jury DIWAA",
    description: "Espace de notation du jury des DIGIEWOMEN Awards Africa 2026.",
    lang: "fr",
    dir: "ltr",
    start_url: "/tableau-de-bord",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#072e30",
    theme_color: "#072e30",
    categories: ["productivity"],
    icons: [
      { src: "/pwa/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Catégories", url: "/categories", icons: [{ src: "/pwa/icon-192.png", sizes: "192x192" }] },
      { name: "Notifications", url: "/notifications", icons: [{ src: "/pwa/icon-192.png", sizes: "192x192" }] },
    ],
  };
}

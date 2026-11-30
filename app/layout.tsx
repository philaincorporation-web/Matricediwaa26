import type { Metadata, Viewport } from "next";
import { Montserrat } from "next/font/google";
import "./globals.css";
import { ServiceWorkerRegistrar } from "@/components/pwa";

const montserrat = Montserrat({
  variable: "--font-montserrat",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Espace jury · DIWAA 2026",
    template: "%s · Jury DIWAA 2026",
  },
  description: "Espace de notation du jury des DIGIEWOMEN Awards Africa 2026.",
  robots: { index: false, follow: false },
  applicationName: "Jury DIWAA",
  // iPhone / iPad : ouverture plein écran depuis l'écran d'accueil.
  appleWebApp: { capable: true, title: "Jury DIWAA", statusBarStyle: "black-translucent" },
  icons: { apple: "/pwa/apple-touch-icon.png" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#072e30",
  // Le contenu passe sous l'encoche de l'iPhone en mode plein écran (marges gérées par safe-area).
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${montserrat.variable} h-full antialiased`}>
      <body className="page-ground min-h-full">
        {children}
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}

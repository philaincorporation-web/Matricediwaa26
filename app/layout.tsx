import type { Metadata, Viewport } from "next";
import { Montserrat } from "next/font/google";
import "./globals.css";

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
};

export const viewport: Viewport = {
  themeColor: "#072e30",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="fr" className={`${montserrat.variable} h-full antialiased`}>
      <body className="dot-field min-h-full">{children}</body>
    </html>
  );
}

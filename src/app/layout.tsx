import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { NavBar } from "@/components/NavBar";
import { NavProgress } from "@/components/NavProgress";
import "./globals.css";

const inter = Inter({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/**
 * Mode nuit : choisi dans la barre du haut (« auto » suit le réglage de l'ordinateur, sinon « dark » ou « light »), posé sur <html>
 * avant le premier affichage (pas de flash blanc) et suivi en direct quand l'ordinateur change de mode.
 */
const THEME_SCRIPT = `(function(){try{var d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: dark)");function a(){var t=localStorage.getItem("theme");d.dataset.theme=t==="dark"||(t!=="light"&&m.matches)?"dark":"light";}a();m.addEventListener("change",a);window.addEventListener("storage",a);}catch(e){}})();`;

export const metadata: Metadata = {
  title: "Parcel CRM",
  description: "CRM de prospection pour Parcel",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="fr"
      className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
      // Le mode (clair / nuit) est posé avant l'affichage par le script ci-dessous.
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <NavBar />
        <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-8">
          {children}
        </main>
      </body>
    </html>
  );
}

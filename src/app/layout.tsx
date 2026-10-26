import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { NavBar } from "@/components/NavBar";
import { NavProgress } from "@/components/NavProgress";
import { CloseOnSave } from "@/components/CloseOnSave";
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
 * Mode nuit (verre fumé, halo bleu Parcel) par défaut ; mode jour ou « auto » (suit le réglage de l'ordinateur) choisis dans la barre. Posé sur <html>
 * avant le premier affichage (pas de flash) et suivi en direct quand l'ordinateur change de mode.
 */
const THEME_SCRIPT = `(function(){try{var d=document.documentElement,m=window.matchMedia("(prefers-color-scheme: dark)");function a(){var t=localStorage.getItem("theme");d.dataset.theme=t==="light"||(t==="auto"&&!m.matches)?"light":"dark";}a();m.addEventListener("change",a);window.addEventListener("storage",a);}catch(e){}})();`;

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
      <body className="min-h-full bg-background text-foreground">
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <CloseOnSave />
        {/* Cadre « verre fumé » : barre d'icônes flottante à gauche, grand panneau en verre avec la barre d'outils et la page (globals.css). */}
        <div className="app-shell max-md:pb-20">
          <div className="app-panel">
            <NavBar />
            <main className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 sm:py-6">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}

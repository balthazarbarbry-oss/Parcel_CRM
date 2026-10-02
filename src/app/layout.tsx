import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import { NavBar } from "@/components/NavBar";
import { NavProgress } from "@/components/NavProgress";
import { ReminderWatcher } from "@/components/ReminderWatcher";
import "./globals.css";

const inter = Inter({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Parcel CRM",
  description: "CRM de prospection pour Parcel",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="fr"
      className={`${inter.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-white text-slate-900">
        <Suspense fallback={null}>
          <NavProgress />
        </Suspense>
        <NavBar />
        <main className="flex-1 mx-auto w-full max-w-6xl px-6 py-8">
          {children}
        </main>
        <ReminderWatcher />
      </body>
    </html>
  );
}

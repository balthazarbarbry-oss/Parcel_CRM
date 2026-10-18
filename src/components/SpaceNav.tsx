"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Sous-navigation d'un espace (en haut de ses pages) : Ma journée (maintenant, toutes les tâches du jour) et Pilotage (semaine, tableau de bord,
 * cycle, P&L). Une seule entrée dans la barre du haut par espace, les pages de l'espace à un clic.
 */
const SPACES = {
  journee: (admin: boolean) => [
    { href: admin ? "/" : "/mon-suivi", label: "Maintenant" },
    { href: "/today", label: "Toutes les tâches du jour" },
  ],
  pilotage: (admin: boolean) => [
    { href: "/semaine", label: "Semaine" },
    { href: "/tableau-de-bord", label: "Tableau de bord" },
    { href: "/cycle", label: "Cycle de vente" },
    ...(admin ? [{ href: "/pnl", label: "P&L" }] : []),
  ],
};

export function SpaceNav({ space, admin = true }: { space: keyof typeof SPACES; admin?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label={space === "journee" ? "Ma journée" : "Pilotage"} className="-mb-1 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 text-sm" data-testid={`space-nav-${space}`}>
      {SPACES[space](admin).map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 font-semibold ${active ? "bg-blue-950 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

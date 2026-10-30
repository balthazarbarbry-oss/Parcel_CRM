"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LastCompaniesLink } from "@/components/CompaniesListMemory";

/**
 * Sous-navigation d'un espace (en haut de ses pages) : Ma journée (maintenant, toutes les tâches du jour), Listes (prospection, cycle de vente,
 * pipeline des entreprises) et Pilotage (Prospection : la semaine ; Tri : les fiches ; P&L). Une seule entrée dans la barre du haut par espace, les pages de l'espace à un clic.
 */
const SPACES = {
  journee: (admin: boolean) => [
    { href: admin ? "/" : "/mon-suivi", label: "Maintenant" },
    { href: "/today", label: "Toutes les tâches du jour" },
  ],
  listes: () => [
    { href: "/listes", label: "Prospection" },
    { href: "/cycle", label: "Cycle de vente" },
    { href: "/companies", label: "Pipeline" },
  ],
  pilotage: (admin: boolean) => [
    { href: "/semaine", label: "Prospection" },
    { href: "/tableau-de-bord", label: "Tri" },
    ...(admin ? [{ href: "/pnl", label: "P&L" }] : []),
  ],
};
const LABELS: Record<keyof typeof SPACES, string> = { journee: "Ma journée", listes: "Listes", pilotage: "Pilotage" };

export function SpaceNav({ space, admin = true }: { space: keyof typeof SPACES; admin?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label={LABELS[space]} className="-mb-1 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 text-sm" data-testid={`space-nav-${space}`}>
      {SPACES[space](admin).map((item) => {
        const active = item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const className = `shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 font-semibold ${active ? "bg-brand text-on-brand shadow-[0_6px_18px_-8px_var(--color-brand)]" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`;
        // Pipeline : la dernière liste d'entreprises consultée, avec ses filtres.
        return item.href === "/companies" ? (
          <LastCompaniesLink key={item.href} className={className} ariaCurrent={active}>
            {item.label}
          </LastCompaniesLink>
        ) : (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={className}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

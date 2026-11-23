"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LastCompaniesLink } from "@/components/CompaniesListMemory";

/**
 * Sous-navigation d'un espace (en haut de ses pages) : Listes (À prospecter, Pipeline en colonnes, Entreprises) et Pilotage
 * (Activité : la semaine ; Charge : ce qu'il y aura à faire chaque jour ; Marché : la prospection du marché par secteur ; Qualité des fiches ; Cycle de vente ; P&L). Une seule entrée dans la barre du haut par espace, les pages de l'espace à un clic.
 */
export const PIPELINE_HREF = "/companies?view=pipeline";

const SPACES = {
  listes: () => [
    { href: "/listes", label: "À prospecter" },
    { href: PIPELINE_HREF, label: "Pipeline" },
    { href: "/companies", label: "Entreprises" },
  ],
  pilotage: (admin: boolean) => [
    { href: "/semaine", label: "Activité" },
    { href: "/charge", label: "Charge" },
    { href: "/marche", label: "Marché" },
    { href: "/tableau-de-bord", label: "Qualité des fiches" },
    { href: "/cycle", label: "Cycle de vente" },
    ...(admin ? [{ href: "/pnl", label: "P&L" }] : []),
  ],
};
const LABELS: Record<keyof typeof SPACES, string> = { listes: "Listes", pilotage: "Pilotage" };

/** `current` : la page active quand l'adresse ne suffit pas (Pipeline et Liste sont toutes deux sur /companies). */
export function SpaceNav({ space, admin = true, current }: { space: keyof typeof SPACES; admin?: boolean; current?: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={LABELS[space]} className="-mb-1 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 text-sm" data-testid={`space-nav-${space}`}>
      {SPACES[space](admin).map((item) => {
        const active = current ? item.href === current : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const className = `shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 font-semibold ${active ? "bg-brand text-on-brand shadow-[0_6px_18px_-8px_var(--color-brand)]" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`;
        // Liste : la dernière liste d'entreprises consultée, avec ses filtres.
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

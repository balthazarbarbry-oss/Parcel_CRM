"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, ClipboardList, Layers, PhoneCall, Sun, Users } from "lucide-react";
import { LastCompaniesLink } from "@/components/CompaniesListMemory";

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

/** Onglets des espaces (Ma journée, Listes, Clients, Pilotage, Entreprises) : l'espace en cours est souligné ; `match` : ses pages. */
type Tab = { href: string; label: string; match?: string[]; badge?: number; title?: string };
export function NavTabs({ links }: { links: Tab[] }) {
  const pathname = usePathname();
  return (
    <>
      {links.map((link) => {
        const active = (link.match ?? [link.href.split("?")[0]]).some((m) => isActive(pathname, m));
        const className = `relative flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors ${
          active ? "bg-white/10 text-white" : "text-blue-100/80 hover:bg-white/10 hover:text-white"
        }`;
        const content = (
          <>
            {link.label}
            {!!link.badge && <span className="rounded-full bg-emerald-500 px-1.5 text-xs font-bold text-white">{link.badge}</span>}
            {active && <span aria-hidden className="absolute inset-x-3 bottom-1 h-0.5 rounded-full bg-white" />}
          </>
        );
        return link.href === "/companies" ? (
          <LastCompaniesLink key={link.href} className={className} ariaCurrent={active}>
            {content}
          </LastCompaniesLink>
        ) : (
          <Link key={link.label} href={link.href} title={link.title} className={className} aria-current={active ? "page" : undefined}>
            {content}
          </Link>
        );
      })}
    </>
  );
}

type Mode = { key: string; href: string; match: string; label: string; title?: string; badge?: number; className: string; badgeClass?: string };

const ICONS: Record<string, React.ReactNode> = {
  tri: <Layers aria-hidden className="h-4 w-4" />,
  prospecter: <PhoneCall aria-hidden className="h-4 w-4" />,
  clients: <Users aria-hidden className="h-4 w-4" />,
  today: <Sun aria-hidden className="h-4 w-4" />,
  calendar: <CalendarDays aria-hidden className="h-4 w-4" />,
  gestion: <ClipboardList aria-hidden className="h-4 w-4" />,
};

/** Modes de travail (Tri, Prospecter, Clients, Aujourd'hui) : chacun garde sa couleur ; celui où l'on est est entouré. */
export function NavModes({ modes }: { modes: Mode[] }) {
  const pathname = usePathname();
  return (
    <>
      {modes.map((m) => {
        const active = isActive(pathname, m.match);
        return (
          <Link
            key={m.key}
            href={m.href}
            title={m.title ?? m.label}
            aria-label={m.label}
            aria-current={active ? "page" : undefined}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-colors sm:h-9 sm:px-3 sm:text-sm ${m.className} ${
              active ? "ring-2 ring-white ring-offset-2 ring-offset-[#0a1029]" : ""
            }`}
          >
            {ICONS[m.key]}
            {/* Téléphone : l'icône seule, pour laisser la place aux onglets des pages sur la même ligne. */}
            <span className="hidden sm:inline">{m.label}</span>
            {!!m.badge && <span className={`ml-0.5 rounded-full px-1.5 text-xs font-bold ${m.badgeClass ?? "bg-emerald-400 text-emerald-950"}`}>{m.badge}</span>}
          </Link>
        );
      })}
    </>
  );
}

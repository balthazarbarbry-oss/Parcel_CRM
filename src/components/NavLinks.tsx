"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, ChartLine, ClipboardList, HeartHandshake, Layers, ListChecks, PhoneCall, Puzzle, Settings, Sun, Users } from "lucide-react";
import { GO } from "@/components/ShortcutsHelp";

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

const ICONS = {
  journee: Sun,
  listes: ListChecks,
  prospecter: PhoneCall,
  tri: Layers,
  clients: Users,
  relations: HeartHandshake,
  agenda: CalendarDays,
  pilotage: ChartLine,
  gestion: Settings,
  extension: Puzzle,
  admin: ClipboardList,
} as const;

/** Un espace de la barre d'icônes ; `match` : ses pages (l'espace est actif sur chacune). */
export type RailItem = { href: string; label: string; icon: keyof typeof ICONS; match?: string[]; badge?: number; title?: string };

/**
 * Barre d'icônes flottante (à gauche, en bas sur téléphone) : un rond par espace, l'espace en cours dans un rond plein (couleur d'accent),
 * son nom en bulle au survol ou au clavier (avec son raccourci « G » puis une lettre), une pastille quand il y a des réponses ou des relations à traiter.
 */
export function RailLinks({ items }: { items: RailItem[] }) {
  const pathname = usePathname();
  return (
    <>
      {items.map((item) => {
        const active = (item.match ?? [item.href.split("?")[0]]).some((m) => isActive(pathname, m));
        const Icon = ICONS[item.icon];
        const go = GO.find((g) => g.href === item.href)?.key;
        return (
          <Link
            key={item.label}
            href={item.href}
            title={item.title ?? item.label}
            aria-label={item.label}
            aria-current={active ? "page" : undefined}
            className={`group relative flex h-10 w-10 shrink-0 max-md:w-9 items-center justify-center rounded-full transition-[background-color,color,box-shadow] duration-300 ${
              active ? "rail-active" : "text-slate-500 hover:bg-slate-500/15 hover:text-slate-900"
            }`}
          >
            <Icon aria-hidden className="h-[18px] w-[18px]" />
            {!!item.badge && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-on-brand ring-2 ring-black/20">
                {item.badge}
              </span>
            )}
            {/* Nom de l'espace en bulle, qui glisse au survol (ordinateur seulement). */}
            <span className="pointer-events-none absolute left-full ml-3 hidden -translate-x-1 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white opacity-0 shadow-lg transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 md:block">
              {item.label}
              {go && <kbd className="ml-2 rounded bg-white/15 px-1 font-sans text-[10px] font-semibold text-white/70">G {go}</kbd>}
            </span>
          </Link>
        );
      })}
    </>
  );
}

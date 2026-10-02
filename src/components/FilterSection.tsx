"use client";

import { useMemo, useSyncExternalStore, type ReactNode } from "react";

const KEY = "crm-filter-sections";
const listeners = new Set<() => void>();
const read = () => {
  try {
    return window.localStorage.getItem(KEY) ?? "{}";
  } catch {
    return "{}";
  }
};
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", notify);
  };
};

/**
 * Bloc repliable du panneau de filtres : les plus utilisés sont ouverts, les autres repliés (le contenu reste dans la page).
 * Un bloc qui contient un filtre actif reste ouvert ; l'ouverture ou la fermeture choisie est gardée dans ce navigateur.
 */
export function FilterSection({
  id,
  title,
  defaultOpen = true,
  forceOpen = false,
  badge,
  children,
}: {
  id: string;
  title: string;
  defaultOpen?: boolean;
  /** Un filtre de ce bloc est actif : il reste ouvert. */
  forceOpen?: boolean;
  badge?: string | null;
  children: ReactNode;
}) {
  const raw = useSyncExternalStore(subscribe, read, () => "{}");
  const saved = useMemo<Record<string, boolean>>(() => {
    try {
      const v = JSON.parse(raw);
      return v && typeof v === "object" ? v : {};
    } catch {
      return {};
    }
  }, [raw]);
  const open = forceOpen || (saved[id] ?? defaultOpen);

  function toggle() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ ...saved, [id]: !open }));
    } catch {
      // Stockage indisponible : le bloc se replie quand même pour cette page seulement au prochain rendu.
    }
    listeners.forEach((l) => l());
  }

  return (
    <div className="flex flex-col gap-2.5">
      <button type="button" onClick={toggle} aria-expanded={open} aria-controls={`filter-${id}`} className="flex w-full items-center justify-between gap-2 text-left">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{title}</span>
        <span className="flex items-center gap-1.5">
          {badge && <span className="rounded-full bg-emerald-800 px-1.5 py-0.5 text-[10px] font-bold text-white">{badge}</span>}
          <svg viewBox="0 0 20 20" fill="currentColor" className={`h-4 w-4 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden>
            <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
          </svg>
        </span>
      </button>
      <div id={`filter-${id}`} hidden={!open} className="flex flex-col gap-2.5">
        {children}
      </div>
    </div>
  );
}

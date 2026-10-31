"use client";

import { SlidersHorizontal } from "lucide-react";
import { useSyncExternalStore } from "react";
import { btn } from "@/lib/ui";

const EVENT = "filters:toggle";
const read = () => document.documentElement.dataset.filters === "open";
const subscribe = (notify: () => void) => {
  window.addEventListener(EVENT, notify);
  return () => window.removeEventListener(EVENT, notify);
};

/** Ouvre ou referme le panneau de filtres (ordinateur) : fermé, la liste a toute la largeur. Le choix est gardé dans ce navigateur. */
export function FilterToggle({ count }: { count: number }) {
  const open = useSyncExternalStore(subscribe, read, () => false);
  return (
    <button
      type="button"
      aria-expanded={open}
      data-testid="filter-toggle"
      onClick={() => {
        const next = !read();
        if (next) document.documentElement.dataset.filters = "open";
        else delete document.documentElement.dataset.filters;
        try {
          if (next) localStorage.setItem("crm-filters", "open");
          else localStorage.removeItem("crm-filters");
        } catch {
          // Stockage indisponible : le choix vaut pour cette page.
        }
        window.dispatchEvent(new Event(EVENT));
      }}
      className={`${btn("secondary")} max-md:hidden ${open ? "ring-slate-900" : ""}`}
    >
      <SlidersHorizontal aria-hidden className="h-4 w-4" />
      Filtres
      {count > 0 && <span className="rounded-full bg-emerald-800 px-1.5 text-xs font-bold text-white">{count}</span>}
    </button>
  );
}

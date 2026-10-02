"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";

export type TabDef = { id: string; label: string; count?: number };

const subscribe = (notify: () => void) => {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
};
const hashNow = () => window.location.hash.slice(1);
const hashOnServer = () => "";

/**
 * Onglets d'une page : tout le contenu est déjà dans la page (rien à recharger, les formulaires gardent leur saisie), un seul onglet est affiché.
 * L'onglet ouvert est dans l'adresse (#contacts, #taches…) : un lien « #taches » ailleurs dans la page l'ouvre et y amène.
 */
export function Tabs({ tabs, panels, initial, label = "Sections de la fiche" }: { tabs: TabDef[]; panels: Record<string, ReactNode>; initial?: string; label?: string }) {
  const hash = useSyncExternalStore(subscribe, hashNow, hashOnServer);
  const active = tabs.some((t) => t.id === hash) ? hash : (initial ?? tabs[0].id);
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef(active);

  // Un lien « #taches » (ou la touche retour) change d'onglet depuis ailleurs dans la page : on ramène l'onglet à l'écran.
  useEffect(() => {
    if (shown.current === active) return;
    shown.current = active;
    const top = root.current?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight * 0.6) root.current?.scrollIntoView({ block: "start" });
  }, [active]);

  function choose(id: string) {
    // Pas d'entrée d'historique par onglet : on remplace l'adresse et on prévient la page.
    window.history.replaceState(null, "", `#${id}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }

  return (
    <div ref={root} className="scroll-mt-28">
      <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-black/10">
        {tabs.map((t) => {
          const on = t.id === active;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={on}
              aria-controls={t.id}
              onClick={() => choose(t.id)}
              className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
                on ? "border-blue-950 text-blue-950" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {t.label}
              {t.count != null && (
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${on ? "bg-blue-950 text-white" : "bg-slate-100 text-slate-600"}`}>{t.count}</span>
              )}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div key={t.id} id={t.id} role="tabpanel" aria-labelledby={`tab-${t.id}`} hidden={t.id !== active} className="pt-5 scroll-mt-32">
          {panels[t.id]}
        </div>
      ))}
    </div>
  );
}

"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";

export type TabDef = { id: string; label: string; count?: number; /** Rubrique du menu : les onglets s'y rangent dans l'ordre de leur rubrique. */ group: string };

const subscribe = (notify: () => void) => {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
};
const hashNow = () => window.location.hash.slice(1);
const hashOnServer = () => "";

/**
 * Sections d'une page, rangées par rubrique dans un menu à gauche (au-dessus sur téléphone) : tout tient à l'écran, rien à faire défiler de côté.
 * Tout le contenu est déjà dans la page (rien à recharger, les formulaires gardent leur saisie), une seule section est affichée.
 * La section ouverte est dans l'adresse (#modeles, #objectifs…) : un lien « #modeles » ailleurs dans la page l'ouvre et y amène.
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
    <div ref={root} className="grid scroll-mt-28 items-start gap-6 md:grid-cols-[13rem_minmax(0,1fr)]">
      <div role="tablist" aria-label={label} aria-orientation="vertical" className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-3 md:sticky md:top-[calc(var(--header-h,4rem)+1rem)]">
        {[...new Set(tabs.map((t) => t.group))].map((group) => (
          <div key={group} className="flex flex-col gap-1" data-testid="tab-group">
            <p className="px-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{group}</p>
            <div className="flex flex-wrap gap-1 md:flex-col">
              {tabs
                .filter((t) => t.group === group)
                .map((t) => {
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
                      className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-semibold transition-colors ${on ? "bg-brand text-on-brand" : "text-slate-700 hover:bg-slate-100"}`}
                    >
                      {t.label}
                      {t.count != null && <span className={`text-xs font-bold tabular-nums ${on ? "opacity-75" : "text-slate-400"}`}>{t.count}</span>}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
      <div className="min-w-0">
        {tabs.map((t) => (
          <div key={t.id} id={t.id} role="tabpanel" aria-labelledby={`tab-${t.id}`} hidden={t.id !== active} className="scroll-mt-32">
            {panels[t.id]}
          </div>
        ))}
      </div>
    </div>
  );
}

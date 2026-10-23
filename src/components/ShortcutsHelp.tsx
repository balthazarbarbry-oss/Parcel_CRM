"use client";

import { useEffect, useState } from "react";
import { Keyboard, X } from "lucide-react";

const isTyping = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
};

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: "Partout",
    keys: [
      ["⌘ K", "Rechercher une fiche, un contact, une page (et appeler, écrire depuis la recherche)"],
      ["?", "Afficher cette aide"],
    ],
  },
  {
    title: "Fiche entreprise",
    keys: [
      ["C · M · L · W", "Appel · mail · LinkedIn · WhatsApp (script et modèle déjà choisis)"],
      ["J", "J'ai fait… (noter une action faite hors du CRM)"],
      ["N", "Note rapide"],
      ["Échap", "Fermer le panneau"],
    ],
  },
  {
    title: "Prospecter et Clients (cockpit)",
    keys: [
      ["1 … 7", "Noter le résultat (Intéressé, Veut un mail, Pas de réponse…)"],
      ["C · M · L · W", "Appeler · écrire un mail · LinkedIn · WhatsApp"],
      ["G", "Démo + Google Meet"],
      ["S", "Passer (la fiche revient plus tard)"],
      ["D", "Reporter au surlendemain"],
      ["E · A", "Modifier le contact · ajouter un contact"],
      ["N", "Écrire une note"],
      ["Z", "Annuler la dernière action"],
      ["⌘ ↵ · Échap", "Valider · fermer"],
    ],
  },
];

/** Aide des raccourcis clavier (touche « ? ») : pour aller vite sans la souris. */
export function ShortcutsHelp() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "?" && !e.metaKey && !e.ctrlKey && !isTyping(e.target)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Raccourcis clavier (?)"
        aria-label="Raccourcis clavier"
        className="hidden h-9 w-9 items-center justify-center rounded-lg text-blue-100/80 hover:bg-white/10 hover:text-white md:flex"
      >
        <Keyboard aria-hidden className="h-5 w-5" />
      </button>
      {open && (
        <div className="use-theme fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-24" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Raccourcis clavier" className="w-full max-w-lg rounded-xl bg-white p-6 text-slate-900 shadow-2xl" data-testid="shortcuts-help">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Raccourcis clavier</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Fermer" className="rounded-md p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-5 w-5" />
              </button>
            </div>
            {GROUPS.map((g) => (
              <section key={g.title} className="mb-4 last:mb-0">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{g.title}</h3>
                <dl className="flex flex-col gap-1.5 text-sm">
                  {g.keys.map(([k, v]) => (
                    <div key={k} className="flex items-baseline gap-3">
                      <dt className="w-28 shrink-0">
                        <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-700">{k}</kbd>
                      </dt>
                      <dd className="text-slate-700">{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

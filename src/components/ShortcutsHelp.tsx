"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { X } from "lucide-react";

const isTyping = (el: EventTarget | null) => {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
};

/** Navigation au clavier : G puis une lettre, depuis n'importe quelle page. */
const GO: { key: string; href: string; label: string }[] = [
  { key: "J", href: "/", label: "Ma journée" },
  { key: "L", href: "/listes", label: "À prospecter" },
  { key: "E", href: "/companies", label: "Entreprises" },
  { key: "I", href: "/companies?view=pipeline", label: "Pipeline" },
  { key: "P", href: "/prospecter", label: "Prospecter" },
  { key: "T", href: "/tri", label: "Tri" },
  { key: "C", href: "/suivre", label: "Clients" },
  { key: "R", href: "/relations", label: "Relations" },
  { key: "A", href: "/calendar", label: "Agenda" },
  { key: "S", href: "/semaine", label: "Pilotage" },
  { key: "H", href: "/historique", label: "Historique" },
];

const GROUPS: { title: string; keys: [string, string][] }[] = [
  {
    title: "Partout",
    keys: [
      ["⌘ K", "Rechercher une fiche, un contact, une page (et appeler, écrire depuis la recherche)"],
      ["/", "Chercher dans la page (sinon, la recherche générale)"],
      ["?", "Afficher cette aide"],
    ],
  },
  { title: "Aller à (G puis la lettre)", keys: GO.map((g) => [`G ${g.key}`, g.label]) },
  {
    title: "Liste Entreprises",
    keys: [
      ["↑ ↓ · J K", "Se déplacer dans la liste"],
      ["Entrée", "Ouvrir l'aperçu de la fiche"],
      ["X", "Cocher la ligne"],
    ],
  },
  {
    title: "Aperçu d'une fiche",
    keys: [
      ["↑ ↓", "Fiche suivante, fiche précédente"],
      ["N", "Note rapide"],
      ["Entrée", "Ouvrir la fiche complète"],
      ["Échap", "Fermer"],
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
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [going, setGoing] = useState(false);
  useEffect(() => {
    let armed: ReturnType<typeof setTimeout> | undefined;
    const disarm = () => {
      clearTimeout(armed);
      armed = undefined;
      setGoing(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      if (armed) {
        const target = GO.find((g) => g.key === e.key.toUpperCase());
        disarm();
        if (!target) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        router.push(target.href);
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "/") {
        e.preventDefault();
        const search = document.querySelector<HTMLInputElement>("[data-page-search]");
        if (search) search.focus();
        else window.dispatchEvent(new Event("cmdk:open"));
      }
      // Dans le cockpit, G lance la démo ; une fenêtre ouverte garde ses touches.
      if (e.key.toLowerCase() === "g" && !new URLSearchParams(window.location.search).has("canal") && !document.querySelector('[role="dialog"], [role="alertdialog"]')) {
        setGoing(true);
        armed = setTimeout(disarm, 1500);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      clearTimeout(armed);
    };
  }, [router]);
  return (
    <>
      {going && (
        <p role="status" className="pointer-events-none fixed bottom-6 left-1/2 z-[55] max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full bg-brand px-4 py-2 text-xs font-semibold text-on-brand shadow-lg" data-testid="go-hint">
          Aller à : {GO.map((g) => `${g.key} ${g.label}`).join(" · ")}
        </p>
      )}
      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-24" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Raccourcis clavier" className="max-h-[80dvh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 text-slate-900 shadow-2xl" data-testid="shortcuts-help">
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

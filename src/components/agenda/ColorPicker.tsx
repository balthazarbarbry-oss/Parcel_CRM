"use client";

import { Check } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { saveAgendaColor } from "@/app/actions";
import { AGENDA_CATEGORIES, AGENDA_CATEGORY_LABELS, HUES, type AgendaCategory, type Hue } from "@/lib/agendaColors";
import { errorText } from "@/lib/format";
import { HUE_TONES } from "./agendaStyle";

const HUE_NAMES: Record<Hue, string> = {
  emerald: "Vert",
  teal: "Sarcelle",
  cyan: "Cyan",
  sky: "Ciel",
  blue: "Bleu",
  indigo: "Indigo",
  violet: "Violet",
  fuchsia: "Fuchsia",
  pink: "Rose",
  rose: "Framboise",
  amber: "Ambre",
  lime: "Citron vert",
};

/** Nuancier : une pastille par teinte, la choisie cochée. `fallback` : la couleur de la catégorie (« Couleur du type » quand rien n'est choisi). */
export function ColorSwatches({ value, fallback, onChange }: { value: Hue | null; fallback?: Hue | null; onChange: (hue: Hue | null) => void }) {
  const shown = value ?? fallback ?? null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Couleur">
      {HUES.map((h) => (
        <button
          key={h}
          type="button"
          role="radio"
          aria-checked={shown === h}
          aria-label={HUE_NAMES[h]}
          title={HUE_NAMES[h]}
          onClick={() => onChange(h === fallback ? null : h)}
          className={`flex h-6 w-6 items-center justify-center rounded-full text-white transition-transform hover:scale-110 ${HUE_TONES[h].dot} ${shown === h ? "ring-2 ring-slate-900 ring-offset-2 ring-offset-white" : ""}`}
        >
          {shown === h && <Check aria-hidden className="h-3.5 w-3.5" strokeWidth={3} />}
        </button>
      ))}
      {value && fallback && (
        <button type="button" onClick={() => onChange(null)} className="ml-1 text-xs font-medium text-slate-500 underline hover:text-slate-800">
          Couleur du type
        </button>
      )}
    </div>
  );
}

/**
 * Légende de l'agenda : les cinq catégories avec leur couleur ; un clic sur la pastille ouvre le nuancier pour en changer (pour toute l'équipe).
 */
export function CategoryLegend({ colors, canEdit }: { colors: Record<AgendaCategory, Hue>; canEdit: boolean }) {
  const [open, setOpen] = useState<AgendaCategory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const root = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <ul ref={root} className="flex flex-col gap-1" data-testid="category-legend">
      {AGENDA_CATEGORIES.map((c) => (
        <li key={c} className="relative">
          {canEdit ? (
            <button
              type="button"
              onClick={() => setOpen(open === c ? null : c)}
              aria-expanded={open === c}
              title="Changer la couleur"
              className={`-mx-1 flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-slate-100 ${pending ? "opacity-60" : ""}`}
            >
              <span className={`h-3 w-3 rounded-full ${HUE_TONES[colors[c]].dot}`} />
              {AGENDA_CATEGORY_LABELS[c]}
            </button>
          ) : (
            <span className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-full ${HUE_TONES[colors[c]].dot}`} />
              {AGENDA_CATEGORY_LABELS[c]}
            </span>
          )}
          {open === c && (
            <div className="absolute left-0 top-full z-30 mt-1 w-56 rounded-xl bg-white p-3 shadow-2xl ring-1 ring-black/10">
              <p className="mb-2 text-xs font-semibold text-slate-700">Couleur de « {AGENDA_CATEGORY_LABELS[c]} »</p>
              <ColorSwatches
                value={colors[c]}
                onChange={(hue) => {
                  if (!hue) return;
                  setError(null);
                  start(async () => {
                    try {
                      await saveAgendaColor(c, hue);
                      setOpen(null);
                    } catch (e) {
                      setError(errorText(e, "Couleur non enregistrée"));
                    }
                  });
                }}
              />
              <p className="mt-2 text-[11px] text-slate-500">Pour toute l&apos;équipe ; un événement coloré à la main garde sa couleur.</p>
            </div>
          )}
        </li>
      ))}
      {error && <li className="text-xs text-red-700">{error}</li>}
    </ul>
  );
}

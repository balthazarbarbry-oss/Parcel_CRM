"use client";

import { Children, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { sectionTitle } from "@/lib/ui";

/**
 * Fiche › Contacts : une carte à la fois (le décideur d'abord), les suivantes en glissant vers la droite ou avec les flèches.
 * Défilement natif (scroll-snap) : le doigt sur téléphone, le trackpad ou les flèches sur ordinateur.
 */
export function ContactSlider({ title, extra, children }: { title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  // Position relue une fois le défilement fini (pas pendant l'animation : un clic rapide repart de la bonne carte).
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const slides = Children.toArray(children);
  const go = (dir: number) => {
    const i = Math.min(slides.length - 1, Math.max(0, at + dir));
    setAt(i);
    track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: "smooth" });
  };
  const arrow = "flex h-7 w-7 items-center justify-center rounded-md text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50 disabled:opacity-30";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2">
        <h2 className={sectionTitle}>{title}</h2>
        <span className="ml-auto text-xs tabular-nums text-slate-500" data-testid="contact-position">
          {at + 1} / {slides.length}
        </span>
        <button type="button" onClick={() => go(-1)} disabled={at === 0} aria-label="Contact précédent" className={arrow}>
          <ChevronLeft aria-hidden className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => go(1)} disabled={at >= slides.length - 1} aria-label="Contact suivant" className={arrow}>
          <ChevronRight aria-hidden className="h-4 w-4" />
        </button>
      </div>
      {extra}
      <div
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget;
          clearTimeout(settle.current);
          settle.current = setTimeout(() => setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))), 120);
        }}
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]"
        data-testid="contact-slider"
      >
        {slides.map((s, i) => (
          <div key={i} className="w-full shrink-0 snap-start overflow-y-auto">
            {s}
          </div>
        ))}
      </div>
    </div>
  );
}

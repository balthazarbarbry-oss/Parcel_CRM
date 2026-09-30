"use client";

import { useEffect, useRef } from "react";
import { DATE_PRESETS, localDay, localTime } from "@/lib/dates";

const chipLight = "border-black/15 bg-white text-slate-700 hover:bg-slate-100";
const chipDark = "border-white/30 bg-white/10 text-white hover:bg-white/20";

/** Raccourcis « Aujourd'hui · Demain · Après-demain · La semaine prochaine » : la date est calculée au moment du clic. */
export function DatePresetChips({ onPick, dark = false, active }: { onPick: (day: string, key: string) => void; dark?: boolean; active?: string | null }) {
  return (
    <span className="flex flex-wrap gap-1">
      {DATE_PRESETS.map((p) => (
        <button
          key={p.key}
          type="button"
          onClick={() => onPick(p.day(), p.key)}
          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${active === p.key ? "border-slate-700 bg-slate-700 text-white" : dark ? chipDark : chipLight}`}
        >
          {p.label}
        </button>
      ))}
    </span>
  );
}

/**
 * Champ date d'un formulaire : sans valeur enregistrée, il prend la date du jour (ou aujourd'hui + `offsetDays`) au moment où le formulaire
 * s'affiche, dans le fuseau du navigateur. Avec `offsetDays={null}`, il reste vide (date facultative). Les raccourcis remplissent le champ.
 */
export function DateField({
  name,
  required,
  offsetDays = 0,
  defaultValue,
  className,
  dark = false,
  autoFocus,
  ariaLabel,
}: {
  name: string;
  required?: boolean;
  offsetDays?: number | null;
  defaultValue?: string;
  className?: string;
  dark?: boolean;
  autoFocus?: boolean;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.value && offsetDays !== null) el.value = localDay(offsetDays);
  }, [offsetDays]);

  return (
    <span className="flex flex-col gap-1.5">
      <input ref={ref} type="date" name={name} required={required} defaultValue={defaultValue} className={className} autoFocus={autoFocus} aria-label={ariaLabel} />
      <DatePresetChips
        dark={dark}
        onPick={(day) => {
          if (ref.current) ref.current.value = day;
        }}
      />
    </span>
  );
}

/** Champ heure : sans valeur enregistrée, l'heure actuelle du navigateur (ou `fallback`) au moment où le formulaire s'affiche. */
export function TimeField({ name, className, defaultValue, fallback, title }: { name: string; className?: string; defaultValue?: string; fallback?: string; title?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.value) el.value = fallback ?? localTime();
  }, [fallback]);
  return <input ref={ref} type="time" name={name} defaultValue={defaultValue} className={className} title={title} />;
}

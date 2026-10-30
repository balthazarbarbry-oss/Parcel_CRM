"use client";

import { useTransition } from "react";
import { ChevronDown } from "lucide-react";

/** Information de la fiche (CMS, source…) affichée en pastille grise « Libellé : valeur », modifiable d'un clic. */
export function PillSelect<T extends string>({
  label,
  value,
  options,
  save,
  title,
  compact = false,
  mono = false,
}: {
  label: string;
  value: T | null;
  options: { value: T; label: string }[];
  save: (next: string) => Promise<void>;
  title?: string;
  compact?: boolean;
  /** Neutre (cockpit) : grise le jour, blanche la nuit. */
  mono?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const current = options.find((o) => o.value === value)?.label;
  return (
    <span
      className={`relative inline-flex items-center gap-1 rounded-full ${mono ? "pill-mono" : `bg-white ring-1 ring-inset ring-slate-300 hover:bg-slate-50 ${current ? "text-slate-700" : "text-slate-500"}`} focus-within:ring-2 focus-within:ring-blue-600 ${
        compact ? "h-6 px-2.5 text-xs" : "h-9 px-3 text-sm"
      } font-semibold ${isPending ? "opacity-60" : ""}`}
    >
      {label} : {current ?? "non renseigné"}
      <ChevronDown aria-hidden className="h-3.5 w-3.5 opacity-60" />
      <select
        value={value ?? ""}
        disabled={isPending}
        onChange={(e) => {
          const next = e.target.value;
          startTransition(() => save(next));
        }}
        title={title}
        aria-label={label}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      >
        <option value="">{label} : non renseigné</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {label} : {o.label}
          </option>
        ))}
      </select>
    </span>
  );
}

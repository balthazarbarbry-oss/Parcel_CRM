"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { FILTER_ACTIVE } from "@/lib/labels";

/** Liste déroulante de filtre : s'applique dès le choix, en vert foncé quand un filtre est actif. */
export function FilterSelect({
  label,
  current,
  hrefs,
  options,
  allLabel,
}: {
  label: string;
  current: string;
  /** Adresse de la liste pour chaque valeur (« » = filtre retiré). */
  hrefs: Record<string, string>;
  options: { value: string; label: string }[];
  allLabel: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const active = current !== "";
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
      <span className="relative">
        <select
          value={current}
          disabled={pending}
          onChange={(e) => startTransition(() => router.push(hrefs[e.target.value] ?? hrefs[""]))}
          className={`w-full appearance-none rounded-xl border pl-3.5 pr-9 py-2.5 text-sm font-medium cursor-pointer transition-colors disabled:opacity-60 ${
            active ? `${FILTER_ACTIVE} shadow-sm` : "border-black/10 bg-slate-50 text-slate-700 hover:bg-white hover:border-black/20"
          }`}
        >
          <option value="" className="bg-white text-slate-900 font-normal">{allLabel}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value} className="bg-white text-slate-900 font-normal">{o.label}</option>
          ))}
        </select>
        <svg viewBox="0 0 20 20" fill="currentColor" className={`pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 ${active ? "text-white/80" : "text-slate-400"}`}>
          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
        </svg>
      </span>
    </label>
  );
}

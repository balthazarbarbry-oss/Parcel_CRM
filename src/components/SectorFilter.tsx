"use client";

import Link from "next/link";
import { useState } from "react";
import { FILTER_ACTIVE } from "@/lib/labels";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Filtre de secteur : on tape pour trouver un secteur dans la liste, un clic l'applique (un second clic le retire). */
export function SectorFilter({
  current,
  hrefs,
  options,
}: {
  current: string;
  /** Adresse de la liste pour chaque secteur (« » = filtre retiré). */
  hrefs: Record<string, string>;
  options: { value: string; count: number }[];
}) {
  const [q, setQ] = useState("");
  const shown = q.trim() ? options.filter((o) => fold(o.value).includes(fold(q.trim()))) : options;

  return (
    <div className="flex flex-col gap-2">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Rechercher un secteur…"
        aria-label="Rechercher un secteur"
        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
      />
      <ul className="flex max-h-56 flex-col gap-0.5 overflow-y-auto pr-1">
        {current && (
          <li>
            <Link href={hrefs[""]} className="block rounded-lg px-3 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-100">
              ✕ Tous les secteurs
            </Link>
          </li>
        )}
        {shown.map((o) => {
          const on = o.value === current;
          return (
            <li key={o.value}>
              <Link
                href={on ? hrefs[""] : (hrefs[o.value] ?? hrefs[""])}
                className={`flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm ${on ? `${FILTER_ACTIVE} font-semibold` : "text-slate-700 hover:bg-slate-100"}`}
              >
                <span className="truncate">{o.value}</span>
                <span className="text-xs tabular-nums opacity-60">{o.count.toLocaleString("fr-FR")}</span>
              </Link>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-3 py-1.5 text-xs text-slate-500">Aucun secteur ne correspond.</li>}
      </ul>
    </div>
  );
}

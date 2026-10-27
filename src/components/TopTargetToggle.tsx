"use client";

import { useOptimistic, useTransition } from "react";
import { Target } from "lucide-react";
import { setTopTarget } from "@/app/actions";

/** Fiche, en haut à droite : case « Top Target », rouge plein une fois cochée. */
export function TopTargetToggle({ companyId, on }: { companyId: string; on: boolean }) {
  const [checked, setChecked] = useOptimistic(on);
  const [, start] = useTransition();
  return (
    <label
      className={`inline-flex h-9 cursor-pointer select-none items-center gap-1.5 rounded-lg px-3 text-sm font-bold ring-1 ring-inset transition-colors ${checked ? "bg-red-600 text-white ring-red-600" : "bg-white text-red-700 ring-red-300 hover:bg-red-50"}`}
      title="Top Target : dans la liste dédiée de Prospection"
      data-testid="top-target"
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => {
          const next = e.target.checked;
          start(async () => {
            setChecked(next);
            await setTopTarget(companyId, next);
          });
        }}
        className="h-4 w-4 accent-red-700"
      />
      <Target aria-hidden className="h-4 w-4" />
      Top Target
    </label>
  );
}

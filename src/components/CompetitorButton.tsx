"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CompetitorDialog } from "@/components/CompetitorDialog";

/** Bouton de la fiche : indique (et modifie) le concurrent déjà en place chez l'entreprise. */
export function CompetitorButton({ companyId, companyName, current, options }: { companyId: string; companyName: string; current: string[]; options: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const on = current.length > 0;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-pressed={on}
        className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1 text-xs font-bold transition-colors ${
          on ? "border-amber-900 bg-amber-900 text-white hover:bg-amber-800" : "border-amber-900/40 bg-amber-50 text-amber-950 hover:bg-amber-100"
        }`}
      >
        {on ? `✓ Concurrent : ${current.join(", ")}` : "☐ Utilise un concurrent"}
      </button>
      {open && (
        <CompetitorDialog
          companyId={companyId}
          companyName={companyName}
          current={current}
          options={options}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

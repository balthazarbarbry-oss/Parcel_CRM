"use client";

import { Check, Plus } from "lucide-react";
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
        className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold transition-colors ${
          on ? "bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-300 hover:bg-amber-200" : "border border-dashed border-amber-400 bg-white text-amber-900 hover:bg-amber-50"
        }`}
      >
        {on ? <Check aria-hidden className="h-3.5 w-3.5" /> : <Plus aria-hidden className="h-3.5 w-3.5" />}
        {on ? `Concurrent : ${current.join(", ")}` : "Utilise un concurrent"}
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

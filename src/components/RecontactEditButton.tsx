"use client";

import { useState } from "react";
import { StatusChangeDialog } from "@/components/StatusChangeDialog";

/** Fiche « À recontacter » : rouvre le pop-up du statut (date, chaleur, résumé) pour les modifier ou replanifier. */
export function RecontactEditButton({ companyId, companyName, label = "Modifier" }: { companyId: string; companyName: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50" data-testid="recontact-edit">
        {label}
      </button>
      {open && <StatusChangeDialog companyId={companyId} companyName={companyName} status="STANDBY" onClose={() => setOpen(false)} />}
    </>
  );
}

"use client";

import { useState } from "react";
import { StatusChangeDialog } from "@/components/StatusChangeDialog";
import type { PipelineStatus } from "@/generated/prisma";

/** Fiche « Chaud à recontacter » ou « En veille » : rouvre le pop-up du statut (date, chaleur, raisons) pour les modifier ou replanifier. */
export function RecontactEditButton({ companyId, companyName, status, label = "Modifier" }: { companyId: string; companyName: string; status: PipelineStatus; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50" data-testid="recontact-edit">
        {label}
      </button>
      {open && <StatusChangeDialog companyId={companyId} companyName={companyName} status={status} onClose={() => setOpen(false)} />}
    </>
  );
}

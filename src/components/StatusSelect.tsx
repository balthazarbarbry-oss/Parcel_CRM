"use client";

import { useState, useTransition } from "react";
import { updateCompanyStatus } from "@/app/actions";
import { StatusChangeDialog, needsStatusDialog } from "@/components/StatusChangeDialog";
import { pipelineStatusLabels, pipelineStatusOrder, pipelineStatusSolid } from "@/lib/labels";
import type { PipelineStatus } from "@/generated/prisma";

export function StatusSelect({
  companyId,
  status,
  companyName = "Cette entreprise",
  compact = false,
}: {
  companyId: string;
  status: PipelineStatus;
  companyName?: string;
  /** Version des listes : pastille plus petite. */
  compact?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  // Passer en « Call de démo planifié » ou « Proposition à envoyer » ouvre un pop-up avant de changer le statut.
  const [dialog, setDialog] = useState<PipelineStatus | null>(null);
  const colors = pipelineStatusSolid[status];

  return (
    <>
      <select
        value={status}
        disabled={isPending}
        onChange={(e) => {
          const next = e.target.value as PipelineStatus;
          if (needsStatusDialog(next)) {
            setDialog(next);
            return;
          }
          startTransition(() => {
            updateCompanyStatus(companyId, next);
          });
        }}
        aria-label="Statut"
        className={`rounded-full ${compact ? "px-3 py-1.5 text-xs font-bold shadow-sm" : "px-4 py-1.5 text-sm font-semibold"} border-none disabled:opacity-60 cursor-pointer ${colors.bg} ${colors.text}`}
      >
        {pipelineStatusOrder.map((s) => (
          <option key={s} value={s} className="bg-white text-slate-900">
            {pipelineStatusLabels[s]}
          </option>
        ))}
      </select>
      {dialog && <StatusChangeDialog companyId={companyId} companyName={companyName} status={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

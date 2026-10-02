"use client";

import { useState, useTransition } from "react";
import { updateCompanyStatus } from "@/app/actions";
import { StatusChangeDialog, needsStatusDialog } from "@/components/StatusChangeDialog";
import { ChevronDown } from "lucide-react";
import { StatusPill } from "@/components/StatusPill";
import { ARCHIVED, ARCHIVED_HINT, STAGE_STATUSES, isProspectStatus, pipelineStatusLabels, statusKey } from "@/lib/labels";
import type { PipelineStatus } from "@/generated/prisma";

/** Valeur du menu pour « prospect » (statut enregistré : À contacter). */
const PROSPECT = "TO_CONTACT";

/**
 * Statut d'une entreprise : la pastille (calculée pour un prospect : à contacter, à appeler ou les deux, sinon sans statut) ouvre un menu
 * pour la faire passer à une étape (Call de démo planifié…), à « Perdu », ou la remettre en « Prospect ».
 */
export function StatusSelect({
  companyId,
  status,
  companyName = "Cette entreprise",
  compact = false,
  archived = false,
  contact = false,
  call = false,
}: {
  companyId: string;
  status: PipelineStatus;
  companyName?: string;
  /** Version des listes : pastille plus petite. */
  compact?: boolean;
  /** Entreprise de pertinence « Peu » : catégorie « Archivée », le statut ne se change plus tant qu'elle est hors pipeline. */
  archived?: boolean;
  /** Le prospect a au moins un email / un numéro utilisable (sert à calculer sa pastille). */
  contact?: boolean;
  call?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  // Passer en « Call de démo planifié » ou « Proposition à envoyer » ouvre un pop-up avant de changer le statut.
  const [dialog, setDialog] = useState<PipelineStatus | null>(null);

  if (archived) {
    return (
      <span title={ARCHIVED_HINT} aria-label="Statut : archivée" className="cursor-help">
        <StatusPill k={ARCHIVED} compact={compact} />
      </span>
    );
  }

  const key = statusKey({ status, relevance: null }, { contact, call });
  const value = isProspectStatus(status) ? PROSPECT : status;

  return (
    <>
      <span className={`group relative inline-flex items-center gap-1 rounded-full focus-within:ring-2 focus-within:ring-blue-600 ${isPending ? "opacity-60" : ""}`}>
        <StatusPill k={key} compact={compact} />
        <ChevronDown aria-hidden className={`h-3.5 w-3.5 text-slate-400 ${compact ? "opacity-0 group-hover:opacity-100" : ""}`} />
        <select
          value={value}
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
          title="Changer le statut"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        >
          <option value={PROSPECT}>Prospect (selon email et numéro)</option>
          {STAGE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {pipelineStatusLabels[s]}
            </option>
          ))}
        </select>
      </span>
      {dialog && <StatusChangeDialog companyId={companyId} companyName={companyName} status={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

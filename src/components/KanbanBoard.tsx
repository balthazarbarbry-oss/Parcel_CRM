"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { updateCompanyStatus } from "@/app/actions";
import { StatusChangeDialog, needsStatusDialog } from "@/components/StatusChangeDialog";
import {
  ARCHIVED_HINT,
  ARCHIVED_LABEL,
  archivedSolid,
  pipelineStatusLabels,
  pipelineStatusOrder,
  pipelineStatusSolid,
} from "@/lib/labels";
import type { PipelineStatus } from "@/generated/prisma";

type Card = {
  id: string;
  name: string;
  sector: string | null;
  city: string | null;
  score: number | null;
  status: PipelineStatus;
  nextTask: { label: string; dateLabel: string } | null;
};

export function KanbanBoard({
  companies,
  archived = [],
  archivedTotal = 0,
  totals,
  perColumn,
}: {
  companies: Card[];
  /** Catégorie « Archivée » (pertinence « Peu ») : une colonne en lecture seule, hors du glisser-déposer. */
  archived?: Card[];
  archivedTotal?: number;
  totals: Record<string, number>;
  perColumn: number;
}) {
  const [, startTransition] = useTransition();
  const [dragOver, setDragOver] = useState<PipelineStatus | null>(null);
  // Déposer une entreprise en « Call de démo planifié » ou « Proposition à envoyer » ouvre un pop-up avant de changer son statut.
  const [dialog, setDialog] = useState<{ id: string; name: string; status: PipelineStatus } | null>(null);
  const [items, moveItem] = useOptimistic(
    companies,
    (state, move: { id: string; status: PipelineStatus }) =>
      state.map((c) => (c.id === move.id ? { ...c, status: move.status } : c))
  );

  function drop(status: PipelineStatus, id: string) {
    setDragOver(null);
    const current = items.find((c) => c.id === id);
    if (!current || current.status === status) return;
    if (needsStatusDialog(status)) {
      setDialog({ id: current.id, name: current.name, status });
      return;
    }
    startTransition(async () => {
      moveItem({ id, status });
      await updateCompanyStatus(id, status);
    });
  }

  return (
    <div className="flex gap-4 overflow-x-auto pb-4">
      {pipelineStatusOrder.map((status) => {
        const cards = items.filter((c) => c.status === status);
        const solid = pipelineStatusSolid[status];
        return (
          <div
            key={status}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(status);
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={(e) => drop(status, e.dataTransfer.getData("text/plain"))}
            className={`w-72 shrink-0 rounded-lg border p-3 flex flex-col gap-2 min-h-[240px] transition-colors ${
              dragOver === status ? "bg-blue-50 border-blue-400" : "bg-slate-50 border-black/10"
            }`}
          >
            <div className="flex flex-col items-center gap-1 pb-2">
              <span className={`inline-flex items-center justify-center rounded-full px-4 py-2 text-sm font-bold text-center shadow-sm ${solid.bg} ${solid.text}`}>
                {pipelineStatusLabels[status]}
              </span>
              <span className="text-xs text-slate-500 font-medium">{totals[status] ?? 0} entreprise(s)</span>
            </div>
            {cards.map((card) => (
              // Toute la carte est cliquable (elle reste déplaçable d'une colonne à l'autre).
              <Link
                key={card.id}
                href={`/companies/${card.id}`}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", card.id)}
                className="block rounded-md border border-black/10 bg-white p-3 text-sm cursor-pointer shadow-sm transition-all hover:border-blue-400 hover:shadow-md active:cursor-grabbing"
              >
                <span className="font-medium">{card.name}</span>
                <p className="text-xs text-slate-500 mt-0.5">
                  {[card.sector, card.city].filter(Boolean).join(" · ")}
                  {card.score != null && <span className="ml-1 font-medium text-slate-700">· {card.score}</span>}
                </p>
                {card.nextTask && (
                  <p className="text-[11px] text-blue-800 mt-1 font-medium">
                    → {card.nextTask.label} · {card.nextTask.dateLabel}
                  </p>
                )}
              </Link>
            ))}
            {(totals[status] ?? 0) > cards.length && (
              <Link
                href={`/companies?status=${status}`}
                className="text-xs text-center text-slate-500 hover:text-slate-900 underline pt-1"
              >
                + {(totals[status] ?? 0) - Math.min(cards.length, perColumn)} autres — voir la liste
              </Link>
            )}
          </div>
        );
      })}
      {(archived.length > 0 || archivedTotal > 0) && (
        <div className="w-72 shrink-0 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-3 flex flex-col gap-2 min-h-[240px]" title={ARCHIVED_HINT}>
          <div className="flex flex-col items-center gap-1 pb-2">
            <span className={`inline-flex items-center justify-center rounded-full px-4 py-2 text-sm font-bold text-center shadow-sm ${archivedSolid.bg} ${archivedSolid.text}`}>{ARCHIVED_LABEL}</span>
            <span className="text-xs text-slate-500 font-medium">{archivedTotal} entreprise(s) · hors pipeline</span>
          </div>
          {archived.map((card) => (
            <Link key={card.id} href={`/companies/${card.id}`} className="block rounded-md border border-black/10 bg-white/80 p-3 text-sm text-slate-600 shadow-sm transition-all hover:border-slate-400 hover:shadow-md">
              <span className="font-medium">{card.name}</span>
              <p className="text-xs text-slate-500 mt-0.5">{[card.sector, card.city].filter(Boolean).join(" · ")}</p>
            </Link>
          ))}
          {archivedTotal > archived.length && (
            <Link href="/companies?status=ARCHIVED" className="text-xs text-center text-slate-500 hover:text-slate-900 underline pt-1">
              + {archivedTotal - archived.length} autres — voir la liste
            </Link>
          )}
        </div>
      )}
      {dialog && <StatusChangeDialog companyId={dialog.id} companyName={dialog.name} status={dialog.status} onClose={() => setDialog(null)} />}
    </div>
  );
}

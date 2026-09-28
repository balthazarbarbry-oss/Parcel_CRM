"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { updateCompanyStatus } from "@/app/actions";
import {
  pipelineStatusColors,
  pipelineStatusLabels,
  pipelineStatusOrder,
} from "@/lib/labels";
import type { PipelineStatus } from "@/generated/prisma";

type Card = { id: string; name: string; sector: string | null; city: string | null; score: number | null; status: PipelineStatus };

export function KanbanBoard({
  companies,
  totals,
  perColumn,
}: {
  companies: Card[];
  totals: Record<string, number>;
  perColumn: number;
}) {
  const [, startTransition] = useTransition();
  const [dragOver, setDragOver] = useState<PipelineStatus | null>(null);
  const [items, moveItem] = useOptimistic(
    companies,
    (state, move: { id: string; status: PipelineStatus }) =>
      state.map((c) => (c.id === move.id ? { ...c, status: move.status } : c))
  );

  function drop(status: PipelineStatus, id: string) {
    setDragOver(null);
    const current = items.find((c) => c.id === id);
    if (!current || current.status === status) return;
    startTransition(async () => {
      moveItem({ id, status });
      await updateCompanyStatus(id, status);
    });
  }

  return (
    <div className="flex gap-3 overflow-x-auto pb-4">
      {pipelineStatusOrder.map((status) => {
        const cards = items.filter((c) => c.status === status);
        return (
          <div
            key={status}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(status);
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={(e) => drop(status, e.dataTransfer.getData("text/plain"))}
            className={`w-56 shrink-0 rounded-lg border p-3 flex flex-col gap-2 min-h-[240px] transition-colors ${
              dragOver === status ? "bg-blue-50 border-blue-400" : "bg-slate-50 border-black/10"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${pipelineStatusColors[status]}`}>
                {pipelineStatusLabels[status]}
              </span>
              <span className="text-xs text-slate-500">{totals[status] ?? 0}</span>
            </div>
            {cards.map((card) => (
              <div
                key={card.id}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", card.id)}
                className="rounded-md border border-black/10 bg-white p-3 text-sm cursor-grab active:cursor-grabbing shadow-sm"
              >
                <Link href={`/companies/${card.id}`} className="font-medium hover:underline">
                  {card.name}
                </Link>
                <p className="text-xs text-slate-500 mt-0.5">
                  {[card.sector, card.city].filter(Boolean).join(" · ")}
                  {card.score != null && <span className="ml-1 font-medium text-slate-700">· {card.score}</span>}
                </p>
              </div>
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
    </div>
  );
}

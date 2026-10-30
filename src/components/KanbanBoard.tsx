"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { updateCompanyStatus } from "@/app/actions";
import { StatusPill } from "@/components/StatusPill";
import { TierPill } from "@/components/TierPill";
import { ARCHIVED, ARCHIVED_HINT, STAGE_STATUSES, type FilterStatus, type StageStatus } from "@/lib/labels";
import { TIER_STAGES, type Tier } from "@/lib/tierRules";
import type { PipelineStatus } from "@/generated/prisma";

type Card = {
  id: string;
  name: string;
  sector: string | null;
  city: string | null;
  score: number | null;
  tier: string | null;
  nextTask: { label: string; dateLabel: string } | null;
};

export type KanbanColumn = { key: FilterStatus; total: number; cards: Card[] };

type Target = StageStatus | "PROSPECT";
const isTarget = (key: FilterStatus): key is Target => key === "PROSPECT" || (STAGE_STATUSES as string[]).includes(key);
/** Ce que devient la fiche déposée dans cette colonne : « À prospecter » la remet en prospect (À contacter en base). */
const statusOf = (key: Target): PipelineStatus => (key === "PROSPECT" ? "TO_CONTACT" : key);

/**
 * Pipeline : « À trier » (ni email ni numéro) et « À prospecter » sont calculés d'après les coordonnées, chaque entreprise n'est que dans une colonne.
 * Glisser une carte change seulement son statut, sans rien programmer : la date d'une démo ou d'un point se pose ensuite, sur la fiche.
 */
export function KanbanBoard({
  columns,
  archived = [],
  archivedTotal = 0,
  perColumn,
  tier = null,
}: {
  columns: KanbanColumn[];
  /** Pipeline filtré sur un Tier : les colonnes portent les noms de son parcours. */
  tier?: Tier | null;
  /** Catégorie « Archivée » (pertinence « Peu ») : une colonne en lecture seule, hors du glisser-déposer. */
  archived?: Card[];
  archivedTotal?: number;
  perColumn: number;
}) {
  const [, startTransition] = useTransition();
  const [dragOver, setDragOver] = useState<FilterStatus | null>(null);
  const [items, moveItem] = useOptimistic(columns, (state, move: { id: string; status: Target }) => {
    const card = state.flatMap((c) => c.cards).find((c) => c.id === move.id);
    if (!card) return state;
    return state.map((col) => {
      const had = col.cards.some((c) => c.id === move.id);
      if (col.key === move.status) return had ? col : { ...col, total: col.total + 1, cards: [card, ...col.cards] };
      return had ? { ...col, total: Math.max(0, col.total - 1), cards: col.cards.filter((c) => c.id !== move.id) } : col;
    });
  });

  function drop(status: Target, id: string) {
    setDragOver(null);
    if (items.find((col) => col.key === status)?.cards.some((c) => c.id === id)) return;
    if (!items.flatMap((col) => col.cards).some((c) => c.id === id)) return;
    startTransition(async () => {
      moveItem({ id, status });
      await updateCompanyStatus(id, statusOf(status));
    });
  }

  return (
    <div className="flex snap-x gap-4 overflow-x-auto pb-4">
      {items.map(({ key, total, cards }) => {
        const droppable = isTarget(key);
        return (
          <div
            key={key}
            onDragOver={
              droppable
                ? (e) => {
                    e.preventDefault();
                    setDragOver(key);
                  }
                : undefined
            }
            onDragLeave={droppable ? () => setDragOver(null) : undefined}
            onDrop={droppable ? (e) => drop(key, e.dataTransfer.getData("text/plain")) : undefined}
            className={`w-72 shrink-0 snap-start rounded-xl border p-3 flex flex-col gap-2 min-h-[240px] transition-colors ${
              dragOver === key ? "bg-blue-50 border-blue-400" : "bg-slate-50 border-slate-200"
            }`}
          >
            <div className="flex flex-col items-center gap-1 pb-2">
              <StatusPill k={key} className="text-center" label={tier ? TIER_STAGES[tier][key as PipelineStatus] : undefined} />
              <span className="text-xs text-slate-500 font-medium">{total} entreprise(s)</span>
            </div>
            {cards.map((card) => (
              // Toute la carte est cliquable (elle reste déplaçable vers une étape).
              <Link
                key={card.id}
                href={`/companies/${card.id}`}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", card.id)}
                className="block rounded-lg border border-slate-200 bg-white p-3 text-sm cursor-pointer transition-colors hover:border-blue-400 active:cursor-grabbing"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-slate-900">{card.name}</span>
                  <TierPill tier={card.tier} />
                </span>
                <p className="text-xs text-slate-500 mt-0.5">
                  {[card.sector, card.city].filter(Boolean).join(" · ")}
                </p>
                {card.nextTask && (
                  <p className="text-xs text-blue-800 mt-1 font-medium">
                    {card.nextTask.label} · {card.nextTask.dateLabel}
                  </p>
                )}
              </Link>
            ))}
            {total > cards.length && (
              <Link href={`/companies?status=${key}`} className="text-xs text-center text-slate-500 hover:text-slate-900 underline pt-1">
                + {total - Math.min(cards.length, perColumn)} autres — voir la liste
              </Link>
            )}
          </div>
        );
      })}
      {(archived.length > 0 || archivedTotal > 0) && (
        <div className="w-72 shrink-0 rounded-lg border border-dashed border-slate-300 bg-slate-50/60 p-3 flex flex-col gap-2 min-h-[240px]" title={ARCHIVED_HINT}>
          <div className="flex flex-col items-center gap-1 pb-2">
            <StatusPill k={ARCHIVED} />
            <span className="text-xs text-slate-500 font-medium">{archivedTotal} entreprise(s) · hors pipeline</span>
          </div>
          {archived.map((card) => (
            <Link key={card.id} href={`/companies/${card.id}`} className="block rounded-md border border-black/10 bg-white/80 p-3 text-sm text-slate-600 shadow-sm transition-all hover:border-slate-400 hover:shadow-md">
              <span className="font-semibold text-slate-900">{card.name}</span>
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
    </div>
  );
}

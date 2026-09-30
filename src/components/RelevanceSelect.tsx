"use client";

import { useTransition } from "react";
import { updateCompanyRelevance } from "@/app/actions";
import { RELEVANCE_UNSET, companyRelevanceLabels, companyRelevanceOrder, companyRelevanceColors } from "@/lib/labels";
import type { CompanyRelevance } from "@/generated/prisma";

export function RelevanceSelect({
  companyId,
  relevance,
  compact = false,
  table = false,
  large = false,
}: {
  companyId: string;
  relevance: CompanyRelevance | null;
  compact?: boolean;
  /** Version mise en avant (cockpit de prospection) : grosse pastille colorée. */
  large?: boolean;
  /** Version des listes : libellés courts (« Très », « Non classifié ») et pastille compacte. */
  table?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const colors = relevance ? companyRelevanceColors[relevance] : table || large ? RELEVANCE_UNSET : { bg: "bg-slate-100", text: "text-slate-500" };
  const size = large
    ? "px-5 py-2 text-base font-extrabold shadow-md"
    : table
      ? "px-2.5 py-1 text-[11px] font-bold"
      : compact
        ? "px-2.5 py-1 text-xs font-semibold"
        : "px-4 py-1.5 text-sm font-semibold";

  return (
    <select
      value={relevance ?? ""}
      disabled={isPending}
      onChange={(e) => {
        const next = e.target.value;
        startTransition(() => {
          updateCompanyRelevance(companyId, next);
        });
      }}
      title="Pertinence de Parcel pour cette entreprise"
      aria-label="Pertinence"
      className={`rounded-full ${size} border-none disabled:opacity-60 cursor-pointer ${colors.bg} ${colors.text}`}
    >
      <option value="" className="bg-white text-slate-900">{table ? RELEVANCE_UNSET.label : large ? "Pertinence : non classifiée" : "Pertinence : non évaluée"}</option>
      {companyRelevanceOrder.map((r) => (
        <option key={r} value={r} className="bg-white text-slate-900">
          {table ? companyRelevanceLabels[r] : `Pertinence : ${companyRelevanceLabels[r]}`}
        </option>
      ))}
    </select>
  );
}

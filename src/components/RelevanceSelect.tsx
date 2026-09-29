"use client";

import { useTransition } from "react";
import { updateCompanyRelevance } from "@/app/actions";
import { companyRelevanceLabels, companyRelevanceOrder, companyRelevanceColors } from "@/lib/labels";
import type { CompanyRelevance } from "@/generated/prisma";

export function RelevanceSelect({
  companyId,
  relevance,
  compact = false,
}: {
  companyId: string;
  relevance: CompanyRelevance | null;
  compact?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const colors = relevance ? companyRelevanceColors[relevance] : { bg: "bg-slate-100", text: "text-slate-500" };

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
      className={`rounded-full ${compact ? "px-2.5 py-1 text-xs" : "px-4 py-1.5 text-sm"} font-semibold border-none disabled:opacity-60 cursor-pointer ${colors.bg} ${colors.text}`}
    >
      <option value="" className="bg-white text-slate-900">Pertinence : non évaluée</option>
      {companyRelevanceOrder.map((r) => (
        <option key={r} value={r} className="bg-white text-slate-900">
          Pertinence : {companyRelevanceLabels[r]}
        </option>
      ))}
    </select>
  );
}

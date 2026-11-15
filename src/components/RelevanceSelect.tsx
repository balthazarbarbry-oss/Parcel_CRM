"use client";

import { useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { updateCompanyRelevance } from "@/app/actions";
import { RelevanceGauge } from "@/components/RelevanceGauge";
import { RELEVANCE_UNSET, companyRelevanceLabels, companyRelevanceOrder, companyRelevanceColors } from "@/lib/labels";
import type { CompanyRelevance } from "@/generated/prisma";

/**
 * Pertinence d'une entreprise : une jauge discrète (liste, fiche) qui ouvre le choix au clic.
 * Dans le cockpit de prospection (`large`), une pastille colorée, de la taille de celle du CMS.
 */
export function RelevanceSelect({
  companyId,
  relevance,
  table = false,
  large = false,
}: {
  companyId: string;
  relevance: CompanyRelevance | null;
  /** Version du cockpit de prospection : pastille colorée. */
  large?: boolean;
  /** Version des listes : jauge sans cadre. */
  table?: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const select = (className: string, short: boolean) => (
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
      className={className}
    >
      <option value="" className="bg-white text-slate-900">{short ? RELEVANCE_UNSET.label : large ? "Pertinence : non classifiée" : "Pertinence : non évaluée"}</option>
      {companyRelevanceOrder.map((r) => (
        <option key={r} value={r} className="bg-white text-slate-900">
          {short ? companyRelevanceLabels[r] : `Pertinence : ${companyRelevanceLabels[r]}`}
        </option>
      ))}
    </select>
  );

  if (large) {
    // Cockpit : pastille colorée de la même taille que celle du CMS à côté.
    const colors = relevance ? companyRelevanceColors[relevance] : RELEVANCE_UNSET;
    return (
      <span className={`relative inline-flex h-9 items-center gap-1 rounded-full px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-blue-600 ${colors.bg} ${colors.text} ${isPending ? "opacity-60" : ""}`}>
        Pertinence : {relevance ? companyRelevanceLabels[relevance] : "non classifiée"}
        <ChevronDown aria-hidden className="h-3.5 w-3.5 opacity-60" />
        {select("absolute inset-0 h-full w-full cursor-pointer opacity-0", false)}
      </span>
    );
  }

  return (
    <span
      className={`group relative inline-flex items-center gap-1 rounded-full ${table ? "h-6 px-1" : "h-9 bg-white px-3 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"} focus-within:ring-2 focus-within:ring-blue-600 ${isPending ? "opacity-60" : ""}`}
    >
      <RelevanceGauge relevance={relevance} prefix={table ? "" : "Pertinence : "} />
      <ChevronDown aria-hidden className={`h-3.5 w-3.5 text-slate-400 ${table ? "opacity-0 group-hover:opacity-100" : ""}`} />
      {select("absolute inset-0 h-full w-full cursor-pointer opacity-0", table)}
    </span>
  );
}

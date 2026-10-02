import { RELEVANCE_UNSET, companyRelevanceLabels, relevanceGauge } from "@/lib/labels";
import type { CompanyRelevance } from "@/generated/prisma";

/** Jauge de pertinence : trois petites barres (pleines selon la pertinence) et le libellé. */
export function RelevanceGauge({ relevance, label = true, prefix = "" }: { relevance: CompanyRelevance | null; label?: boolean; prefix?: string }) {
  const g = relevance ? relevanceGauge[relevance] : null;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-flex items-end gap-0.5" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className={`w-1.5 rounded-sm ${["h-2", "h-2.5", "h-3"][i]} ${g && i < g.bars ? g.fill : "bg-slate-200"}`} />
        ))}
      </span>
      {label && <span className={`text-xs font-semibold ${g ? g.text : "text-slate-500"}`}>{prefix}{relevance ? companyRelevanceLabels[relevance] : RELEVANCE_UNSET.label}</span>}
    </span>
  );
}

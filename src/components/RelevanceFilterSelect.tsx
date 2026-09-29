"use client";

import { useRouter } from "next/navigation";
import { companyRelevanceLabels, companyRelevanceOrder, companyRelevanceColors } from "@/lib/labels";
import type { CompanyRelevance } from "@/generated/prisma";

export function RelevanceFilterSelect({
  href,
  current,
}: {
  href: (relevance: string | undefined) => string;
  current: CompanyRelevance | "";
}) {
  const router = useRouter();
  const colors = current ? companyRelevanceColors[current] : { bg: "bg-white", text: "text-slate-700" };

  return (
    <select
      value={current}
      onChange={(e) => router.push(href(e.target.value || undefined))}
      title="Filtrer par pertinence Parcel"
      className={`rounded-full border border-black/15 px-4 py-2 text-sm font-semibold cursor-pointer transition-colors ${colors.bg} ${colors.text}`}
    >
      <option value="">Pertinence Parcel : toutes</option>
      {companyRelevanceOrder.map((r) => (
        <option key={r} value={r}>Pertinence : {companyRelevanceLabels[r]}</option>
      ))}
    </select>
  );
}

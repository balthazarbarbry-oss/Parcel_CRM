"use client";

import { useRouter } from "next/navigation";
import { companyRelevanceLabels, companyRelevanceOrder, FILTER_ACTIVE } from "@/lib/labels";
import type { CompanyRelevance } from "@/generated/prisma";

export function RelevanceFilterSelect({
  hrefs,
  current,
}: {
  hrefs: Record<string, string>;
  current: CompanyRelevance | "";
}) {
  const router = useRouter();

  return (
    <select
      value={current}
      onChange={(e) => router.push(hrefs[e.target.value] ?? hrefs[""])}
      title="Filtrer par pertinence Parcel"
      className={`rounded-full border px-4 py-2 text-sm font-semibold cursor-pointer transition-colors ${current ? FILTER_ACTIVE : "border-black/15 bg-white text-slate-700"}`}
    >
      <option value="" className="bg-white text-slate-900">Pertinence Parcel : toutes</option>
      {companyRelevanceOrder.map((r) => (
        <option key={r} value={r} className="bg-white text-slate-900">Pertinence : {companyRelevanceLabels[r]}</option>
      ))}
    </select>
  );
}

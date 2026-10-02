"use client";

import { useTransition } from "react";
import { ChevronDown } from "lucide-react";
import { updateCompanyCms } from "@/app/actions";
import { companyCmsLabels, companyCmsOrder } from "@/lib/labels";
import type { CompanyCms } from "@/generated/prisma";

/** CMS e-commerce : une information, pas un statut, donc en gris neutre. */
export function CmsSelect({
  companyId,
  cms,
  compact = false,
}: {
  companyId: string;
  cms: CompanyCms | null;
  compact?: boolean;
}) {
  const [isPending, startTransition] = useTransition();

  return (
    <span
      className={`relative inline-flex items-center gap-1 rounded-full bg-white ring-1 ring-inset ring-slate-300 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-blue-600 ${
        compact ? "h-6 px-2.5 text-xs" : "h-9 px-3 text-sm"
      } font-semibold ${cms ? "text-slate-700" : "text-slate-500"} ${isPending ? "opacity-60" : ""}`}
    >
      CMS : {cms ? companyCmsLabels[cms] : "non renseigné"}
      <ChevronDown aria-hidden className="h-3.5 w-3.5 text-slate-400" />
      <select
        value={cms ?? ""}
        disabled={isPending}
        onChange={(e) => {
          const next = e.target.value;
          startTransition(() => {
            updateCompanyCms(companyId, next);
          });
        }}
        title="CMS e-commerce utilisé"
        aria-label="CMS"
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      >
        <option value="">CMS : non renseigné</option>
        {companyCmsOrder.map((c) => (
          <option key={c} value={c}>
            CMS : {companyCmsLabels[c]}
          </option>
        ))}
      </select>
    </span>
  );
}

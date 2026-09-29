"use client";

import { useTransition } from "react";
import { updateCompanyCms } from "@/app/actions";
import { companyCmsLabels, companyCmsOrder, companyCmsColors } from "@/lib/labels";
import type { CompanyCms } from "@/generated/prisma";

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
  const colors = cms ? companyCmsColors[cms] : { bg: "bg-slate-100", text: "text-slate-500" };

  return (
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
      className={`rounded-full ${compact ? "px-2.5 py-1 text-xs" : "px-4 py-1.5 text-sm"} font-semibold border-none disabled:opacity-60 cursor-pointer ${colors.bg} ${colors.text}`}
    >
      <option value="" className="bg-white text-slate-900">CMS : non renseigné</option>
      {companyCmsOrder.map((c) => (
        <option key={c} value={c} className="bg-white text-slate-900">
          CMS : {companyCmsLabels[c]}
        </option>
      ))}
    </select>
  );
}

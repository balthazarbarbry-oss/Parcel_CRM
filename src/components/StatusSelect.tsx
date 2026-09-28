"use client";

import { useTransition } from "react";
import { updateCompanyStatus } from "@/app/actions";
import { pipelineStatusLabels, pipelineStatusOrder, pipelineStatusSolid } from "@/lib/labels";
import type { PipelineStatus } from "@/generated/prisma";

export function StatusSelect({
  companyId,
  status,
}: {
  companyId: string;
  status: PipelineStatus;
}) {
  const [isPending, startTransition] = useTransition();
  const colors = pipelineStatusSolid[status];

  return (
    <select
      value={status}
      disabled={isPending}
      onChange={(e) => {
        const next = e.target.value as PipelineStatus;
        startTransition(() => {
          updateCompanyStatus(companyId, next);
        });
      }}
      className={`rounded-full px-4 py-1.5 text-sm font-semibold border-none disabled:opacity-60 cursor-pointer ${colors.bg} ${colors.text}`}
    >
      {pipelineStatusOrder.map((s) => (
        <option key={s} value={s} className="bg-white text-slate-900">
          {pipelineStatusLabels[s]}
        </option>
      ))}
    </select>
  );
}

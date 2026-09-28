"use client";

import { useTransition } from "react";
import { updateCompanyStatus } from "@/app/actions";
import { pipelineStatusLabels, pipelineStatusOrder } from "@/lib/labels";
import type { PipelineStatus } from "@/generated/prisma";

export function StatusSelect({
  companyId,
  status,
}: {
  companyId: string;
  status: PipelineStatus;
}) {
  const [isPending, startTransition] = useTransition();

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
      className="border border-black/15 rounded-md px-3 py-1.5 text-sm bg-white disabled:opacity-60"
    >
      {pipelineStatusOrder.map((s) => (
        <option key={s} value={s}>
          {pipelineStatusLabels[s]}
        </option>
      ))}
    </select>
  );
}

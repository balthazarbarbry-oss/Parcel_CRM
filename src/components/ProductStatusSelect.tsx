"use client";

import { useTransition } from "react";
import { updateProductTaskStatus } from "@/app/actions";
import { productTaskStatusLabels, productTaskStatusOrder } from "@/lib/labels";
import type { ProductTaskStatus } from "@/generated/prisma";

export function ProductStatusSelect({ taskId, status }: { taskId: string; status: ProductTaskStatus }) {
  const [isPending, startTransition] = useTransition();

  return (
    <select
      value={status}
      disabled={isPending}
      onChange={(e) => {
        const next = e.target.value as ProductTaskStatus;
        startTransition(() => {
          updateProductTaskStatus(taskId, next);
        });
      }}
      className="rounded-md border border-black/15 px-2 py-1 text-xs disabled:opacity-60 cursor-pointer bg-white"
    >
      {productTaskStatusOrder.map((s) => (
        <option key={s} value={s}>
          {productTaskStatusLabels[s]}
        </option>
      ))}
    </select>
  );
}

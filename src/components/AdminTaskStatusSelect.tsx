"use client";

import { useTransition } from "react";
import { updateAdminTaskStatus } from "@/app/actions";
import { adminTaskStatusLabels, adminTaskStatusOrder } from "@/lib/labels";
import type { AdminTaskStatus } from "@/generated/prisma";

export function AdminTaskStatusSelect({ taskId, status }: { taskId: string; status: AdminTaskStatus }) {
  const [isPending, startTransition] = useTransition();

  return (
    <select
      value={status}
      disabled={isPending}
      onChange={(e) => {
        const next = e.target.value as AdminTaskStatus;
        startTransition(() => {
          updateAdminTaskStatus(taskId, next);
        });
      }}
      className="rounded-md border border-black/15 px-2 py-1 text-xs disabled:opacity-60 cursor-pointer bg-white"
    >
      {adminTaskStatusOrder.map((s) => (
        <option key={s} value={s}>
          {adminTaskStatusLabels[s]}
        </option>
      ))}
    </select>
  );
}

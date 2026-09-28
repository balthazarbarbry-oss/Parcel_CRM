"use client";

import { useTransition } from "react";
import { setCompanyAssignee } from "@/app/actions";

export function AssigneeSelect({
  companyId,
  assignedToId,
  users,
}: {
  companyId: string;
  assignedToId: string | null;
  users: { id: string; displayName: string }[];
}) {
  const [isPending, startTransition] = useTransition();

  return (
    <select
      value={assignedToId ?? ""}
      disabled={isPending}
      onChange={(e) => {
        const next = e.target.value || null;
        startTransition(() => {
          setCompanyAssignee(companyId, next);
        });
      }}
      className="border border-black/15 rounded-md px-3 py-1.5 text-sm bg-white disabled:opacity-60"
      aria-label="Assigné à"
    >
      <option value="">Non assigné</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.displayName}
        </option>
      ))}
    </select>
  );
}

"use client";

import { useTransition } from "react";
import { setCompanyAssignee } from "@/app/actions";
import { field } from "@/lib/ui";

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
      className={`${field} disabled:opacity-60`}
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

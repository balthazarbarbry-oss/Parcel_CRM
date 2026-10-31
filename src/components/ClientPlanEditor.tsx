"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { resetClientPlan, saveClientPlan } from "@/app/actions";
import type { PlanField } from "@/lib/clientCycle";
import { btn, field, fieldLabel } from "@/lib/ui";

/** Clients : les dates du cycle d'un client, à changer quand il y a un imprévu ou de la latence. Les étapes suivantes se recalent toutes seules. */
export function ClientPlanEditor({ companyId, fields, note, customized, onDone }: { companyId: string; fields: PlanField[]; note: string; customized: boolean; onDone: () => void }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run(action: () => ReturnType<typeof saveClientPlan>) {
    setError(null);
    start(async () => {
      const r = await action();
      if (!r.ok) return setError(r.error);
      onDone();
      router.refresh();
    });
  }

  return (
    <form
      key={JSON.stringify(fields)}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        run(() => saveClientPlan(companyId, data));
      }}
      className="flex flex-col gap-3 rounded-xl border border-black/10 bg-slate-50 p-3"
      data-testid="client-plan"
    >
      <div className="grid grid-cols-2 gap-3">
        {fields.map((f) => (
          <label key={f.name} className="flex min-w-0 flex-col gap-1">
            <span className={fieldLabel}>{f.label}</span>
            <input type={f.type} name={f.name} defaultValue={f.value} className={field} />
          </label>
        ))}
      </div>
      <label className="flex flex-col gap-1">
        <span className={fieldLabel}>Raison du décalage (facultatif)</span>
        <input name="note" defaultValue={note} maxLength={300} placeholder="Ex. équipe technique du client en congés" className={field} />
      </label>
      {error && <p className="text-sm font-medium text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={pending} className={btn("primary", "sm")}>
          {pending ? "Enregistrement…" : "Enregistrer"}
        </button>
        {customized && (
          <button type="button" disabled={pending} onClick={() => run(() => resetClientPlan(companyId))} className={btn("ghost", "sm")}>
            Revenir au cycle standard
          </button>
        )}
      </div>
    </form>
  );
}

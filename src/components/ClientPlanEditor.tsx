"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { resetClientPlan, saveClientPlan } from "@/app/actions";
import { btn, field, fieldLabel } from "@/lib/ui";

export type PlanField = { name: string; label: string; type: "date" | "time"; value: string };

/** Clients : les dates du cycle d'un client, à changer quand il y a un imprévu ou de la latence. Les étapes suivantes se recalent toutes seules. */
export function ClientPlanEditor({ companyId, fields, note, customized }: { companyId: string; fields: PlanField[]; note: string; customized: boolean }) {
  const router = useRouter();
  const box = useRef<HTMLDetailsElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run(action: () => ReturnType<typeof saveClientPlan>) {
    setError(null);
    start(async () => {
      const r = await action();
      if (!r.ok) return setError(r.error);
      if (box.current) box.current.open = false;
      router.refresh();
    });
  }

  return (
    <details ref={box} className="w-full" data-testid="client-plan">
      <summary className="cursor-pointer text-xs font-semibold text-slate-500 hover:text-slate-900">Modifier le cycle{customized ? " · dates ajustées" : ""}</summary>
      <form
        key={JSON.stringify(fields)}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          run(() => saveClientPlan(companyId, data));
        }}
        className="mt-2 flex flex-col gap-3 rounded-xl border border-black/10 bg-slate-50 p-3"
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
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
    </details>
  );
}

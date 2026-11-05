"use client";

import { startTransition, useActionState } from "react";
import { updateCycleDays } from "@/app/actions";
import { askConfirm } from "@/components/ConfirmDialog";
import { CYCLE, LANES, LANE_LABELS, MAX_STAGE_DAY, TIER_DAYS, type TierDays } from "@/lib/salesCycle";
import { TIERS, TIER_NAMES } from "@/lib/tierRules";
import { btn } from "@/lib/ui";

/**
 * Gestion › Cycle de vente : le jour (J+x, en jours ouvrés depuis J0) de chaque étape, par canal et par Tier. Une case vide est une étape
 * qui n'existe pas pour ce Tier. Le jour par défaut est rappelé sous la case quand il a été changé.
 */
export function CycleDaysForm({ days }: { days: TierDays }) {
  const [state, action, pending] = useActionState(updateCycleDays, null);
  return (
    <form action={action} className="flex flex-col gap-3" data-testid="cycle-days">
      {/* Reconstruit quand les jours enregistrés changent (après « Rétablir ») : les cases reprennent les nouvelles valeurs. */}
      <div key={JSON.stringify(days)} className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[28rem] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 font-semibold">Étape</th>
              {TIERS.map((t) => (
                <th key={t} className="px-3 py-2 text-center font-semibold">
                  {TIER_NAMES[t]}
                </th>
              ))}
            </tr>
          </thead>
          {LANES.map((lane) => (
            <tbody key={lane} className="border-t border-slate-200">
              <tr>
                <th colSpan={TIERS.length + 1} className="bg-slate-50/60 px-3 py-1.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {LANE_LABELS[lane]}
                </th>
              </tr>
              {CYCLE.filter((s) => s.channel === lane).map((s) => (
                <tr key={s.key} className="border-t border-slate-100">
                  <td className="px-3 py-1.5 text-slate-800">{s.label}</td>
                  {TIERS.map((t) => {
                    const fallback = TIER_DAYS[t][s.key];
                    if (fallback === undefined)
                      return (
                        <td key={t} className="px-3 py-1.5 text-center text-xs text-slate-400" title={`Pas de ${s.label} en ${TIER_NAMES[t]}`}>
                          —
                        </td>
                      );
                    const value = days[t][s.key] ?? fallback;
                    return (
                      <td key={t} className="px-3 py-1.5 text-center">
                        <label className="inline-flex items-center gap-1">
                          <span className="text-xs text-slate-500">J+</span>
                          <input
                            type="number"
                            name={`${t}:${s.key}`}
                            defaultValue={value}
                            min={0}
                            max={MAX_STAGE_DAY}
                            required
                            aria-label={`${s.label}, ${TIER_NAMES[t]} : jours après J0`}
                            className="w-14 rounded-md border border-slate-300 bg-white px-2 py-1 text-center tabular-nums"
                          />
                        </label>
                        {value !== fallback && <span className="block text-[11px] text-slate-500">défaut J+{fallback}</span>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className={btn("primary")}>
          {pending ? "Enregistrement…" : "Enregistrer les jours"}
        </button>
        {/* Pas de bouton nommé « reset » dans le formulaire : il masquerait form.reset(), que React appelle après l'enregistrement. */}
        <button
          type="button"
          disabled={pending}
          className={btn("ghost")}
          onClick={async (e) => {
            const form = e.currentTarget.form;
            if (!form || !(await askConfirm("Remettre les jours par défaut pour les trois Tiers ?", { action: "Rétablir", danger: false }))) return;
            const fd = new FormData(form);
            fd.set("reset", "1");
            startTransition(() => action(fd));
          }}
        >
          Rétablir les jours par défaut
        </button>
        {state && (
          <span role="status" className={`text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`}>
            {state.message}
          </span>
        )}
      </div>
    </form>
  );
}

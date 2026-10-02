"use client";

import { useState, useTransition } from "react";
import { autoMergeDuplicates, setAutoMerge } from "@/app/actions";

/** Doublons certains : aperçu, fusion en un clic, et la fusion automatique quotidienne (activée par défaut). */
export function AutoMergePanel({ groups, daily }: { groups: { keeper: string; others: string[]; reason: string }[]; daily: boolean }) {
  const [on, setOn] = useState(daily);
  const [result, setResult] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <section className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-emerald-950">
            {groups.length ? `${groups.length} doublon${groups.length > 1 ? "s" : ""} certain${groups.length > 1 ? "s" : ""}` : "Aucun doublon certain"}
          </h2>
          <p className="text-sm text-emerald-900/80">
            Fusionnés sans te demander quand deux critères concordent : même SIREN et même nom, même SIREN et même site, ou même site et même nom.
            La fiche la plus avancée dans la pipe est gardée ; une note dit ce qui a été repris.
          </p>
        </div>
        {groups.length > 0 && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await autoMergeDuplicates();
                setResult(`${r.removed} fiche${r.removed > 1 ? "s" : ""} fusionnée${r.removed > 1 ? "s" : ""} dans ${r.groups} groupe${r.groups > 1 ? "s" : ""}.`);
              })
            }
            className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            {pending ? "Fusion…" : "Fusionner maintenant"}
          </button>
        )}
      </div>
      {groups.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-emerald-950">
          {groups.slice(0, 8).map((g, i) => (
            <li key={i}>
              <strong>{g.keeper}</strong> ← {g.others.join(", ")} <span className="text-emerald-800/70">({g.reason})</span>
            </li>
          ))}
          {groups.length > 8 && <li className="text-emerald-800/70">+ {groups.length - 8} autre(s)</li>}
        </ul>
      )}
      {result && <p className="text-sm font-medium text-emerald-800">✓ {result}</p>}
      <label className="flex items-center gap-2 text-sm text-emerald-950">
        <input
          type="checkbox"
          checked={on}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            setOn(next);
            start(() => setAutoMerge(next));
          }}
        />
        Fusionner automatiquement les doublons certains chaque jour
      </label>
    </section>
  );
}

"use client";

import { useState, useTransition } from "react";
import { addSectorOption, applySectorMapping, removeSectorOption } from "@/app/actions";
import { errorText } from "@/lib/format";

type Row = { sector: string; count: number; standard: boolean; suggestion: string | null };

const select = "w-full rounded-md border border-black/15 bg-white px-2.5 py-1.5 text-sm";

/**
 * Tableau de standardisation : chaque secteur existant, le nombre de fiches, et le secteur de la liste qu'il deviendra
 * (regroupement proposé d'après les mots-clés, modifiable). Rien n'est changé tant qu'on n'a pas cliqué sur « Appliquer ».
 */
export function SectorMapper({ rows, options, extras }: { rows: Row[]; options: string[]; extras: string[] }) {
  const [choice, setChoice] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.sector, r.standard ? "" : (r.suggestion ?? "")])));
  const [newSector, setNewSector] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const changes = rows.filter((r) => choice[r.sector] && choice[r.sector] !== r.sector);
  const companies = changes.reduce((n, r) => n + r.count, 0);
  const toFix = rows.filter((r) => !r.standard);

  function run(fn: () => Promise<string | void>) {
    setMessage(null);
    setError(null);
    startTransition(async () => {
      try {
        const text = await fn();
        if (text) setMessage(text);
      } catch (e) {
        setError(errorText(e, "Échec"));
      }
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {toFix.length === 0 ? (
        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm font-medium text-emerald-900">
          ✓ Tous les secteurs sont déjà standardisés ({rows.length} secteur{rows.length > 1 ? "s" : ""} utilisé{rows.length > 1 ? "s" : ""}).
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border border-black/10 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Secteur actuel</th>
                <th className="px-3 py-3 text-right font-medium">Fiches</th>
                <th className="w-72 px-4 py-3 font-medium">Devient</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/5">
              {rows.map((r) => (
                <tr key={r.sector} className={r.standard ? "text-slate-400" : ""}>
                  <td className="px-4 py-2.5 font-medium">
                    {r.sector}
                    {r.standard && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">standard</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.count.toLocaleString("fr-FR")}</td>
                  <td className="px-4 py-2.5">
                    {r.standard ? (
                      "—"
                    ) : (
                      <select value={choice[r.sector] ?? ""} onChange={(e) => setChoice((c) => ({ ...c, [r.sector]: e.target.value }))} className={`${select} ${choice[r.sector] ? "border-emerald-700 ring-1 ring-emerald-700" : ""}`}>
                        <option value="">Garder tel quel{r.suggestion ? "" : " (aucune correspondance)"}</option>
                        {options.map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {toFix.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={pending || changes.length === 0}
            onClick={() =>
              run(async () => {
                const r = await applySectorMapping(Object.fromEntries(changes.map((c) => [c.sector, choice[c.sector]])));
                return `${r.sectors} secteur(s) regroupé(s) : ${r.companies.toLocaleString("fr-FR")} fiche(s) mise(s) à jour.`;
              })
            }
            className="rounded-md bg-brand px-5 py-2.5 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-50"
          >
            {pending ? "Application…" : `Appliquer (${changes.length} secteur${changes.length > 1 ? "s" : ""}, ${companies.toLocaleString("fr-FR")} fiche${companies > 1 ? "s" : ""})`}
          </button>
          <span className="text-xs text-slate-500">Les secteurs laissés sur « Garder tel quel » ne changent pas.</span>
        </div>
      )}

      {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {message && <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p>}

      <section className="flex flex-col gap-3 rounded-xl border border-black/10 bg-white p-5">
        <h2 className="font-semibold">Liste des secteurs</h2>
        <p className="text-sm text-slate-600">Ces secteurs sont proposés dans le menu déroulant à la création et à la modification d&apos;une entreprise. Ajoute-en si un secteur manque.</p>
        <div className="flex flex-wrap gap-1.5">
          {options.map((o) => (
            <span key={o} className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700">
              {o}
              {extras.includes(o) && (
                <button type="button" aria-label={`Retirer ${o}`} title="Retirer ce secteur ajouté" disabled={pending} onClick={() => run(() => removeSectorOption(o))} className="text-slate-400 hover:text-red-600">
                  ✕
                </button>
              )}
            </span>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await addSectorOption(newSector);
              setNewSector("");
              return "Secteur ajouté.";
            });
          }}
        >
          <input value={newSector} onChange={(e) => setNewSector(e.target.value)} placeholder="Nouveau secteur (ex. Fleurs & plantes)" className="w-full max-w-xs rounded-md border border-black/15 px-3 py-2 text-sm" />
          <button disabled={pending || !newSector.trim()} className="rounded-md border border-black/15 px-4 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50">
            Ajouter
          </button>
        </form>
      </section>
    </div>
  );
}

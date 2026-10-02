"use client";

import { useState, useTransition } from "react";
import { updateCadence } from "@/app/actions";
import type { Cadence, CadenceStep } from "@/lib/cadence";
import type { Channel } from "@/lib/outcomes";

const CH: Record<Channel, { label: string; dot: string; chip: string }> = {
  EMAIL: { label: "Mail", dot: "bg-red-500", chip: "bg-red-50 text-red-800 border-red-200" },
  LINKEDIN: { label: "LinkedIn", dot: "bg-orange-500", chip: "bg-orange-50 text-orange-800 border-orange-200" },
  CALL: { label: "Appel", dot: "bg-violet-500", chip: "bg-violet-50 text-violet-800 border-violet-200" },
};
const ORDER: Channel[] = ["EMAIL", "LINKEDIN", "CALL"];
const sortSteps = (s: CadenceStep[]) => [...s].sort((a, b) => a.day - b.day || ORDER.indexOf(a.channel) - ORDER.indexOf(b.channel));

/** Gestion › Cadence : les étapes de la séquence (jour + canal), une frise pour les visualiser, et l'ancien mode « en parallèle ». */
export function CadenceEditor({ initial, recommended }: { initial: Cadence; recommended: CadenceStep[] }) {
  const [mode, setMode] = useState(initial.mode);
  const [steps, setSteps] = useState<CadenceStep[]>(sortSteps(initial.steps));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const max = Math.max(7, ...steps.map((s) => s.day));
  const seen: Record<string, number> = {};
  const labelOf = (s: CadenceStep) => {
    const n = (seen[s.channel] = (seen[s.channel] ?? 0) + 1);
    return n === 1 ? CH[s.channel].label : `Relance ${s.channel === "LINKEDIN" ? "LinkedIn" : CH[s.channel].label.toLowerCase()}`;
  };

  function save() {
    setMsg(null);
    start(async () => {
      try {
        await updateCadence({ mode, steps: sortSteps(steps) });
        setMsg({ ok: true, text: "Cadence enregistrée : elle s'applique aux prochaines étapes de chaque séquence." });
      } catch (e) {
        setMsg({ ok: false, text: e instanceof Error ? e.message : "Enregistrement impossible" });
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        {([
          ["cadence", "Cadence (recommandé)", "Chaque canal a son jour : un rythme régulier, sans tout envoyer d'un coup."],
          ["parallel", "Tous les canaux en parallèle", "Ancien fonctionnement : mail, appel et LinkedIn démarrent ensemble."],
        ] as const).map(([k, l, h]) => (
          <button
            key={k}
            type="button"
            onClick={() => setMode(k)}
            className={`flex max-w-xs flex-col items-start rounded-lg border px-4 py-2.5 text-left text-sm ${mode === k ? "border-blue-950 bg-blue-50 ring-1 ring-blue-950" : "border-slate-300 bg-white hover:bg-slate-50"}`}
          >
            <span className="font-semibold">{l}</span>
            <span className="text-xs text-slate-500">{h}</span>
          </button>
        ))}
      </div>

      {mode === "cadence" && (
        <>
          {/* Frise : un point par étape, à son jour. */}
          <div className="rounded-lg border border-slate-200 bg-white px-4 pb-4 pt-8">
            <div className="relative h-14">
              <div className="absolute inset-x-0 top-3 h-0.5 bg-slate-200" />
              {steps.map((s, i) => (
                <div key={i} className="absolute -translate-x-1/2 text-center" style={{ left: `${(s.day / max) * 100}%`, top: -18 }}>
                  <span className="block whitespace-nowrap text-[11px] font-semibold text-slate-700">J{s.day > 0 ? `+${s.day}` : "0"}</span>
                  <span className={`mx-auto mt-1 block h-4 w-4 rounded-full ring-4 ring-white ${CH[s.channel].dot}`} title={CH[s.channel].label} />
                  <span className="mt-1 block whitespace-nowrap text-[11px] text-slate-500">{CH[s.channel].label}</span>
                </div>
              ))}
            </div>
          </div>

          <ol className="flex flex-col gap-2">
            {steps.map((s, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <span className={`inline-flex min-w-[150px] items-center gap-2 rounded-full border px-3 py-1 text-sm font-medium ${CH[s.channel].chip}`}>
                  <span className={`h-2 w-2 rounded-full ${CH[s.channel].dot}`} />
                  {labelOf(s)}
                </span>
                <label className="flex items-center gap-1 text-sm text-slate-600">
                  J+
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={s.day}
                    onChange={(e) => setSteps((all) => all.map((x, j) => (j === i ? { ...x, day: Math.max(0, Math.min(60, Number(e.target.value) || 0)) } : x)))}
                    onBlur={() => setSteps((all) => sortSteps(all))}
                    className="w-16 rounded-md border border-slate-300 px-2 py-1 text-sm"
                    aria-label="Jour de l'étape"
                  />
                </label>
                <select
                  value={s.channel}
                  onChange={(e) => setSteps((all) => sortSteps(all.map((x, j) => (j === i ? { ...x, channel: e.target.value as Channel } : x))))}
                  className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                  aria-label="Canal de l'étape"
                >
                  {ORDER.map((c) => (
                    <option key={c} value={c}>{CH[c].label}</option>
                  ))}
                </select>
                <button type="button" onClick={() => setSteps((all) => all.filter((_, j) => j !== i))} className="text-sm text-slate-400 hover:text-red-600">
                  Retirer
                </button>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSteps((all) => sortSteps([...all, { day: Math.min(60, (all.at(-1)?.day ?? 0) + 2), channel: "EMAIL" }]))}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
            >
              + Ajouter une étape
            </button>
            <button type="button" onClick={() => setSteps(recommended)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
              Revenir à la cadence conseillée
            </button>
          </div>
          <p className="text-xs text-slate-500">
            J0 = le premier contact avec l&apos;entreprise, quel que soit le canal : les autres étapes gardent leurs écarts. Un canal sans étape n&apos;est pas utilisé.
            Une réponse, un « intéressé » ou un « pas intéressé » arrête la séquence, comme avant. Les jours tombant un week-end passent au lundi.
          </p>
        </>
      )}

      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} onClick={save} className="rounded-md bg-blue-950 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50">
          {pending ? "Enregistrement…" : "Enregistrer la cadence"}
        </button>
        {msg && <p className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}

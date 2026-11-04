"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveDayCapacity } from "@/app/actions";
import { MINUTES_PER_TASK } from "@/lib/agendaPlan";
import { LATEST_END, MAX_PROSPECT_HOURS, normalizeMix, tasksForMinutes, type Mix } from "@/lib/dayRules";
import { errorText } from "@/lib/format";

const input = "rounded-md border border-black/15 px-3 py-2 text-sm";
const CHANNELS = [
  ["CALL", "Cold call", "appels", "bg-violet-50 border-violet-200"],
  ["EMAIL", "Mails", "mails", "bg-red-50 border-red-200"],
  ["LINKEDIN", "LinkedIn", "messages", "bg-orange-50 border-orange-200"],
] as const;

/**
 * Réglages de « Ma journée » : heures de prospection (8 h au plus), mix des canaux, plage de travail. Les volumes se recalculent pendant la
 * saisie ; à l'enregistrement, la journée d'aujourd'hui est recalculée et une confirmation dit ce qui a changé (rien n'est bloqué en silence :
 * une valeur hors limites est ramenée à la limite et c'est écrit).
 */
export function DayCapacityForm({ capacity }: { capacity: { hours: number; mix: Mix; auto: boolean; dayStart: string; dayEnd: string } }) {
  const router = useRouter();
  const [hours, setHours] = useState(String(capacity.hours));
  // WhatsApp n'a pas de part : c'est l'étape J+1 des fiches A, pas un canal qui fait entrer de nouveaux prospects.
  const [mix, setMix] = useState<Record<"CALL" | "EMAIL" | "LINKEDIN", string>>({ CALL: String(capacity.mix.CALL), EMAIL: String(capacity.mix.EMAIL), LINKEDIN: String(capacity.mix.LINKEDIN) });
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const h = Math.min(MAX_PROSPECT_HOURS, Math.max(0, Number(hours.replace(",", ".")) || 0));
  const m = normalizeMix(mix);
  const sum = Number(mix.CALL || 0) + Number(mix.EMAIL || 0) + Number(mix.LINKEDIN || 0);
  const volumes = tasksForMinutes(h * 60, m);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setResult(null);
    start(async () => {
      try {
        const r = await saveDayCapacity(fd);
        setResult({ ok: true, text: r.text });
        // Les valeurs réellement enregistrées (ramenées aux limites si besoin).
        setHours(String(r.hours));
        setMix({ CALL: String(r.mix.CALL), EMAIL: String(r.mix.EMAIL), LINKEDIN: String(r.mix.LINKEDIN) });
        router.refresh();
      } catch (err) {
        setResult({ ok: false, text: errorText(err, "Enregistrement impossible") });
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {CHANNELS.map(([key, label, unit, tone]) => (
          <label key={key} className={`flex flex-col gap-1 rounded-lg border p-3 text-sm ${tone}`}>
            <span className="font-semibold text-slate-800">{label}</span>
            <span className="flex items-center gap-1">
              <input
                type="number"
                inputMode="numeric"
                name={`mix${key}`}
                value={mix[key]}
                onChange={(e) => setMix({ ...mix, [key]: e.target.value })}
                className={`${input} w-20 bg-white`}
              />
              %
            </span>
            <span className="text-xs text-slate-500">
              ≈ {volumes[key]} {unit} sur {String(h).replace(".", ",")} h ({MINUTES_PER_TASK[key]} min chacun)
            </span>
          </label>
        ))}
      </div>
      <p className="-mt-2 text-xs text-slate-500">
        Part du temps de prospection pour chaque canal, relances comprises.
        {sum !== 100 && sum > 0 && <span className="font-medium text-amber-700"> Total actuel : {sum} % — ramené à 100 % à l&apos;enregistrement ({m.CALL} / {m.EMAIL} / {m.LINKEDIN}).</span>}
      </p>
      <div className="flex flex-wrap items-end gap-4 text-sm">
        <label className="flex flex-col gap-1">
          <span className="font-medium text-slate-700">Prospection par jour</span>
          <span className="flex items-center gap-1">
            <input type="number" inputMode="decimal" step="any" name="hours" value={hours} onChange={(e) => setHours(e.target.value)} className={`${input} w-20`} /> h (max{" "}
            {MAX_PROSPECT_HOURS})
          </span>
          {Number(hours.replace(",", ".")) > MAX_PROSPECT_HOURS && <span className="text-xs font-medium text-amber-700">Sera limité à {MAX_PROSPECT_HOURS} h.</span>}
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium text-slate-700">Début de journée</span>
          <input type="time" name="dayStart" defaultValue={capacity.dayStart} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium text-slate-700">Fin de journée (au plus tard {LATEST_END})</span>
          <input type="time" name="dayEnd" defaultValue={capacity.dayEnd} className={input} />
        </label>
        <label className="flex items-center gap-2 pb-2">
          <input type="checkbox" name="auto" defaultChecked={capacity.auto} />
          Préparer ma journée automatiquement
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={pending} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60">
          {pending ? "Enregistrement…" : "Enregistrer et recalculer ma journée"}
        </button>
      </div>
      {result && (
        <p role="status" className={`rounded-lg border px-3 py-2 text-sm ${result.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-700"}`}>
          {result.text}
        </p>
      )}
    </form>
  );
}

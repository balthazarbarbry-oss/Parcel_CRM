"use client";

import { Check } from "lucide-react";
import { DatePresetChips, TimePresetChips } from "@/components/DateFields";
import { localDay, localWorkday } from "@/lib/dates";
import { NEXT_STEP_LABELS, type NextStep, type NextStepKind } from "@/lib/outcomes";

/**
 * « Et ensuite » : la suite qu'on ajoute à n'importe quel résultat, en un clic et à plusieurs (rappeler à une heure précise, envoyer un mail,
 * la documentation, un message LinkedIn). Rien n'est choisi par défaut : un résultat seul garde son automatisation habituelle.
 */
const KINDS: { kind: NextStepKind; icon: string; on: string }[] = [
  { kind: "CALL", icon: "📞", on: "border-violet-600 bg-violet-600 text-white" },
  { kind: "EMAIL", icon: "✉️", on: "border-red-600 bg-red-600 text-white" },
  { kind: "DOCS", icon: "📄", on: "border-amber-600 bg-amber-600 text-white" },
  { kind: "LINKEDIN", icon: "💬", on: "border-blue-950 bg-brand text-on-brand" },
];

/** Valeur par défaut d'une suite qu'on vient de cocher : rappel demain 10 h, le reste aujourd'hui. */
export function defaultStep(kind: NextStepKind): NextStep {
  return kind === "CALL" ? { kind, date: localWorkday(1), time: "10:00" } : { kind, date: localDay(0) };
}

export const serializeSteps = (steps: NextStep[]) => JSON.stringify(steps);

export function NextStepsBar({
  steps,
  onChange,
  label = "Et ensuite",
  expanded = false,
}: {
  steps: NextStep[];
  onChange: (steps: NextStep[]) => void;
  label?: string;
  /** Pop-up « à suivre » : chaque suite choisie affiche sa date (et son heure pour un rappel). Sinon : seulement pour le rappel. */
  expanded?: boolean;
}) {
  const has = (k: NextStepKind) => steps.some((s) => s.kind === k);
  const toggle = (k: NextStepKind) => onChange(has(k) ? steps.filter((s) => s.kind !== k) : [...steps, defaultStep(k)]);
  const update = (k: NextStepKind, patch: Partial<NextStep>) => onChange(steps.map((s) => (s.kind === k ? { ...s, ...patch } : s)));

  return (
    <div className="flex flex-col gap-2" data-testid="next-steps">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</span>
        {KINDS.map(({ kind, icon, on }) => {
          const active = has(kind);
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(kind)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-semibold transition-colors ${
                active ? on : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {active ? <Check aria-hidden className="h-3.5 w-3.5" /> : <span aria-hidden>{icon}</span>}
              {NEXT_STEP_LABELS[kind]}
            </button>
          );
        })}
      </div>
      {steps
        .filter((s) => expanded || s.kind === "CALL")
        .map((s) => (
          <div key={s.kind} className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-slate-800">{NEXT_STEP_LABELS[s.kind]}</span>
              <input
                type="date"
                value={s.date ?? ""}
                onChange={(e) => update(s.kind, { date: e.target.value || undefined })}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                aria-label={`Jour : ${NEXT_STEP_LABELS[s.kind]}`}
              />
              {(s.kind === "CALL" || s.time) && (
                <input
                  type="time"
                  value={s.time ?? ""}
                  onChange={(e) => update(s.kind, { time: e.target.value || undefined })}
                  className="rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
                  aria-label={`Heure : ${NEXT_STEP_LABELS[s.kind]}`}
                />
              )}
              <input
                value={s.note ?? ""}
                onChange={(e) => update(s.kind, { note: e.target.value || undefined })}
                placeholder="Consigne (optionnelle)"
                className="min-w-[160px] flex-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <DatePresetChips onPick={(day) => update(s.kind, { date: day })} />
              {s.kind === "CALL" && <TimePresetChips active={s.time ?? null} onPick={(time) => update(s.kind, { time })} />}
            </div>
          </div>
        ))}
    </div>
  );
}

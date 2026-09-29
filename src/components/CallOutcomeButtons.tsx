"use client";

import { useState, useTransition } from "react";
import { format } from "date-fns";
import { completeCallOutcome, logCallOutcome } from "@/app/actions";

const iconBtn =
  "h-7 w-7 rounded flex items-center justify-center text-sm font-bold text-white transition-colors shrink-0 disabled:opacity-40";

const labeledBtn =
  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-white transition-colors disabled:opacity-40 shrink-0";

type Props =
  | { entryId: string; companyId?: undefined; contactId?: undefined; variant?: "compact" | "labeled" }
  | { entryId?: undefined; companyId: string; contactId?: string | null; variant?: "compact" | "labeled" };

export function CallOutcomeButtons(props: Props) {
  const { variant = "compact" } = props;
  const [mode, setMode] = useState<"idle" | "answered" | "notInterested">("idle");
  const [pending, startTransition] = useTransition();
  const labeled = variant === "labeled";

  function run(outcome: "NO_ANSWER" | "ANSWERED" | "NOT_INTERESTED", formData: FormData) {
    const entryId = props.entryId;
    if (entryId) return completeCallOutcome(entryId, outcome, formData);
    // Props guarantees companyId is set whenever entryId is absent.
    return logCallOutcome(props.companyId as string, props.contactId ?? null, outcome, formData);
  }

  function fireNoAnswer() {
    startTransition(async () => {
      await run("NO_ANSWER", new FormData());
    });
  }

  if (mode === "answered" || mode === "notInterested") {
    const answered = mode === "answered";
    const defaultDate = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 2);
      return format(d, "yyyy-MM-dd");
    })();

    return (
      <form
        action={(formData: FormData) =>
          startTransition(async () => {
            await run(answered ? "ANSWERED" : "NOT_INTERESTED", formData);
            setMode("idle");
          })
        }
        onClick={(e) => e.stopPropagation()}
        className={`flex flex-col gap-1.5 rounded-md border p-2 text-xs w-full ${labeled ? "" : "min-w-[220px]"} ${
          answered ? "border-emerald-300 bg-emerald-50" : "border-red-300 bg-red-50"
        }`}
      >
        <textarea
          name="detail"
          rows={2}
          required={answered}
          placeholder={answered ? "Détail de la réponse…" : "Raison (optionnel)…"}
          className="rounded border border-black/15 px-2 py-1 text-xs bg-white"
        />
        {answered && (
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 shrink-0">Call de démo</span>
            <input type="date" name="date" required defaultValue={defaultDate} className="rounded border border-black/15 px-2 py-1 text-xs bg-white flex-1" />
            <input type="time" name="time" required defaultValue="10:00" className="rounded border border-black/15 px-2 py-1 text-xs bg-white w-24" />
          </div>
        )}
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={pending}
            className={`rounded text-white px-2 py-1 text-xs font-semibold disabled:opacity-60 ${
              answered ? "bg-emerald-600 hover:bg-emerald-700" : "bg-red-600 hover:bg-red-700"
            }`}
          >
            {answered ? "Planifier le call de démo" : "Confirmer"}
          </button>
          <button type="button" onClick={() => setMode("idle")} className="text-slate-500 hover:underline">
            Annuler
          </button>
        </div>
      </form>
    );
  }

  if (labeled) {
    return (
      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">Résultat de l&apos;appel</span>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pending} onClick={() => setMode("answered")} className={`${labeledBtn} bg-emerald-600 hover:bg-emerald-700`}>
            ✓ Répondu
          </button>
          <button type="button" disabled={pending} onClick={fireNoAnswer} className={`${labeledBtn} bg-amber-500 hover:bg-amber-600`}>
            ⟳ Pas de réponse
          </button>
          <button type="button" disabled={pending} onClick={() => setMode("notInterested")} className={`${labeledBtn} bg-red-600 hover:bg-red-700`}>
            ✕ Pas intéressé
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={pending}
        onClick={() => setMode("answered")}
        title="Répondu"
        aria-label="Répondu"
        className={`${iconBtn} bg-emerald-500 hover:bg-emerald-600`}
      >
        ✓
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={fireNoAnswer}
        title="Pas de réponse (relance planifiée automatiquement)"
        aria-label="Pas de réponse"
        className={`${iconBtn} bg-amber-500 hover:bg-amber-600`}
      >
        ⟳
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => setMode("notInterested")}
        title="Pas intéressé"
        aria-label="Pas intéressé"
        className={`${iconBtn} bg-red-500 hover:bg-red-600`}
      >
        ✕
      </button>
    </div>
  );
}

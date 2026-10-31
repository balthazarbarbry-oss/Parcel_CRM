"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addDays, format } from "date-fns";
import { planCycleTask } from "@/app/actions";
import { CYCLE, type CycleStage } from "@/lib/salesCycle";
import { btn } from "@/lib/ui";
import { errorText } from "@/lib/format";

const field = "h-8 rounded-lg border border-black/15 bg-white px-2 text-sm";

/** « Tâche datée » liée à une étape du cycle : elle remplace l'étape prévue et apparaît dans « Tâches du jour » à sa date. */
export function CycleTaskForm({ companyId, initialStage = "COLD_CALL", onDone }: { companyId: string; initialStage?: CycleStage; onDone?: (text: string) => void }) {
  const router = useRouter();
  const [stage, setStage] = useState<CycleStage>(initialStage);
  const [day, setDay] = useState(() => format(addDays(new Date(), 30), "yyyy-MM-dd"));
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  function save() {
    setMsg(null);
    start(async () => {
      try {
        const r = await planCycleTask(companyId, stage, day, note);
        setMsg({ ok: true, text: r.text });
        setNote("");
        onDone?.(r.text);
        router.refresh();
      } catch (e) {
        setMsg({ ok: false, text: errorText(e, "Enregistrement impossible") });
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="cycle-task-form">
      <select aria-label="Étape" value={stage} onChange={(e) => setStage(e.target.value as CycleStage)} className={field}>
        {CYCLE.map((s) => (
          <option key={s.key} value={s.key}>
            {s.label}
          </option>
        ))}
      </select>
      <input aria-label="Date" type="date" value={day} min={format(new Date(), "yyyy-MM-dd")} onChange={(e) => setDay(e.target.value)} className={field} />
      <input aria-label="Note" placeholder="Note (facultative)" value={note} onChange={(e) => setNote(e.target.value)} className={`${field} min-w-0 flex-1`} />
      <button type="button" onClick={save} disabled={pending || !day} className={btn("primary", "sm")}>
        Planifier
      </button>
      {msg && <span className={msg.ok ? "text-emerald-700" : "text-red-700"} role="status">{msg.ok ? `✓ ${msg.text}` : msg.text}</span>}
    </div>
  );
}

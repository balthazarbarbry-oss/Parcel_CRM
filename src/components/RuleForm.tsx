"use client";

import { useState, useTransition } from "react";
import { createRule } from "@/app/actions";
import { errorText } from "@/lib/format";

type Option = { value: string; label: string };

/** Nouvelle automatisation : « Quand <déclencheur>, alors <action> », avec seulement les réglages utiles à l'action choisie. */
export function RuleForm({ triggers, actions, taskTypes, statuses, users }: { triggers: Option[]; actions: Option[]; taskTypes: Option[]; statuses: Option[]; users: Option[] }) {
  const [action, setAction] = useState(actions[0]?.value ?? "CREATE_TASK");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const field = "rounded-md border border-black/15 bg-white px-3 py-2 text-sm";
  return (
    <form
      action={(fd) =>
        start(async () => {
          setError(null);
          try {
            await createRule(fd);
          } catch (e) {
            setError(errorText(e, "Enregistrement impossible"));
          }
        })
      }
      className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
    >
      <input name="name" required placeholder="Nom (ex. Mail de suivi après le passage en test)" className={field} />
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Quand</span>
        <select name="when" className={`${field} min-w-0 flex-1`}>
          {triggers.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </label>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Alors</span>
        <select name="action" value={action} onChange={(e) => setAction(e.target.value)} className={field}>
          {actions.map((a) => (
            <option key={a.value} value={a.value}>{a.label}</option>
          ))}
        </select>
      </label>
      {action === "CREATE_TASK" && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select name="type" className={field}>
            {taskTypes.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
          <span>dans</span>
          <input name="days" type="number" min={0} max={60} defaultValue={1} className={`${field} w-20`} />
          <span>jour(s) ouvré(s), pour</span>
          <select name="owner" className={field}>
            <option value="owner">le responsable de la fiche</option>
            <option value="actor">la personne qui a agi</option>
            {users.map((u) => (
              <option key={u.value} value={u.value}>{u.label}</option>
            ))}
          </select>
          <input name="notes" placeholder="Consigne de la tâche (facultatif)" className={`${field} min-w-[220px] flex-1`} />
        </div>
      )}
      {action === "SET_STATUS" && (
        <select name="status" className={`${field} self-start`}>
          {statuses.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      )}
      {action === "ADD_TAG" && <input name="tag" required placeholder="Tag à ajouter" className={`${field} self-start`} />}
      {action === "ASSIGN_TO" && (
        <select name="userId" className={`${field} self-start`}>
          {users.map((u) => (
            <option key={u.value} value={u.value}>{u.label}</option>
          ))}
        </select>
      )}
      {action === "NOTIFY" && <input name="text" placeholder="Message (facultatif)" className={field} />}
      <div className="flex items-center gap-3">
        <button disabled={pending} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-60">
          {pending ? "Enregistrement…" : "Ajouter l'automatisation"}
        </button>
        {error && <span className="text-sm text-red-700">{error}</span>}
      </div>
    </form>
  );
}

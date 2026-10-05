"use client";

import { useState } from "react";
import { createCalendarEntry } from "@/app/actions";
import { CompanyPicker } from "@/components/CompanyPicker";
import { DateField, TimeField } from "@/components/DateFields";
import { voletLabels, voletOrder } from "@/lib/labels";
import type { Volet } from "@/generated/prisma";

const darkInput = "rounded-md bg-white text-slate-900 placeholder:text-slate-400 border-0 px-3 py-2 text-sm";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span className="font-medium text-blue-100">{label}</span>
      {children}
    </label>
  );
}

export function AddActionForm({
  users,
  defaultOwnerId,
  typeOptions,
}: {
  users: { id: string; displayName: string }[];
  defaultOwnerId?: string;
  typeOptions: [string, string][];
}) {
  const [volet, setVolet] = useState<Volet>("SALES");
  const showType = volet !== "TECH";

  return (
    <form action={createCalendarEntry} className="flex flex-wrap gap-2 items-end">
      <CompanyPicker />
      <Field label="Assigné à">
        <select name="ownerId" className={darkInput} defaultValue={defaultOwnerId}>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.displayName}</option>
          ))}
        </select>
      </Field>
      {users.length > 1 && (
        <fieldset className="flex flex-col gap-1 text-xs">
          <legend className="mb-1 font-medium text-blue-100">Avec aussi</legend>
          <div className="flex flex-wrap gap-x-3 gap-y-1 rounded-md bg-white/10 px-2 py-2">
            {users.map((u) => (
              <label key={u.id} className="flex items-center gap-1 text-white">
                <input type="checkbox" name="participantIds" value={u.id} /> {u.displayName}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <Field label="Date">
        <DateField name="date" required dark className={darkInput} />
      </Field>
      <Field label="Heure">
        <TimeField name="time" className={darkInput} />
      </Field>
      <Field label="Pôle">
        <select name="volet" className={darkInput} value={volet} onChange={(e) => setVolet(e.target.value as Volet)}>
          {voletOrder.map((v) => (
            <option key={v} value={v}>{voletLabels[v]}</option>
          ))}
        </select>
      </Field>
      {showType ? (
        <Field label="Type">
          <select name="type" className={darkInput} defaultValue="DEMO">
            {typeOptions.map(([value, l]) => (
              <option key={value} value={value}>{l}</option>
            ))}
          </select>
        </Field>
      ) : (
        <input type="hidden" name="type" value="OTHER" />
      )}
      <Field label="Notes">
        <input name="notes" placeholder="Optionnel" className={`${darkInput} min-w-[160px]`} />
      </Field>
      <button type="submit" className="rounded-md bg-white text-blue-950 font-semibold text-sm px-4 py-2 h-[38px] hover:bg-blue-50">
        Ajouter
      </button>
    </form>
  );
}

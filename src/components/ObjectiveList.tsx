"use client";

import { useState, useTransition } from "react";
import { createProductTask, deleteProductObjective } from "@/app/actions";

type Objective = { id: string; name: string; description: string | null };
type UserOption = { id: string; displayName: string };

export function ObjectiveList({ objectives, users }: { objectives: Objective[]; users: UserOption[] }) {
  const [converting, setConverting] = useState<Objective | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border border-black/10 overflow-hidden bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-left">
            <tr>
              <th className="px-3 py-2 font-medium">Nom</th>
              <th className="px-3 py-2 font-medium">Descriptif</th>
              <th className="px-3 py-2 w-10" />
              <th className="px-3 py-2 w-10" />
            </tr>
          </thead>
          <tbody className="divide-y divide-black/10">
            {objectives.map((o) => (
              <tr key={o.id}>
                <td className="px-3 py-2 font-medium align-top">{o.name}</td>
                <td className="px-3 py-2 text-slate-600 align-top">{o.description ?? "—"}</td>
                <td className="px-3 py-2 align-top">
                  <button
                    type="button"
                    onClick={() => setConverting(o)}
                    title="Transformer en tâche"
                    aria-label="Transformer en tâche"
                    className="h-7 w-7 rounded-md bg-blue-950 text-white flex items-center justify-center hover:bg-blue-900"
                  >
                    →
                  </button>
                </td>
                <td className="px-3 py-2 align-top">
                  <form action={deleteProductObjective.bind(null, o.id)}>
                    <button className="text-red-600 text-xs hover:underline">Suppr.</button>
                  </form>
                </td>
              </tr>
            ))}
            {objectives.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-4 text-slate-500 text-center">Aucun objectif.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {converting && (
        <div className="rounded-lg bg-blue-950 p-4 flex flex-col gap-2">
          <h3 className="text-white font-semibold">Nouvelle tâche depuis « {converting.name} »</h3>
          <form
            action={(formData: FormData) => {
              startTransition(async () => {
                await createProductTask(formData);
                setConverting(null);
              });
            }}
            className="flex flex-col gap-2"
          >
            <input name="title" required defaultValue={converting.name} className="rounded-md bg-white text-slate-900 px-3 py-2 text-sm border-0" />
            <textarea
              name="description"
              rows={3}
              defaultValue={converting.description ?? ""}
              className="rounded-md bg-white text-slate-900 px-3 py-2 text-sm border-0"
            />
            {users.length > 0 && (
              <select name="ownerId" defaultValue="" className="rounded-md bg-white text-slate-900 px-3 py-2 text-sm border-0 self-start">
                <option value="">Sans responsable</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            )}
            <div className="flex items-center gap-3">
              <button type="submit" disabled={pending} className="rounded-md bg-white text-blue-950 font-semibold text-sm px-4 py-2 hover:bg-blue-50 disabled:opacity-60">
                Ajouter
              </button>
              <button type="button" onClick={() => setConverting(null)} className="text-blue-100 text-sm hover:underline">
                Annuler
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { addCompetitorOption, setCompanyCompetitors } from "@/app/actions";

/**
 * Pop-up « Quel concurrent utilise-t-il ? » : on coche un ou plusieurs concurrents (Ask Dialog, iAdvize…), on peut en ajouter un à la liste.
 * Les concurrents sont enregistrés sur la fiche ; « Ce n'est pas un concurrent » les retire tous.
 */
export function CompetitorDialog({
  companyId,
  companyName,
  current,
  options,
  onClose,
  onSaved,
}: {
  companyId: string;
  companyName: string;
  current: string[];
  options: string[];
  onClose: () => void;
  onSaved: (names: string[]) => void;
}) {
  const [selected, setSelected] = useState<string[]>(current);
  const [list, setList] = useState<string[]>(() => [...options, ...current.filter((c) => !options.includes(c))]);
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toggle = (name: string) => setSelected((s) => (s.includes(name) ? s.filter((x) => x !== name) : [...s, name]));

  function save(names: string[]) {
    setError(null);
    startTransition(async () => {
      try {
        onSaved(await setCompanyCompetitors(companyId, names));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Enregistrement impossible");
      }
    });
  }

  function add() {
    const name = newName.trim();
    if (!name) return;
    setError(null);
    startTransition(async () => {
      try {
        if (!list.some((l) => l.toLowerCase() === name.toLowerCase())) await addCompetitorOption(name);
        setList((l) => (l.some((x) => x.toLowerCase() === name.toLowerCase()) ? l : [...l, name]));
        setSelected((s) => (s.includes(name) ? s : [...s, name]));
        setNewName("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Ajout impossible");
      }
    });
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 backdrop-blur-[2px] p-4 sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Concurrent" className="w-full max-w-md rounded-xl bg-white shadow-2xl">
        <div className="rounded-t-xl border-b border-amber-900/20 bg-amber-900 px-6 py-4 text-white">
          <h2 className="text-lg font-bold">Quel concurrent utilise-t-il ?</h2>
          <p className="text-sm text-amber-100">{companyName}</p>
        </div>
        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="flex flex-wrap gap-2">
            {list.map((name) => {
              const on = selected.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => toggle(name)}
                  aria-pressed={on}
                  className={`rounded-full border-2 px-4 py-1.5 text-sm font-semibold transition-colors ${
                    on ? "border-amber-900 bg-amber-900 text-white" : "border-amber-900/30 bg-amber-50 text-amber-950 hover:bg-amber-100"
                  }`}
                >
                  {on && "✓ "}
                  {name}
                </button>
              );
            })}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Autre concurrent à ajouter à la liste" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <button disabled={pending || !newName.trim()} className="shrink-0 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-50">
              Ajouter
            </button>
          </form>
          {error && <p className="text-sm font-medium text-red-600">{error}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={pending || selected.length === 0}
              onClick={() => save(selected)}
              className="rounded-lg bg-amber-900 px-5 py-2 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              {pending ? "Enregistrement…" : "Valider"}
            </button>
            <button type="button" onClick={onClose} className="text-sm text-slate-600 hover:underline">
              Annuler
            </button>
            {current.length > 0 && (
              <button type="button" disabled={pending} onClick={() => save([])} className="ml-auto text-sm text-red-700 hover:underline">
                Ce n&apos;est pas un concurrent
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

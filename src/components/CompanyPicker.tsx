"use client";

import { useEffect, useState } from "react";

type Result = { id: string; name: string; city: string | null; contacts: { id: string; name: string }[] };

const input = "rounded-md bg-white text-slate-900 placeholder:text-slate-400 border-0 px-3 py-2 text-sm";

export function CompanyPicker() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [selected, setSelected] = useState<Result | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (selected || query.trim().length < 2) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/companies/search?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((data) => {
          setResults(data);
          setOpen(true);
        })
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, selected]);

  return (
    <>
      <label className="flex flex-col gap-1 text-xs relative">
        <span className="font-medium text-blue-100">Tâche</span>
        <input type="hidden" name="companyId" value={selected?.id ?? ""} required />
        <input
          className={`${input} min-w-[220px]`}
          placeholder="Rechercher une entreprise…"
          value={selected ? selected.name : query}
          onChange={(e) => {
            setSelected(null);
            setQuery(e.target.value);
          }}
          required
        />
        {open && !selected && results.length > 0 && (
          <ul className="absolute top-full left-0 z-20 mt-1 w-72 max-h-64 overflow-y-auto rounded-md border border-slate-300 bg-white shadow-lg text-sm">
            {results.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="w-full text-left px-3 py-2 hover:bg-blue-50"
                  onClick={() => {
                    setSelected(r);
                    setOpen(false);
                  }}
                >
                  {r.name}
                  {r.city && <span className="text-slate-500"> · {r.city}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </label>
      <label className="flex flex-col gap-1 text-xs order-last">
        <span className="font-medium text-blue-100">Contact (optionnel)</span>
        <select name="contactId" className={`${input} min-w-[180px]`} defaultValue="" key={selected?.id ?? "none"}>
          <option value="">—</option>
          {selected?.contacts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

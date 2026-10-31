"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { StatusPill } from "@/components/StatusPill";
import { Search } from "lucide-react";
import { btn } from "@/lib/ui";
import type { StatusKey } from "@/lib/labels";

type Result = { id: string; name: string; city: string | null; sector: string | null; score: number | null; status: StatusKey };

export function CompanySearchBar({
  defaultValue,
  hiddenFields,
  inputClassName,
}: {
  defaultValue?: string;
  hiddenFields: { name: string; value?: string }[];
  inputClassName: string;
}) {
  const [q, setQ] = useState(defaultValue ?? "");
  const [results, setResults] = useState<Result[]>([]);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (q.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/companies/search?q=${encodeURIComponent(q.trim())}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((data: Result[]) => {
          setResults(data);
          setOpen(true);
        })
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  return (
    <form action="/companies" className="flex items-center gap-2 w-full">
      {hiddenFields.map((f) => f.value && <input key={f.name} type="hidden" name={f.name} value={f.value} />)}
      <div ref={containerRef} className="relative flex-1">
        <input
          name="q"
          data-page-search
          aria-label="Rechercher dans les entreprises"
          value={q}
          onChange={(e) => {
            const val = e.target.value;
            setQ(val);
            if (val.trim().length < 2) {
              setResults([]);
              setOpen(false);
            }
          }}
          onFocus={() => results.length > 0 && setOpen(true)}
          autoComplete="off"
          placeholder="Rechercher (nom, secteur, ville, SIREN, site, tag, contact, email…)"
          className={inputClassName}
        />
        {open && results.length > 0 && (
          <ul className="absolute top-full left-0 z-20 mt-1 w-full max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg text-sm">
            {results.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/companies/${r.id}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-blue-50"
                  onClick={() => setOpen(false)}
                >
                  <span className="truncate">
                    <span className="font-medium">{r.name}</span>
                    {(r.sector || r.city) && (
                      <span className="text-slate-500"> · {[r.sector, r.city].filter(Boolean).join(" · ")}</span>
                    )}
                  </span>
                  <StatusPill k={r.status} tiny className="shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      <button className={btn("secondary")}>
        <Search aria-hidden className="h-4 w-4" />
        Rechercher
      </button>
    </form>
  );
}

"use client";

import { LoaderCircle, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

/** Recherche des listes Entreprises et Pipeline : la liste se filtre pendant la frappe, sans bouton. */
export function CompanySearchBar({
  defaultValue,
  hiddenFields,
  inputClassName,
}: {
  defaultValue?: string;
  hiddenFields: { name: string; value?: string }[];
  inputClassName: string;
}) {
  const router = useRouter();
  const [q, setQ] = useState(defaultValue ?? "");
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const apply = (value: string) => {
    clearTimeout(timer.current);
    const params = new URLSearchParams();
    for (const f of hiddenFields) if (f.value) params.set(f.name, f.value);
    if (value.trim()) params.set("q", value.trim());
    start(() => router.replace(`/companies?${params}`, { scroll: false }));
  };

  return (
    <form
      action="/companies"
      role="search"
      className="relative min-w-0 flex-1 sm:basis-64"
      onSubmit={(e) => {
        e.preventDefault();
        apply(q);
      }}
    >
      {pending ? <LoaderCircle aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400" /> : <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />}
      <input
        type="search"
        name="q"
        data-page-search
        aria-label="Rechercher dans les entreprises"
        value={q}
        onChange={(e) => {
          const value = e.target.value;
          setQ(value);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => apply(value), 300);
        }}
        autoComplete="off"
        placeholder="Nom, secteur, ville, SIREN, site, tag, contact, email…"
        className={`${inputClassName} pl-9`}
      />
    </form>
  );
}

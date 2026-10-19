"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createCompanyGroup, setCompanyGroup } from "@/app/actions";

type Found = { id: string; name: string; city: string | null };

/**
 * Recherche d'une fiche du CRM pour les groupes : « group » rattache cette entreprise à un groupe (existant, ou créé à son nom) ;
 * « member » ajoute une marque à ce groupe.
 */
export function GroupPicker({ companyId, mode }: { companyId: string; mode: "group" | "member" }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/companies/search?q=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((d: Found[]) => setFound(d.filter((c) => c.id !== companyId).slice(0, 6)))
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, companyId]);

  const run = (job: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await job();
      if (!r.ok) return setError(r.error ?? "Impossible");
      setQ("");
      setFound([]);
      router.refresh();
    });

  const term = q.trim();
  return (
    <div className="relative flex flex-col gap-1.5">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={mode === "group" ? "Rattacher à un groupe : nom du groupe…" : "Ajouter une marque : nom de l'entreprise…"}
        aria-label={mode === "group" ? "Rechercher le groupe" : "Rechercher une marque à ajouter"}
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
        disabled={pending}
      />
      {term.length >= 2 && (
        <ul className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white text-sm shadow-sm">
          {found.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                disabled={pending}
                onClick={() => run(() => (mode === "group" ? setCompanyGroup(companyId, c.id) : setCompanyGroup(c.id, companyId)))}
                className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-slate-50"
              >
                <span className="font-medium">{c.name}</span>
                <span className="text-xs text-slate-400">{c.city}</span>
              </button>
            </li>
          ))}
          {mode === "group" && (
            <li>
              <button type="button" disabled={pending} onClick={() => run(() => createCompanyGroup(companyId, term))} className="w-full px-3 py-2 text-left font-semibold text-blue-800 hover:bg-blue-50">
                + Créer le groupe « {term} »
              </button>
            </li>
          )}
          {mode === "member" && found.length === 0 && <li className="px-3 py-2 text-slate-500">Aucune fiche trouvée.</li>}
        </ul>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

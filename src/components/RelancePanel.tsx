"use client";

import Link from "next/link";
import { differenceInCalendarDays, format } from "date-fns";
import { fr } from "date-fns/locale";
import { Check, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { deleteRelance, saveRelance, setRelanceDone } from "@/app/relance-actions";
import { errorText } from "@/lib/format";

export type RelanceItem = {
  id: string;
  day: string;
  note: string | null;
  doneAt: string | null;
  company: { id: string; name: string };
  contacts: { id: string; name: string }[];
};

type Found = { id: string; name: string; city: string | null; contacts: { id: string; name: string }[] };

const dayDate = (key: string) => new Date(`${key}T12:00`);

/**
 * Ma journée › « Relance » : les personnes à relancer, choisies à la main dans une entreprise (une ou plusieurs), pour un jour donné.
 * Une relance pas faite reste en tête, « depuis X j » ; cochée, elle passe dans « Faites aujourd'hui ».
 */
export function RelancePanel({ items, today }: { items: RelanceItem[]; today: string }) {
  const [list, patch] = useOptimistic(items, (l, p: { id: string; doneAt?: string | null; removed?: boolean }) =>
    p.removed ? l.filter((r) => r.id !== p.id) : l.map((r) => (r.id === p.id ? { ...r, doneAt: p.doneAt ?? null } : r))
  );
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const open = list.filter((r) => !r.doneAt).sort((a, b) => a.day.localeCompare(b.day));
  const due = open.filter((r) => r.day <= today);
  const later = open.filter((r) => r.day > today);
  const done = list.filter((r) => r.doneAt);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, optimistic: Parameters<typeof patch>[0]) =>
    startTransition(async () => {
      setError(null);
      patch(optimistic);
      try {
        const r = await fn();
        if (!r.ok) setError(r.error ?? "Action impossible");
      } catch (e) {
        setError(errorText(e, "Action impossible, réessaie"));
      }
    });
  const toggle = (r: RelanceItem) => run(() => setRelanceDone(r.id, !r.doneAt), { id: r.id, doneAt: r.doneAt ? null : new Date().toISOString() });
  const remove = (r: RelanceItem) => run(() => deleteRelance(r.id), { id: r.id, removed: true });

  return (
    <section className="rounded-xl border border-slate-200 bg-white" data-testid="relance-panel">
      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h2 className="font-medium">Relance</h2>
          <p className="text-xs text-slate-500">{due.length ? `${due.length} pour aujourd'hui` : done.length ? "Tout est relancé pour aujourd'hui" : "Personne à relancer aujourd'hui"}</p>
        </div>
        <button
          type="button"
          onClick={() => setAdding(!adding)}
          aria-label={adding ? "Fermer" : "Ajouter une relance"}
          title={adding ? "Fermer" : "Ajouter une relance"}
          data-testid="relance-add"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand shadow-sm transition-transform hover:scale-105 hover:bg-brand-strong active:scale-95"
        >
          {adding ? <X aria-hidden className="h-5 w-5" /> : <Plus aria-hidden className="h-5 w-5" />}
        </button>
      </div>

      {adding && <RelanceForm today={today} onDone={() => setAdding(false)} />}

      {error && (
        <p role="alert" className="mx-5 mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      {due.length === 0 && !adding ? (
        <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
          <p className="text-sm font-medium text-slate-700">{done.length ? "Toutes les relances du jour sont faites." : "Aucune relance prévue aujourd'hui."}</p>
          <button type="button" onClick={() => setAdding(true)} className="text-sm font-semibold text-blue-800 hover:underline">
            Choisir qui relancer
          </button>
        </div>
      ) : (
        <ul className="flex flex-col px-2 py-1">
          {due.map((r) => (
            <RelanceRow key={r.id} r={r} today={today} onToggle={toggle} onRemove={remove} />
          ))}
        </ul>
      )}
      {later.length > 0 && (
        <div className="px-2">
          <p className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">À venir · {later.length}</p>
          <ul>
            {later.map((r) => (
              <RelanceRow key={r.id} r={r} today={today} onToggle={toggle} onRemove={remove} />
            ))}
          </ul>
        </div>
      )}
      {done.length > 0 && (
        <div className="px-2">
          <p className="px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Faites aujourd&apos;hui · {done.length}</p>
          <ul>
            {done.map((r) => (
              <RelanceRow key={r.id} r={r} today={today} onToggle={toggle} onRemove={remove} />
            ))}
          </ul>
        </div>
      )}
      <div className="h-2" />
    </section>
  );
}

function RelanceRow({ r, today, onToggle, onRemove }: { r: RelanceItem; today: string; onToggle: (r: RelanceItem) => void; onRemove: (r: RelanceItem) => void }) {
  const done = !!r.doneAt;
  const late = !done && r.day < today ? differenceInCalendarDays(dayDate(today), dayDate(r.day)) : 0;
  const future = !done && r.day > today;
  return (
    <li className={`group flex items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-slate-50 ${done ? "opacity-60" : ""}`} data-testid="relance-row">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `Rouvrir la relance ${r.company.name}` : `Marquer la relance ${r.company.name} comme faite`}
        onClick={() => onToggle(r)}
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-2 ring-inset transition-all ${done ? "bg-emerald-500 text-white ring-emerald-500" : "ring-slate-400 hover:bg-slate-100"}`}
      >
        {done && <Check aria-hidden className="h-3.5 w-3.5" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        <Link href={`/companies/${r.company.id}`} className={`block truncate text-sm font-medium hover:underline ${done ? "text-slate-400 line-through" : "text-slate-900"}`}>
          {r.company.name}
        </Link>
        <span className="mt-0.5 block truncate text-xs text-slate-600">{r.contacts.map((c) => c.name).join(" · ")}</span>
        {(r.note || late > 0 || future) && (
          <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
            {late > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-inset ring-amber-200">
                <RotateCcw aria-hidden className="h-3 w-3" /> Depuis {late} j
              </span>
            )}
            {future && <span className="first-letter:uppercase">{format(dayDate(r.day), "EEE d MMM", { locale: fr })}</span>}
            {r.note && <span className="truncate">{r.note}</span>}
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={() => onRemove(r)}
        aria-label={`Supprimer la relance ${r.company.name}`}
        title="Supprimer"
        className="rounded-md p-1 text-slate-400 opacity-0 transition-opacity hover:bg-slate-100 hover:text-red-700 focus:opacity-100 group-hover:opacity-100"
      >
        <Trash2 aria-hidden className="h-4 w-4" />
      </button>
    </li>
  );
}

/** Choix de l'entreprise, puis des personnes à relancer (au moins une), du jour et d'une note facultative. */
function RelanceForm({ today, onDone }: { today: string; onDone: () => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [company, setCompany] = useState<Found | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (company || query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/companies/search?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((data: Found[]) => setResults(Array.isArray(data) ? data : []))
        .catch(() => {});
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, company]);

  const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400";
  return (
    <form
      className="mx-5 mt-3 flex flex-col gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200"
      data-testid="relance-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!company) return setError("Choisis une entreprise.");
        startTransition(async () => {
          try {
            const r = await saveRelance({ companyId: company.id, contactIds: picked, day, note });
            if (!r.ok) return setError(r.error);
            onDone();
          } catch (err) {
            setError(errorText(err, "Impossible d'ajouter la relance, réessaie"));
          }
        });
      }}
    >
      {company ? (
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-semibold text-slate-900">{company.name}</span>
          <button
            type="button"
            onClick={() => {
              setCompany(null);
              setPicked([]);
            }}
            className="text-xs font-semibold text-slate-600 hover:underline"
          >
            Changer
          </button>
        </div>
      ) : (
        <div className="relative">
          <input autoFocus className={field} placeholder="Rechercher une entreprise…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Entreprise" />
          {query.trim().length >= 2 && results.length > 0 && (
            <ul className="absolute left-0 top-full z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white text-sm shadow-lg">
              {results.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-left hover:bg-slate-50"
                    onClick={() => {
                      setCompany(r);
                      setPicked(r.contacts.length === 1 ? [r.contacts[0].id] : []);
                    }}
                  >
                    <span className="font-medium text-slate-900">{r.name}</span>
                    {r.city && <span className="text-slate-500"> · {r.city}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {company && (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs font-semibold text-slate-600">Qui relancer ?</legend>
          {company.contacts.length === 0 && <p className="text-xs text-slate-500">Aucun contact sur cette fiche : ajoute-le d&apos;abord sur la fiche.</p>}
          {company.contacts.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm text-slate-800">
              <input
                type="checkbox"
                checked={picked.includes(c.id)}
                onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((id) => id !== c.id))}
                className="h-4 w-4 accent-current"
              />
              {c.name}
            </label>
          ))}
        </fieldset>
      )}

      {company && (
        <div className="flex flex-wrap gap-2">
          <input type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} className={`${field} w-auto`} aria-label="Jour de la relance" />
          <input className={`${field} min-w-0 flex-1`} placeholder="Note (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
        </div>
      )}

      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onDone} className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100">
          Annuler
        </button>
        <button
          type="submit"
          disabled={pending || !company || picked.length === 0}
          className="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-50"
        >
          {pending ? "Ajout…" : picked.length > 1 ? `Relancer ${picked.length} personnes` : "Ajouter la relance"}
        </button>
      </div>
    </form>
  );
}

"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { X } from "lucide-react";
import { quickAddEntry } from "@/app/actions";

type Company = { id: string; name: string; city: string | null; contacts: { id: string; name: string }[] };
type Kind = "DEMO" | "VISIT" | "CALL" | "OTHER";

const KINDS: { key: Kind; label: string; emoji: string; on: string }[] = [
  { key: "DEMO", label: "Démo", emoji: "🎥", on: "bg-emerald-600 text-white ring-emerald-600" },
  { key: "CALL", label: "Rappel", emoji: "📞", on: "bg-amber-500 text-white ring-amber-500" },
  { key: "VISIT", label: "Visite", emoji: "📍", on: "bg-teal-600 text-white ring-teal-600" },
  { key: "OTHER", label: "Autre", emoji: "📌", on: "bg-indigo-600 text-white ring-indigo-600" },
];

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";

/**
 * Création rapide depuis l'agenda (clic sur un créneau, ou touche N) : le jour et l'heure sont déjà remplis, il reste à dire quoi et avec qui.
 * Une démo, une visite ou un rappel concernent une entreprise ; « Autre » peut être un simple titre (point d'équipe, tâche perso).
 */
export function QuickCreate({
  dayKey,
  time,
  duration,
  users,
  defaultOwnerId,
  onClose,
  onCreated,
}: {
  dayKey: string;
  time: string;
  /** Durée choisie en balayant un créneau de la grille (sinon la durée par défaut du type). */
  duration?: number;
  users: { id: string; name: string }[];
  defaultOwnerId: string | null;
  onClose: () => void;
  onCreated: (text: string) => void;
}) {
  const [kind, setKind] = useState<Kind>("DEMO");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Company[]>([]);
  const [company, setCompany] = useState<Company | null>(null);
  const [contactId, setContactId] = useState("");
  const [title, setTitle] = useState("");
  const [day, setDay] = useState(dayKey);
  const [at, setAt] = useState(time);
  const [dur, setDur] = useState(duration ? String(duration) : "");
  const [owner, setOwner] = useState(defaultOwnerId ?? users[0]?.id ?? "");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    search.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const q = query.trim();
    if (company || q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/companies/search?q=${encodeURIComponent(q)}`, { signal: controller.signal })
        .then((r) => r.json())
        .then((d: Company[]) => setResults(d.slice(0, 6)))
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, company]);

  const needsCompany = kind !== "OTHER";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (needsCompany && !company) return setError("Choisis l'entreprise concernée.");
    if (!company && !title.trim()) return setError("Donne un titre, ou choisis une entreprise.");
    const fd = new FormData();
    fd.set("type", kind);
    fd.set("date", day);
    fd.set("time", at);
    if (dur) fd.set("duration", dur);
    if (company) fd.set("companyId", company.id);
    if (contactId) fd.set("contactId", contactId);
    if (title.trim()) fd.set("title", title.trim());
    if (notes.trim()) fd.set("notes", notes.trim());
    if (owner) fd.set("ownerId", owner);
    start(async () => {
      try {
        await quickAddEntry(fd);
        const what = KINDS.find((k) => k.key === kind)!.label;
        onCreated(`${what} ajouté${kind === "VISIT" || kind === "DEMO" ? "e" : ""} · ${format(new Date(`${day}T12:00`), "EEE d MMM", { locale: fr })} à ${at}`);
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Création impossible");
      }
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/30 p-0 backdrop-blur-[1px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form onSubmit={submit} className="flex max-h-[92vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl ring-1 ring-black/10 sm:rounded-2xl animate-[slideUp_.2s_ease-out]">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Nouvel événement</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {KINDS.map((k) => (
            <button
              key={k.key}
              type="button"
              onClick={() => setKind(k.key)}
              className={`flex flex-col items-center gap-0.5 rounded-xl px-2 py-2 text-xs font-semibold ring-1 transition-all ${kind === k.key ? `${k.on} scale-[1.03] shadow` : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
            >
              <span className="text-lg leading-none">{k.emoji}</span>
              {k.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <span className="mb-1 block text-xs font-semibold text-slate-500">Entreprise {needsCompany ? "" : "(facultatif)"}</span>
          {company ? (
            <div className="flex items-center justify-between rounded-lg bg-blue-50 px-3 py-2 text-sm ring-1 ring-blue-200">
              <span className="font-semibold text-blue-950">
                {company.name}
                {company.city && <span className="font-normal text-blue-900/60"> · {company.city}</span>}
              </span>
              <button type="button" onClick={() => { setCompany(null); setContactId(""); setQuery(""); }} aria-label="Changer d'entreprise" className="rounded p-0.5 text-blue-900/60 hover:bg-blue-100">
                <X aria-hidden className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <>
              <input ref={search} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher une entreprise ou un contact…" className={field} />
              {query.trim().length >= 2 && results.length > 0 && (
                <ul className="absolute inset-x-0 z-10 mt-1 overflow-hidden rounded-lg bg-white shadow-xl ring-1 ring-black/10">
                  {results.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setCompany(c);
                          setContactId(c.contacts[0]?.id ?? "");
                          setResults([]);
                        }}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                      >
                        <span className="font-medium">{c.name}</span>
                        <span className="text-xs text-slate-400">{c.city}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        {company && company.contacts.length > 0 && (
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">Contact</span>
            <select value={contactId} onChange={(e) => setContactId(e.target.value)} className={field}>
              <option value="">—</option>
              {company.contacts.map((k) => (
                <option key={k.id} value={k.id}>{k.name}</option>
              ))}
            </select>
          </label>
        )}

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">{company ? "Objet (facultatif)" : "Titre"}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={company ? "Ex. présentation du module IA" : "Ex. point d'équipe, déjeuner client…"} className={field} />
        </label>

        <div className="grid grid-cols-3 gap-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">Jour</span>
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} required className={field} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">Heure</span>
            <input type="time" value={at} step={900} onChange={(e) => setAt(e.target.value)} required className={field} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">Durée</span>
            <select value={dur} onChange={(e) => setDur(e.target.value)} className={field}>
              <option value="">Par défaut</option>
              {[...new Set([15, 30, 45, 60, 90, 120, ...(duration ? [duration] : [])])].sort((a, b) => a - b).map((m) => (
                <option key={m} value={m}>{m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}`}</option>
              ))}
            </select>
          </label>
        </div>

        {users.length > 1 && (
          <div>
            <span className="mb-1 block text-xs font-semibold text-slate-500">Pour</span>
            <div className="flex flex-wrap gap-1.5">
              {users.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setOwner(u.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${owner === u.id ? "bg-blue-950 text-white ring-blue-950" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
                >
                  {u.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">Notes</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Facultatif" className={`${field} resize-none`} />
        </label>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <p className="-mt-1 text-xs text-slate-400">
          {kind === "DEMO" || kind === "VISIT" || kind === "OTHER" ? "Envoyé dans Google Agenda s'il est connecté." : "Le rappel passera en tête de la journée à cette heure-là."}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
            Annuler
          </button>
          <button type="submit" disabled={pending} className="rounded-lg bg-blue-950 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50">
            {pending ? "Création…" : "Créer"}
          </button>
        </div>
      </form>
    </div>
  );
}

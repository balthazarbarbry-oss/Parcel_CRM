"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { X } from "lucide-react";
import { quickAddEntry } from "@/app/actions";
import { PeoplePicker } from "./PeoplePicker";
import { MINUTES_PER_TASK } from "@/lib/agendaPlan";
import { CHANNELS, durationText, SESSION_DEFAULT_MIN, SESSION_LABELS, sessionCountLabel } from "@/lib/dayRules";
import type { Channel } from "@/lib/outcomes";
import { errorText } from "@/lib/format";
import { AGENDA_CATEGORY_LABELS, OTHER_CATEGORIES, isAgendaCategory, type AgendaCategory, type Hue } from "@/lib/agendaColors";
import { TODO_HUES } from "@/lib/todos";
import { HUE_SOLID } from "./agendaStyle";
import { CategoryPicker, ColorSwatches } from "./ColorPicker";

type Company = { id: string; name: string; city: string | null; contacts: { id: string; name: string }[] };
/** Une catégorie de l'agenda (groupes Clients, Admin, Perso), ou un créneau pour une tâche, un appel de suivi, une session de prospection. */
type Kind = AgendaCategory | "TASK" | "CALL" | "SESSION";
const OTHER_KINDS: { key: Kind; label: string; on: string }[] = [
  { key: "TASK", label: "Tâche", on: "bg-slate-700 text-white ring-slate-700" },
  { key: "CALL", label: "Appel de Suivi", on: "bg-amber-500 text-white ring-amber-500" },
  { key: "SESSION", label: "Prospection", on: "bg-violet-600 text-white ring-violet-600" },
];
const kindLabel = (k: Kind) => (isAgendaCategory(k) ? AGENDA_CATEGORY_LABELS[k] : OTHER_KINDS.find((x) => x.key === k)!.label);
/** Rendez-vous sans entreprise obligatoire (titre d'abord) ; ceux de Perso n'en ont jamais. */
const FREE: Kind[] = ["CLIENT", "EXPERT", "SPORT", "TRAJET", "PERSO"];
const PERSONAL: Kind[] = ["SPORT", "TRAJET", "PERSO"];
const CHANNEL_ON: Record<Channel, string> = {
  CALL: "bg-violet-600 text-white ring-violet-600",
  EMAIL: "bg-rose-600 text-white ring-rose-600",
  LINKEDIN: "bg-sky-600 text-white ring-sky-600",
  WHATSAPP: "bg-green-600 text-white ring-green-600",
};
const CHANNEL_SHORT: Record<Channel, string> = { CALL: "Cold call", EMAIL: "Mailing", LINKEDIN: "LinkedIn", WHATSAPP: "WhatsApp" };

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";

/**
 * Création rapide depuis l'agenda (clic sur un créneau, ou touche N) : le jour et l'heure sont déjà remplis, il reste à dire quoi et avec qui.
 * Une démo ou un appel de suivi concernent une entreprise ; « Partenaire / autre » n'en demande pas : un simple titre suffit (partenaire, professionnel du métier, point d'équipe).
 * Un Event (salon, conférence, dîner) a un titre, un lieu et le lien de son site, sans entreprise ni visio.
 */
export function QuickCreate({
  dayKey,
  time,
  duration,
  users,
  defaultOwnerId,
  colors,
  todos = [],
  onClose,
  onCreated,
}: {
  dayKey: string;
  time: string;
  /** Durée choisie en balayant un créneau de la grille (sinon la durée par défaut du type). */
  duration?: number;
  users: { id: string; name: string }[];
  defaultOwnerId: string | null;
  /** Couleur de chaque catégorie (réglage d'équipe). */
  colors: Record<AgendaCategory, Hue>;
  /** Tâches de la liste « À faire » encore à faire (créneau réservé à une tâche). */
  todos?: { id: string; title: string; category: string }[];
  onClose: () => void;
  onCreated: (text: string) => void;
}) {
  const [kind, setKind] = useState<Kind>("DEMO");
  const [todoId, setTodoId] = useState("");
  const [channel, setChannel] = useState<Channel>("CALL");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Company[]>([]);
  const [company, setCompany] = useState<Company | null>(null);
  const [contactId, setContactId] = useState("");
  const [title, setTitle] = useState("");
  const [day, setDay] = useState(dayKey);
  const [at, setAt] = useState(time);
  const [dur, setDur] = useState(duration ? String(duration) : "");
  const [owner, setOwner] = useState(defaultOwnerId ?? users[0]?.id ?? "");
  const [others, setOthers] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [place, setPlace] = useState("");
  const [site, setSite] = useState("");
  // Visio Google Meet créée avec l'événement (lien noté dessus et copié).
  const [meet, setMeet] = useState(false);
  // Couleur choisie pour cet événement (vide : celle de sa catégorie).
  const [color, setColor] = useState<Hue | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Événement créé mais sans lien Meet : la fenêtre reste ouverte pour dire pourquoi (au lieu d'une confirmation qui s'efface).
  const [createdOnly, setCreatedOnly] = useState(false);
  const [pending, start] = useTransition();
  const search = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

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

  const isSession = kind === "SESSION";
  const isEvent = kind === "EVENT";
  const isTask = kind === "TASK";
  const free = FREE.includes(kind);
  const personal = PERSONAL.includes(kind);
  const needsCompany = kind === "DEMO" || kind === "CALL";
  const category = isAgendaCategory(kind) ? kind : null;
  const todo = todos.find((t) => t.id === todoId) ?? null;
  const fallbackHue = category ? colors[category] : isTask ? (TODO_HUES[todo?.category ?? ""] ?? null) : null;
  const sessionMin = Number(dur) || SESSION_DEFAULT_MIN;

  // Un partenaire ou un Event n'ont pas d'entreprise à chercher : on écrit directement avec qui, ou le titre.
  useEffect(() => {
    if (FREE.includes(kind) || kind === "EVENT") titleRef.current?.focus();
    else if (kind !== "SESSION" && kind !== "TASK") search.current?.focus();
  }, [kind]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (createdOnly) return onClose();
    setError(null);
    if (needsCompany && !company) return setError("Choisis l'entreprise concernée.");
    if (isTask && !todo) return setError("Choisis la tâche.");
    if (isEvent && !title.trim()) return setError("Donne un titre à l'Event.");
    if (!isSession && !isTask && !company && !title.trim()) return setError(personal ? "Donne un titre." : free ? "Indique avec qui (un nom suffit)." : "Donne un titre, ou choisis une entreprise.");
    const fd = new FormData();
    fd.set("type", kind === "DEMO" ? "DEMO" : isEvent ? "VISIT" : kind === "CALL" ? "CALL" : "OTHER");
    if ((OTHER_CATEGORIES as readonly string[]).includes(kind)) fd.set("category", kind);
    if (isTask && todo) fd.set("todoId", todo.id);
    if (color && kind !== "CALL" && !isSession) fd.set("color", color);
    if (isSession) fd.set("session", channel);
    fd.set("date", day);
    fd.set("time", at);
    if (dur) fd.set("duration", dur);
    if (company && !isEvent && !personal && !isTask) fd.set("companyId", company.id);
    if (contactId && !isEvent && !personal && !isTask) fd.set("contactId", contactId);
    if (title.trim() && !isTask) fd.set("title", title.trim());
    if (isEvent) {
      fd.set("location", place);
      fd.set("siteUrl", site);
    }
    if (notes.trim()) fd.set("notes", notes.trim());
    if (owner) fd.set("ownerId", owner);
    fd.set("participantIds", others.join(","));
    if (meet && !isSession && !isEvent && !isTask) fd.set("meet", "on");
    start(async () => {
      try {
        const res = await quickAddEntry(fd);
        const when = `${format(new Date(`${day}T12:00`), "EEE d MMM", { locale: fr })} à ${at}`;
        if (isSession)
          onCreated(`${SESSION_LABELS[channel].label} ajoutée · ${when} · ${sessionCountLabel(channel, sessionMin)}${res.added ? ` (${res.added} nouveaux prospects ajoutés)` : ""}`);
        else {
          const what = isTask ? `Créneau pour « ${todo?.title} »` : kindLabel(kind);
          if (res.meetLink) navigator.clipboard?.writeText(res.meetLink).catch(() => {});
          onCreated(`${what} ajouté · ${when}${res.meetLink ? " · lien Meet créé et copié" : ""}`);
          if (res.meetError) {
            setCreatedOnly(true);
            setError(`L'événement est créé, mais pas le lien Meet : ${res.meetError}. Tu peux réessayer depuis la fiche de l'événement.`);
            return;
          }
        }
        onClose();
      } catch (err) {
        setError(errorText(err, "Création impossible"));
      }
    });
  }

  const titleField = (
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">{kind === "CLIENT" || kind === "EXPERT" ? "Avec qui ?" : isEvent || personal ? "Titre" : company ? "Objet (facultatif)" : "Titre"}</span>
          <input
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              kind === "EXPERT"
                ? "Ex. expert-comptable, avocat, mentor"
                : kind === "TRAJET"
                  ? "Ex. train Paris – Lyon"
                  : kind === "CLIENT"
                  ? "Ex. point mensuel avec Marie (Maison Lumière)"
                  : kind === "PERSO"
                    ? "Ex. rendez-vous médecin, déjeuner"
                    : kind === "SPORT"
                      ? "Ex. footing, salle de sport, padel"
                      : isEvent
                        ? "Ex. salon e-commerce, dîner de la French Tech…"
                        : company
                          ? "Ex. présentation du module IA"
                          : "Ex. point d'équipe, déjeuner client…"
            }
            className={field}
          />
        </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/30 p-0 backdrop-blur-[1px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form onSubmit={submit} className="flex max-h-[92dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl ring-1 ring-black/10 sm:rounded-2xl animate-[slideUp_.2s_ease-out]">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Nouvel événement</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <CategoryPicker
            value={category}
            colors={colors}
            color={color}
            onPick={(c) => {
              if (!c) return;
              setKind(c);
              setColor(null);
            }}
          />
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Tâche ou autre">
            {OTHER_KINDS.map((k) => (
              <button
                key={k.key}
                type="button"
                aria-pressed={kind === k.key}
                onClick={() => {
                  setKind(k.key);
                  setColor(null);
                  if (k.key === "SESSION" && !dur) setDur(String(SESSION_DEFAULT_MIN));
                }}
                className={`rounded-lg px-2 py-1.5 text-xs font-medium ring-1 transition-all ${kind === k.key ? `${k.key === "TASK" && color ? HUE_SOLID[color] : k.on} shadow` : "bg-white text-slate-500 ring-slate-200 hover:bg-slate-50"}`}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>

        {(free || isEvent) && titleField}

        {isTask && (
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-500">Tâche</span>
            {todos.length ? (
              <select value={todoId} onChange={(e) => setTodoId(e.target.value)} className={field} autoFocus data-testid="quick-todo">
                <option value="">Choisis une tâche de ta liste « À faire »…</option>
                {todos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            ) : (
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 ring-1 ring-slate-200">Aucune tâche à faire : ajoute-en une dans Ma journée › À faire.</p>
            )}
          </label>
        )}

        {isEvent && (
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-500">Lieu</span>
              <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Ex. Porte de Versailles, Paris" className={field} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-500">Lien du site</span>
              <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="https://…" className={field} />
            </label>
          </div>
        )}

        {isSession && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Canal de la session">
              {CHANNELS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={channel === c}
                  onClick={() => setChannel(c)}
                  className={`rounded-lg px-2 py-2 text-xs font-semibold ring-1 transition-all ${channel === c ? CHANNEL_ON[c] : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
                >
                  {CHANNEL_SHORT[c]}
                </button>
              ))}
            </div>
            <p className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-950 ring-1 ring-violet-200" data-testid="session-capacity">
              En {durationText(sessionMin)} : <b>{sessionCountLabel(channel, sessionMin)}</b> ({MINUTES_PER_TASK[channel]} min par fiche).
            </p>
          </div>
        )}

        {!isSession && !isEvent && !personal && !isTask && (
        <div className="relative">
          <span className="mb-1 block text-xs font-semibold text-slate-500">{needsCompany ? "Entreprise" : "Entreprise liée (facultatif)"}</span>
          {company ? (
            <div className="flex items-center justify-between rounded-lg bg-blue-50 px-3 py-2 text-sm ring-1 ring-blue-200">
              <span className="font-semibold text-slate-900">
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
        )}

        {!isSession && !isEvent && !personal && !isTask && company && company.contacts.length > 0 && (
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

        {!free && !isEvent && !isSession && !isTask && titleField}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <label className="col-span-2 block sm:col-span-1">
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
              {[...new Set([15, 30, 45, 60, 90, 120, 150, 180, 240, ...(duration ? [duration] : [])])].sort((a, b) => a - b).map((m) => (
                <option key={m} value={m}>{durationText(m)}</option>
              ))}
            </select>
          </label>
        </div>

        {kind !== "CALL" && !isSession && (
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">
              Couleur{category ? ` (par défaut : celle de « ${AGENDA_CATEGORY_LABELS[category]} »)` : isTask ? " (par défaut : celle de la catégorie de la tâche)" : ""}
            </span>
            <ColorSwatches value={color} fallback={fallbackHue} onChange={setColor} />
          </div>
        )}

        {!isSession && !isEvent && !isTask && (
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" checked={meet} onChange={(e) => setMeet(e.target.checked)} />
            Ajouter un lien Google Meet
          </label>
        )}

        <PeoplePicker people={users} owner={owner} onOwner={setOwner} others={others} onOthers={setOthers} />

        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-500">Notes</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="Facultatif" className={`${field} resize-none`} />
        </label>

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <p className="-mt-1 text-xs text-slate-400">
          {isSession
            ? "Envoyée dans Google Agenda s'il est connecté. Ce jour-là, la session fixe le volume du canal : le CRM y met les tâches dues, puis de nouveaux prospects jusqu'à la remplir."
            : isTask
              ? "Le créneau est réservé dans l'agenda, et la tâche passe à ce jour-là dans ta liste « À faire »."
              : kind === "CALL"
                ? "L'appel de suivi passera en tête de la journée à cette heure-là."
                : "Envoyé dans Google Agenda s'il est connecté."}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
            Annuler
          </button>
          {createdOnly ? (
            <button type="button" onClick={onClose} className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">
              Fermer
            </button>
          ) : (
            <button type="submit" disabled={pending} className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong disabled:opacity-50">
              {pending ? "Création…" : "Créer"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

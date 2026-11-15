"use client";

import { useEffect, useState, useTransition } from "react";
import { agendaEntryOptions, updateAgendaEntry } from "@/app/actions";
import type { AgendaEvent } from "@/lib/agendaData";
import type { AgendaPerson } from "./AgendaView";
import { PeoplePicker } from "./PeoplePicker";
import { errorText } from "@/lib/format";
import { AGENDA_CATEGORY_LABELS, type AgendaCategory, type Hue } from "@/lib/agendaColors";
import { HUE_SOLID, HUE_TONES } from "./agendaStyle";
import { ColorSwatches } from "./ColorPicker";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const label = "mb-1 block text-xs font-semibold text-slate-500";
/** Catégories d'un rendez-vous : la démo et l'Event par leur type, les autres en rendez-vous « autre » avec leur catégorie. */
type Kind = "DEMO" | "VISIT" | "CLIENT" | "PERSO" | "SPORT" | "OTHER";
const KINDS: { key: Kind; category: AgendaCategory | null }[] = [
  { key: "DEMO", category: "DEMO" },
  { key: "VISIT", category: "EVENT" },
  { key: "CLIENT", category: "CLIENT" },
  { key: "PERSO", category: "PERSO" },
  { key: "SPORT", category: "SPORT" },
  { key: "OTHER", category: null },
];

/** Modifier un événement depuis sa fiche : jour, heure, type, titre, contact, responsable et autres personnes, notes. */
export function EventEditForm({
  event,
  people,
  colors,
  onCancel,
  onSaved,
}: {
  event: AgendaEvent;
  people: AgendaPerson[];
  colors: Record<AgendaCategory, Hue>;
  onCancel: () => void;
  onSaved: (text: string) => void;
}) {
  const [opts, setOpts] = useState<Awaited<ReturnType<typeof agendaEntryOptions>> | null>(null);
  const [kind, setKind] = useState<Kind>(event.type === "DEMO" || event.type === "VISIT" ? event.type : event.category === "CLIENT" || event.category === "PERSO" || event.category === "SPORT" ? event.category : "OTHER");
  const [color, setColor] = useState<Hue | null>(event.color);
  const type = kind === "DEMO" || kind === "VISIT" ? kind : event.kind === "meeting" ? "OTHER" : (event.type ?? "OTHER");
  const category = KINDS.find((k) => k.key === kind)?.category ?? null;
  const [day, setDay] = useState(event.dayKey);
  const [time, setTime] = useState(event.time);
  const [title, setTitle] = useState(event.companyId ? "" : event.title);
  const [contactId, setContactId] = useState<string>("");
  const [ownerId, setOwnerId] = useState<string>(event.ownerId ?? "");
  const [others, setOthers] = useState<string[]>(event.participantIds);
  const [notes, setNotes] = useState(event.notes ?? "");
  const [place, setPlace] = useState(event.location ?? "");
  const [site, setSite] = useState(event.siteUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const meeting = event.kind === "meeting";

  useEffect(() => {
    let alive = true;
    agendaEntryOptions(event.id)
      .then((o) => {
        if (!alive) return;
        setOpts(o);
        setContactId(o.contactId ?? "");
      })
      .catch(() => alive && setOpts({ contacts: [], contactId: null, title: null, type: event.type ?? "OTHER", ownerId: event.ownerId }));
    return () => {
      alive = false;
    };
  }, [event.id, event.type, event.ownerId]);

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const fd = new FormData();
    fd.set("date", day);
    fd.set("time", time);
    fd.set("type", type);
    if (meeting) {
      fd.set("category", kind === "CLIENT" || kind === "PERSO" || kind === "SPORT" ? kind : "");
      fd.set("color", color ?? "");
    }
    if (!event.companyId) fd.set("title", title);
    if (event.companyId && opts) fd.set("contactId", contactId);
    fd.set("ownerId", ownerId);
    fd.set("participantIds", others.join(","));
    fd.set("notes", notes);
    if (type === "VISIT") {
      fd.set("location", place);
      fd.set("siteUrl", site);
    }
    start(async () => {
      try {
        await updateAgendaEntry(event.id, fd);
        onSaved("✓ Modifications enregistrées");
      } catch (err) {
        setError(errorText(err, "Enregistrement impossible"));
      }
    });
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-3.5">
      {meeting && (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Catégorie">
            {KINDS.filter((k) => event.companyId || k.key !== "DEMO").map((k) => {
              const hue = k.category ? colors[k.category] : null;
              const on = kind === k.key;
              return (
                <button
                  key={k.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setKind(k.key);
                    setColor(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-semibold ring-1 transition-all ${
                    on ? `${color ? HUE_SOLID[color] : hue ? HUE_SOLID[hue] : "bg-slate-600 text-white ring-slate-600"} shadow` : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {!on && <span className={`h-2 w-2 shrink-0 rounded-full ${hue ? HUE_TONES[hue].dot : "bg-slate-400"}`} />}
                  {k.category ? AGENDA_CATEGORY_LABELS[k.category] : "Autre"}
                </button>
              );
            })}
          </div>
          <div>
            <span className={label}>Couleur{category ? ` (par défaut : celle de « ${AGENDA_CATEGORY_LABELS[category]} »)` : ""}</span>
            <ColorSwatches value={color} fallback={category ? colors[category] : null} onChange={setColor} />
          </div>
        </div>
      )}

      {!event.companyId && (
        <label className="block">
          <span className={label}>Titre</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} required className={field} autoFocus />
        </label>
      )}

      {type === "VISIT" && (
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className={label}>Lieu</span>
            <input value={place} onChange={(e) => setPlace(e.target.value)} className={field} />
          </label>
          <label className="block">
            <span className={label}>Lien du site</span>
            <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="https://…" className={field} />
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className={label}>Jour</span>
          <input type="date" value={day} onChange={(e) => setDay(e.target.value)} required className={field} />
        </label>
        <label className="block">
          <span className={label}>Heure</span>
          <input type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} required className={field} />
        </label>
      </div>

      {event.companyId && (
        <label className="block">
          <span className={label}>Contact</span>
          <select value={contactId} onChange={(e) => setContactId(e.target.value)} disabled={!opts} className={field}>
            <option value="">{opts ? "— Aucun —" : "Chargement…"}</option>
            {opts?.contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.role ? ` · ${c.role}` : ""}
              </option>
            ))}
          </select>
        </label>
      )}

      <PeoplePicker people={people} owner={ownerId} onOwner={setOwnerId} others={others} onOthers={setOthers} />

      <label className="block">
        <span className={label}>Notes</span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={`${field} resize-y`} placeholder="Ordre du jour, infos utiles…" />
      </label>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-3">
        <button type="button" onClick={onCancel} className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
          Annuler
        </button>
        <button type="submit" disabled={pending} className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-on-brand shadow-sm hover:bg-brand-strong disabled:opacity-50">
          {pending ? "Enregistrement…" : "Enregistrer"}
        </button>
      </div>
    </form>
  );
}

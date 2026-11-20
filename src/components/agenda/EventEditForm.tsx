"use client";

import { useEffect, useState, useTransition } from "react";
import { agendaEntryOptions, updateAgendaEntry } from "@/app/actions";
import type { AgendaEvent } from "@/lib/agendaData";
import type { AgendaPerson } from "./AgendaView";
import { PeoplePicker } from "./PeoplePicker";
import { errorText } from "@/lib/format";
import { AGENDA_CATEGORY_LABELS, OTHER_CATEGORIES, type AgendaCategory, type Hue } from "@/lib/agendaColors";
import { CategoryPicker, ColorSwatches } from "./ColorPicker";

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const label = "mb-1 block text-xs font-semibold text-slate-500";
/** Catégorie d'un rendez-vous : la démo et l'Event par leur type, les autres en rendez-vous « autre » avec leur catégorie. */
const isOtherCategory = (c: AgendaCategory | null) => !!c && (OTHER_CATEGORIES as readonly string[]).includes(c);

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
  const [category, setCategory] = useState<AgendaCategory | null>(event.type === "DEMO" ? "DEMO" : event.type === "VISIT" ? "EVENT" : isOtherCategory(event.category) ? event.category : null);
  const [color, setColor] = useState<Hue | null>(event.color);
  const type = category === "DEMO" ? "DEMO" : category === "EVENT" ? "VISIT" : event.kind === "meeting" ? "OTHER" : (event.type ?? "OTHER");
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
      fd.set("category", isOtherCategory(category) ? category! : "");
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
          <CategoryPicker
            value={category}
            colors={colors}
            color={color}
            none="Sans catégorie"
            hide={event.companyId ? [] : ["DEMO"]}
            onPick={(c) => {
              setCategory(c);
              setColor(null);
            }}
          />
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

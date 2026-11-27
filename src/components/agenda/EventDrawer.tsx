"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { addDays, format } from "date-fns";
import { fr } from "date-fns/locale";
import { CalendarClock, Check, ExternalLink, Mail, MapPin, Pencil, Phone, RotateCcw, Video, X } from "lucide-react";
import { askConfirm } from "@/components/ConfirmDialog";
import { createEntryMeet, createGoogleEventMeet, joinAgendaEvent, saveEntryNotes, saveGoogleLook, scheduleEntry, updateCalendarEntryStatus } from "@/app/actions";
import { ShareButton } from "@/components/ShareButton";
import type { AgendaEvent } from "@/lib/agendaData";
import { cleanHref, formatPhone, shortUrl, errorText } from "@/lib/format";
import { workday } from "@/lib/dates";
import { hhmm, toneOf } from "./agendaStyle";
import { CategoryPicker, ColorSwatches } from "./ColorPicker";
import { EventEditForm } from "./EventEditForm";
import { AGENDA_CATEGORY_LABELS, type AgendaCategory, type Hue } from "@/lib/agendaColors";
import type { AgendaPerson } from "./AgendaView";

const dayOf = (key: string) => new Date(`${key}T12:00`);
const keyOf = (d: Date) => format(d, "yyyy-MM-dd");
/** Jour ouvré suivant (week-ends et jours fériés sautés). */
const nextWorkday = (key: string, n = 1) => keyOf(workday(addDays(dayOf(key), n)));
function nextMonday(key: string) {
  const d = dayOf(key);
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return keyOf(d);
}

/**
 * Fiche d'un événement de l'agenda (panneau à droite, en bas sur téléphone) : tout ce qu'il faut pour agir sans quitter l'agenda —
 * traiter, cocher, reporter en un clic, appeler ou écrire, noter, partager avec un collègue.
 */
export function EventDrawer({
  event,
  canEdit,
  meId = null,
  people,
  colors,
  startEditing = false,
  onClose,
  onMoved,
  onToast,
}: {
  event: AgendaEvent;
  canEdit: boolean;
  meId?: string | null;
  people: AgendaPerson[];
  colors: Record<AgendaCategory, Hue>;
  startEditing?: boolean;
  onClose: () => void;
  onMoved: (id: string, dayKey: string, startMin: number, undo: { dayKey: string; startMin: number }) => void;
  onToast: (text: string, undo?: () => void) => void;
}) {
  const tone = toneOf(event);
  const [notes, setNotes] = useState(event.notes ?? "");
  // Notes modifiées ailleurs (mode « Modifier ») : le champ reprend la nouvelle valeur.
  const [syncedNotes, setSyncedNotes] = useState(event.notes);
  if (syncedNotes !== event.notes) {
    setSyncedNotes(event.notes);
    setNotes(event.notes ?? "");
  }
  const [pending, start] = useTransition();
  const crm = event.source === "crm";
  const editable = crm && canEdit && event.status !== "CANCELLED";
  const [editing, setEditing] = useState(startEditing && editable);
  const planned = event.status === "PLANNED";
  // Google Meet : lien de l'événement (à rejoindre ou copier), ou créé en un clic (événement du CRM, ou un de ses propres événements Google).
  const [meetUrl, setMeetUrl] = useState(event.meetUrl);
  const [syncedMeet, setSyncedMeet] = useState(event.meetUrl);
  if (syncedMeet !== event.meetUrl) {
    setSyncedMeet(event.meetUrl);
    setMeetUrl(event.meetUrl);
  }
  // Un Event n'a pas de visio : il a un lieu.
  const canMeet = planned && event.type !== "VISIT" && (crm ? canEdit : !!meId && event.ownerId === meId);
  const copyMeet = (url: string) => navigator.clipboard?.writeText(url).catch(() => {});
  function makeMeet() {
    start(async () => {
      const r = crm ? await createEntryMeet(event.id) : await createGoogleEventMeet(event.id.replace(/^g:/, ""), event.ownerId);
      if (!r.ok) return onToast(r.error);
      setMeetUrl(r.meetLink);
      copyMeet(r.meetLink);
      onToast("Lien Google Meet créé et copié");
    });
  }
  const date = format(dayOf(event.dayKey), "EEEE d MMMM", { locale: fr });
  // Événement Google : son affichage dans le CRM (catégorie, couleur, fait) se règle ici ; rien ne change dans Google Agenda.
  const canLook = !crm && (canEdit || (!!meId && event.ownerId === meId));
  function look(change: { category?: AgendaCategory | null; hue?: Hue | null; done?: boolean }, toast: string, undo?: typeof change) {
    start(async () => {
      const r = await saveGoogleLook(event.id.replace(/^g:/, ""), event.ownerId, change);
      if (!r.ok) return onToast(r.error);
      onToast(toast, undo ? () => void saveGoogleLook(event.id.replace(/^g:/, ""), event.ownerId, undo) : undefined);
    });
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === "Escape" && !(t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  function move(dayKey: string, startMin: number, label: string) {
    const undo = { dayKey: event.dayKey, startMin: event.startMin };
    onMoved(event.id, dayKey, startMin, undo);
    start(async () => {
      try {
        await scheduleEntry(event.id, dayKey, hhmm(startMin));
        onToast(`Reporté ${label}`, () => {
          onMoved(event.id, undo.dayKey, undo.startMin, { dayKey, startMin });
          void scheduleEntry(event.id, undo.dayKey, hhmm(undo.startMin));
        });
      } catch (e) {
        onToast(errorText(e, "Report impossible"));
      }
    });
  }

  // Rendez-vous d'un collègue : « M'ajouter » (tâche du CRM : « avec aussi » et invitation Google ; événement Google : invitation).
  const [joined, setJoined] = useState(false);
  const canJoin = !!meId && !!event.ownerId && event.ownerId !== meId && !event.participantIds.includes(meId) && event.status !== "CANCELLED" && !event.otherCalendar && !joined;
  function join() {
    start(async () => {
      const r = await joinAgendaEvent(event.id, event.ownerId);
      if (r.ok) setJoined(true);
      onToast(r.ok ? r.text : r.error);
    });
  }

  function setStatus(status: "DONE" | "CANCELLED") {
    start(async () => {
      await updateCalendarEntryStatus(event.id, status);
      // « Fait » par erreur : « Annuler » dans le message le remet à faire.
      if (status === "DONE") onToast("✓ Fait. Bien joué !", () => void updateCalendarEntryStatus(event.id, "PLANNED"));
      else onToast("Annulé");
      onClose();
    });
  }

  function reopen() {
    start(async () => {
      await updateCalendarEntryStatus(event.id, "PLANNED");
      onToast("Remis à faire");
      onClose();
    });
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-slate-900/20 backdrop-blur-[1px] animate-[fadeIn_.15s_ease-out]" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-label={event.title}
        className="fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] overflow-y-auto rounded-t-2xl bg-white shadow-2xl ring-1 ring-black/10 sm:inset-x-auto sm:top-4 sm:bottom-auto sm:right-4 sm:max-h-[calc(100dvh-2rem)] sm:w-[400px] sm:rounded-2xl animate-[slideUp_.2s_ease-out]"
      >
        <div className={`h-1.5 w-full ${tone.dot}`} />
        <div className="flex flex-col gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone.chip}`}>
                <span className={`h-2 w-2 rounded-full ${tone.dot}`} />
                {event.typeLabel}
              </span>
              <h2 className="mt-2 text-lg font-semibold leading-snug text-slate-900">
                {editable && !editing ? (
                  <button type="button" onClick={() => setEditing(true)} className="text-left hover:text-blue-900" title="Modifier">
                    {event.title}
                  </button>
                ) : (
                  event.title
                )}
              </h2>
              <p className="mt-0.5 text-sm capitalize text-slate-500">
                {date} · {event.time}–{event.endTime}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {editable && !editing && (
                <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900" title="Modifier l'événement">
                  <Pencil aria-hidden className="h-4 w-4" /> Modifier
                </button>
              )}
              <button type="button" onClick={onClose} aria-label="Fermer" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <X aria-hidden className="h-5 w-5" />
              </button>
            </div>
          </div>

          {editing ? (
            <EventEditForm
              event={event}
              people={people}
              colors={colors}
              onCancel={() => setEditing(false)}
              onSaved={(t) => {
                onToast(t);
                setEditing(false);
              }}
            />
          ) : (
            <>

          {event.status !== "PLANNED" && (
            <div className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm font-medium ${event.status === "DONE" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
              {event.status === "DONE" ? "✓ Fait" : "Annulé"}
              {/* Noté « Fait » par erreur : on le remet à faire. */}
              {event.status === "DONE" && canLook && (
                <button type="button" disabled={pending} onClick={() => look({ done: false }, "Remis à faire")} data-testid="google-reopen" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50">
                  <RotateCcw aria-hidden className="h-3.5 w-3.5" /> Remettre à faire
                </button>
              )}
              {event.status === "DONE" && crm && canEdit && (
                <button type="button" disabled={pending} onClick={reopen} data-testid="entry-reopen" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50">
                  <RotateCcw aria-hidden className="h-3.5 w-3.5" /> Remettre à faire
                </button>
              )}
            </div>
          )}

          {(event.contact || event.ownerName || event.participantNames.length > 0) && (
            <div className="flex flex-col gap-1.5 text-sm">
              {event.contact && (
                <div className="flex flex-col gap-1">
                  <span className="font-medium">{event.contact}</span>
                  {event.phone && (
                    <a href={`tel:${event.phone.replace(/\s+/g, "")}`} className="inline-flex items-center gap-2 self-start text-base font-semibold tabular-nums text-slate-900 hover:text-blue-800 hover:underline">
                      <Phone aria-hidden className="h-4 w-4 text-slate-500" /> {formatPhone(event.phone)}
                    </a>
                  )}
                  {event.email && (
                    <a href={`mailto:${event.email}`} className="inline-flex min-w-0 items-center gap-2 self-start text-base font-semibold text-slate-900 wrap-anywhere hover:text-blue-800 hover:underline">
                      <Mail aria-hidden className="h-4 w-4 shrink-0 text-slate-500" /> {event.email}
                    </a>
                  )}
                </div>
              )}
              {event.ownerName && (
                <p className="flex flex-wrap items-center gap-2 text-slate-500">
                  <span>
                    {event.source === "google" ? "Agenda de" : "Avec"} {[event.ownerName, ...event.participantNames].join(", ")}
                  </span>
                  {canJoin && (
                    <button type="button" onClick={join} disabled={pending} className="rounded-md bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-60" data-testid="event-join">
                      + M&apos;ajouter
                    </button>
                  )}
                </p>
              )}
            </div>
          )}

          {(event.location || event.siteUrl) && (
            <div className="flex flex-col gap-1.5 text-sm" data-testid="event-place">
              {event.location && (
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-medium text-blue-800 hover:underline">
                  <MapPin aria-hidden className="h-4 w-4 shrink-0" />
                  {event.location}
                </a>
              )}
              {event.siteUrl && (
                <a href={cleanHref(event.siteUrl)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-medium text-blue-800 hover:underline">
                  <ExternalLink aria-hidden className="h-4 w-4 shrink-0" />
                  {shortUrl(event.siteUrl)}
                </a>
              )}
            </div>
          )}

          {(meetUrl || canMeet) && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm" data-testid="event-meet">
              <Video aria-hidden className="h-4 w-4 shrink-0 text-emerald-600" />
              {meetUrl ? (
                <>
                  <a href={meetUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-800 hover:underline">
                    Rejoindre Google Meet
                  </a>
                  <span className="min-w-0 truncate text-xs text-slate-500">{meetUrl.replace(/^https:\/\//, "")}</span>
                  <button
                    type="button"
                    onClick={() => {
                      copyMeet(meetUrl);
                      onToast("Lien Meet copié");
                    }}
                    className="ml-auto rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Copier le lien
                  </button>
                </>
              ) : (
                <button type="button" disabled={pending} onClick={makeMeet} className="font-semibold text-blue-800 hover:underline disabled:opacity-60">
                  {pending ? "Création du lien…" : "Créer un lien Google Meet"}
                </button>
              )}
            </div>
          )}

          {crm && planned && (
            <div className="flex flex-wrap gap-2">
              {event.treat ? (
                <Link href={event.treat} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">
                  {event.session ? "Démarrer la session →" : "Traiter →"}
                </Link>
              ) : (
                <button type="button" disabled={pending} onClick={() => setStatus("DONE")} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                  <Check aria-hidden className="h-4 w-4" /> Fait
                </button>
              )}
              {event.companyId && (
                <Link href={`/companies/${event.companyId}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  Fiche <ExternalLink aria-hidden className="h-3.5 w-3.5" />
                </Link>
              )}
              <ShareButton kind="entry" id={event.id} onShared={(to) => onToast(`Partagé avec ${to}`)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50" />
            </div>
          )}
          {crm && !planned && event.companyId && (
            <Link href={`/companies/${event.companyId}`} className="self-start text-sm font-semibold text-blue-800 hover:underline">
              Ouvrir la fiche →
            </Link>
          )}

          {crm && planned && canEdit && (
            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                <CalendarClock aria-hidden className="h-3.5 w-3.5" /> Reporter
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: "+1 h", day: event.dayKey, min: Math.min(23 * 60 + 45, event.startMin + 60), say: "d'une heure" },
                  { label: "Demain", day: nextWorkday(event.dayKey), min: event.startMin, say: "au prochain jour ouvré" },
                  { label: "Dans 2 jours", day: nextWorkday(event.dayKey, 2), min: event.startMin, say: "de 2 jours" },
                  { label: "Lundi prochain", day: nextMonday(event.dayKey), min: event.startMin, say: "à lundi" },
                ].map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    disabled={pending}
                    onClick={() => move(o.day, o.min, o.say)}
                    className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-brand hover:text-on-brand disabled:opacity-50"
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-slate-400">Ou glisse l&apos;événement sur la grille.</p>
            </div>
          )}

          {crm && (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Notes</span>
              <textarea
                value={notes}
                readOnly={!canEdit}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={() => {
                  if (canEdit && notes !== (event.notes ?? "")) start(async () => {
                    await saveEntryNotes(event.id, notes);
                    onToast("Note enregistrée");
                  });
                }}
                rows={3}
                placeholder="Ordre du jour, infos utiles…"
                className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </label>
          )}

          {canLook && (
            <div className="flex flex-col gap-2.5" data-testid="google-look">
              {planned && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => look({ done: true }, "✓ Fait : barré dans l'agenda du CRM", { done: false })}
                  className="inline-flex items-center gap-1.5 self-start rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Check aria-hidden className="h-4 w-4" /> Fait
                </button>
              )}
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">Catégorie</p>
                <CategoryPicker
                  value={event.category}
                  colors={colors}
                  color={event.color}
                  none="Aucune"
                  disabled={pending}
                  onPick={(c) => c !== event.category && look({ category: c, hue: null }, c ? `Catégorie « ${AGENDA_CATEGORY_LABELS[c]} »` : "Sans catégorie", { category: event.category, hue: event.color })}
                />
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Couleur{event.category ? ` (par défaut : celle de « ${AGENDA_CATEGORY_LABELS[event.category]} »)` : " (par défaut : celle de l'agenda)"}
                </p>
                <ColorSwatches
                  value={event.color}
                  fallback={event.category ? colors[event.category] : null}
                  onChange={(hue) => look({ hue }, hue ? "Couleur changée" : "Couleur par défaut", { hue: event.color })}
                />
                {event.color && !event.category && (
                  <button type="button" disabled={pending} onClick={() => look({ hue: null }, "Couleur de l'agenda", { hue: event.color })} className="mt-1.5 text-xs font-medium text-slate-500 underline hover:text-slate-800">
                    Couleur de l&apos;agenda
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400">Seulement dans l&apos;agenda du CRM ; la catégorie et la couleur valent pour toutes les occurrences de l&apos;événement.</p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-sm">
            {crm ? (
              event.gcalUrl ? (
                event.synced ? (
                  <span className="text-emerald-700">✓ Dans Google Agenda</span>
                ) : (
                  <a href={event.gcalUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-blue-800 hover:underline">
                    + Ajouter à Google Agenda
                  </a>
                )
              ) : (
                <span className="text-slate-400">Tâche de prospection à heure fixe</span>
              )
            ) : (
              <span className="text-slate-500">Événement de Google Agenda{canLook ? "" : " (lecture seule)"}</span>
            )}
            {crm && planned && canEdit && (
              <button type="button" disabled={pending} onClick={() => askConfirm("Annuler cet événement ?", { action: "Annuler l'événement" }).then((yes) => yes && setStatus("CANCELLED"))} className="text-slate-400 hover:text-red-600 hover:underline">
                Annuler l&apos;événement
              </button>
            )}
          </div>
          </>
          )}
        </div>
      </aside>
    </>
  );
}

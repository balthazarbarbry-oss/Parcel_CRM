import { format } from "date-fns";
import { hasGoogleEvent } from "@/lib/calendarFlags";
import { calendarEntryTypeLabels, entrySubject, hasTime, isProspectStatus } from "@/lib/labels";
import { googleCalendarUrl } from "@/lib/gcal";
import { isFixedTime } from "@/lib/outcomes";
import { treatHref } from "@/lib/treat";
import { durationText, isSessionChannel, SESSION_LABELS, sessionCountLabel } from "@/lib/dayRules";
import type { Channel } from "@/lib/outcomes";
import type { ExternalEvent } from "@/lib/google";
import type { CalendarEntryStatus, CalendarEntryType, PipelineStatus, Volet } from "@/generated/prisma";
import { AGENDA_CATEGORY_LABELS, DEFAULT_AGENDA_COLORS, categoryOf, googleSeries, hueOf, isHue, type AgendaCategory, type GoogleLook, type Hue } from "@/lib/agendaColors";

/**
 * Événements de la grille horaire de l'agenda (vues Jour et Semaine) : rendez-vous du CRM, rappels promis à heure fixe et événements
 * Google. Les positions sont calculées ici (jour + minutes depuis minuit, heure de Paris) pour que l'affichage ne dépende pas du fuseau
 * du navigateur.
 */
export type AgendaEvent = {
  id: string;
  source: "crm" | "google";
  /** meeting : démo, event, rendez-vous ; callback : appel de suivi à heure fixe ; external : Google Agenda. */
  kind: "meeting" | "callback" | "external";
  type: CalendarEntryType | null;
  typeLabel: string;
  dayKey: string;
  startMin: number;
  endMin: number;
  time: string;
  endTime: string;
  title: string;
  companyId: string | null;
  contact: string | null;
  phone: string | null;
  email: string | null;
  ownerId: string | null;
  ownerName: string | null;
  /** Autres personnes sur la tâche (« Avec aussi »). */
  participantIds: string[];
  participantNames: string[];
  /** Événement Google d'un autre agenda que le principal (agenda partagé…) : on ne peut pas s'y ajouter depuis le CRM. */
  otherCalendar?: boolean;
  notes: string | null;
  status: CalendarEntryStatus;
  synced: boolean;
  gcalUrl: string | null;
  treat: string | null;
  volet: Volet | null;
  /** Session de prospection posée dans l'agenda : son canal (la carte prend sa couleur, « Démarrer » ouvre Prospecter sur ce canal). */
  session: Channel | null;
  /** Lien Google Meet de l'événement (noté sur l'événement du CRM, ou visio de l'événement Google). */
  meetUrl: string | null;
  /** Event : son lieu et le lien de son site. */
  location: string | null;
  siteUrl: string | null;
  /** Événement Google : n° de sa personne dans l'ordre des comptes (sa couleur d'agenda) ; vide pour un événement du CRM. */
  slot: number | null;
  /** Catégorie d'agenda (Call de démo, Événement, Suivi de client, Perso, Sport) ; vide : « Autre ». */
  category: AgendaCategory | null;
  /** Couleur choisie pour cet événement (vide : celle de sa catégorie) et couleur affichée. */
  color: Hue | null;
  hue: Hue | null;
};

/** Bandeau « toute la journée » : événement Google sans heure, jour férié ou congé d'une personne. */
export type AgendaAllDay = { id: string; dayKey: string; title: string; ownerName: string; kind?: "google" | "holiday" | "leave"; slot?: number };

type EntryInput = {
  id: string;
  date: Date;
  durationMin?: number | null;
  type: CalendarEntryType;
  status: CalendarEntryStatus;
  notes: string | null;
  googleEventId: string | null;
  companyId: string | null;
  company: { name: string; status?: PipelineStatus } | null;
  title: string | null;
  contact: { name: string; email: string | null; phone: string | null } | null;
  ownerId: string | null;
  owner: { displayName: string } | null;
  participants?: { id: string; displayName: string }[];
  volet: Volet;
  session?: string | null;
  /** Réponse de l'invité lue dans Gmail (accepted, declined, tentative). */
  answer?: string | null;
  location?: string | null;
  siteUrl?: string | null;
  category?: string | null;
  color?: string | null;
};

/** Lien Meet noté sur un événement du CRM (« Lien Meet : … » dans ses notes). */
export const meetInNotes = (notes: string | null | undefined) => notes?.match(/https:\/\/meet\.google\.com\/[a-z0-9-]+/i)?.[0] ?? null;

/** Durée par défaut (quand l'événement n'a pas la sienne) : démo 45 min, event 1 h, appel de suivi 15 min, le reste 30 min. */
export function entryMinutes(type: CalendarEntryType, fixed: boolean) {
  if (fixed) return 15;
  return type === "DEMO" ? 45 : type === "VISIT" ? 60 : 30;
}

const minutesOf = (d: Date) => d.getHours() * 60 + d.getMinutes();
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/**
 * `people` : identifiants des comptes dans leur ordre (createdAt), pour donner à chaque événement Google la couleur de l'agenda de sa personne.
 * `looks` : ce qui a été choisi dans le CRM pour des événements Google (catégorie, couleur, fait), par série (getGoogleLooks).
 */
export function agendaEvents(
  entries: EntryInput[],
  external: ExternalEvent[],
  people: string[] = [],
  colors: Record<AgendaCategory, Hue> = DEFAULT_AGENDA_COLORS,
  looks: ReadonlyMap<string, GoogleLook> = new Map()
): { events: AgendaEvent[]; allDay: AgendaAllDay[] } {
  const events: AgendaEvent[] = [];
  for (const e of entries) {
    if (e.status === "CANCELLED") continue;
    const fixed = isFixedTime(e);
    if (!hasTime(e.type) && !fixed) continue;
    // Rappels de prospection (appel promis, point à faire après un échange) : dans Prospecter et Ma journée, plus dans l'agenda.
    if (fixed && e.company?.status && isProspectStatus(e.company.status)) continue;
    const startMin = minutesOf(e.date);
    const endMin = Math.min(24 * 60, startMin + (e.durationMin ?? entryMinutes(e.type, fixed)));
    const session = isSessionChannel(e.session) ? e.session : null;
    const category = fixed || session ? null : categoryOf(e);
    const answer = e.answer === "accepted" ? " · ✓ acceptée" : e.answer === "declined" ? " · ✗ refusée" : e.answer === "tentative" ? " · acceptée provisoirement" : "";
    events.push({
      id: e.id,
      source: "crm",
      kind: fixed ? "callback" : "meeting",
      type: e.type,
      typeLabel: session
        ? `${sessionCountLabel(session, endMin - startMin)} en ${durationText(endMin - startMin)}`
        : fixed
          ? e.type === "CALL"
            ? "Appel de Suivi"
            : `${calendarEntryTypeLabels[e.type]} à heure fixe`
          : `${e.company && e.title ? e.title : category && e.type === "OTHER" ? AGENDA_CATEGORY_LABELS[category] : calendarEntryTypeLabels[e.type]}${answer}`,
      dayKey: format(e.date, "yyyy-MM-dd"),
      startMin,
      endMin,
      time: hhmm(startMin),
      endTime: hhmm(endMin),
      title: session ? SESSION_LABELS[session].label : (e.company?.name ?? entrySubject(e)),
      companyId: e.companyId,
      contact: e.contact?.name ?? null,
      phone: e.contact?.phone ?? null,
      email: e.contact?.email ?? null,
      ownerId: e.ownerId,
      ownerName: e.owner?.displayName ?? null,
      participantIds: (e.participants ?? []).map((p) => p.id),
      participantNames: (e.participants ?? []).map((p) => p.displayName),
      notes: e.notes,
      status: e.status,
      synced: hasGoogleEvent(e.googleEventId),
      gcalUrl: hasTime(e.type) ? googleCalendarUrl(e) : null,
      treat: e.status !== "PLANNED" ? null : session ? `/prospecter?canal=${session}` : treatHref(e),
      volet: e.volet,
      session,
      meetUrl: meetInNotes(e.notes),
      location: e.location ?? null,
      siteUrl: e.siteUrl ?? null,
      slot: null,
      category,
      color: isHue(e.color) ? e.color : null,
      hue: fixed || session ? null : hueOf(e, colors),
    });
  }
  const allDay: AgendaAllDay[] = [];
  for (const x of external) {
    const slot = x.ownerId ? people.indexOf(x.ownerId) : -1;
    if (x.allDay) {
      allDay.push({ id: x.id, dayKey: x.start.slice(0, 10), title: x.title, ownerName: x.ownerName, slot });
      continue;
    }
    const start = new Date(x.start);
    const end = x.end ? new Date(x.end) : new Date(start.getTime() + 30 * 60_000);
    const startMin = minutesOf(start);
    const sameDay = format(end, "yyyy-MM-dd") === format(start, "yyyy-MM-dd");
    const endMin = Math.max(startMin + 15, sameDay ? minutesOf(end) : 24 * 60);
    const look = looks.get(googleSeries(x.id));
    const category = look?.category ?? null;
    const google = x.calendarName ? `Google Agenda · ${x.calendarName}` : "Google Agenda";
    events.push({
      id: `g:${x.id}`,
      source: "google",
      kind: "external",
      type: null,
      typeLabel: category ? `${AGENDA_CATEGORY_LABELS[category]} · ${google}` : google,
      dayKey: format(start, "yyyy-MM-dd"),
      startMin,
      endMin,
      time: hhmm(startMin),
      endTime: hhmm(endMin),
      title: x.title,
      companyId: null,
      contact: null,
      phone: null,
      email: null,
      ownerId: x.ownerId ?? null,
      ownerName: x.ownerName,
      participantIds: [],
      participantNames: [],
      otherCalendar: !!x.calendarName,
      notes: null,
      // Coché « fait » dans le CRM : barré comme un événement du CRM fait.
      status: look?.done.includes(x.id) ? "DONE" : "PLANNED",
      synced: true,
      gcalUrl: null,
      treat: null,
      volet: null,
      session: null,
      meetUrl: x.meetUrl ?? null,
      location: null,
      siteUrl: null,
      slot,
      category,
      color: look?.hue ?? null,
      hue: look?.hue ?? (category ? colors[category] : null),
    });
  }
  const merged = mergeDuplicates(events);
  merged.sort((a, b) => a.dayKey.localeCompare(b.dayKey) || a.startMin - b.startMin);
  return { events: merged, allDay };
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Même rendez-vous vu deux fois : même jour, même heure de début, et même visio, même titre, même événement Google, ou nom de l'entreprise dans le titre Google. */
export function isSameMeeting(a: AgendaEvent, b: AgendaEvent) {
  if (a.dayKey !== b.dayKey || a.startMin !== b.startMin || a.session || b.session) return false;
  if (a.kind === "callback" || b.kind === "callback") return false;
  if (a.meetUrl && a.meetUrl === b.meetUrl) return true;
  if (a.source === "google" && b.source === "google" && a.id === b.id) return true;
  const ta = norm(a.title), tb = norm(b.title);
  if (ta && ta === tb) return true;
  const [crm, ext] = a.source === "crm" ? [a, b] : [b, a];
  if (crm.source === "crm" && ext.source === "google") {
    const name = norm(crm.title);
    return name.length >= 3 && norm(ext.title).includes(name);
  }
  return false;
}

/**
 * Doublons fusionnés à l'affichage (rien n'est supprimé) : le même rendez-vous dans l'agenda de deux personnes de l'équipe, l'invitation Google
 * d'un rendez-vous du CRM vue chez un invité, ou une réservation Calendly présente dans le CRM et dans Google. Un seul bloc reste : celui du CRM
 * s'il existe (plus complet), sinon celui de l'agenda principal ; les personnes des doublons s'ajoutent aux participants.
 */
export function mergeDuplicates(events: AgendaEvent[]): AgendaEvent[] {
  const rank = (e: AgendaEvent) => (e.source === "crm" ? 0 : e.otherCalendar ? 2 : 1);
  const out: AgendaEvent[] = [];
  for (const e of [...events].sort((a, b) => rank(a) - rank(b))) {
    const keep = out.find((k) => isSameMeeting(k, e));
    if (!keep) {
      out.push({ ...e, participantIds: [...e.participantIds], participantNames: [...e.participantNames] });
      continue;
    }
    keep.endMin = Math.max(keep.endMin, e.endMin);
    keep.endTime = hhmm(keep.endMin);
    keep.meetUrl ??= e.meetUrl;
    if (e.ownerId && e.ownerId !== keep.ownerId && !keep.participantIds.includes(e.ownerId)) {
      keep.participantIds.push(e.ownerId);
      if (e.ownerName && !keep.participantNames.includes(e.ownerName)) keep.participantNames.push(e.ownerName);
    }
  }
  return out;
}

/**
 * Disposition des événements qui se chevauchent dans une colonne : chacun reçoit sa sous-colonne et le nombre de sous-colonnes de son
 * groupe (comme Google Agenda), pour qu'aucun ne cache l'autre.
 */
export function layoutColumns<T extends { startMin: number; endMin: number }>(items: T[]): (T & { col: number; cols: number })[] {
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out: (T & { col: number; cols: number })[] = [];
  let group: (T & { col: number; cols: number })[] = [];
  let groupEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    for (const g of group) g.cols = cols;
    out.push(...group);
    group = [];
  };
  for (const it of sorted) {
    if (group.length && it.startMin >= groupEnd) {
      flush();
      groupEnd = -1;
    }
    const used = new Set(group.filter((g) => g.endMin > it.startMin).map((g) => g.col));
    let col = 0;
    while (used.has(col)) col++;
    group.push({ ...it, col, cols: 1 });
    groupEnd = Math.max(groupEnd, it.endMin);
  }
  if (group.length) flush();
  return out;
}

import { hasGoogleEvent } from "@/lib/calendarFlags";
import { format, isSameDay, isSameMonth } from "date-fns";
import { fr } from "date-fns/locale";
import { calendarEntryTypeLabels, entrySubject, hasTime } from "@/lib/labels";
import { googleCalendarUrl } from "@/lib/gcal";
import { sessions } from "@/lib/sessions";
import type { ExternalEvent } from "@/lib/google";
import type { CalendarEntryStatus, CalendarEntryType, PipelineStatus, Volet } from "@/generated/prisma";
import { isFixedTime } from "@/lib/outcomes";
import { treatHref } from "@/lib/treat";

export type BoardEntry = {
  id: string;
  type: CalendarEntryType;
  typeLabel: string;
  time: string;
  /** Entreprise, ou titre d'une tâche sans entreprise. */
  company: string;
  companyId: string | null;
  contact: string | null;
  notes: string | null;
  status: CalendarEntryStatus;
  gcalUrl: string;
  synced: boolean;
  ownerName: string | null;
  volet: Volet;
  /** Tâche de prospection à heure fixe (rappel promis) : elle se traite dans le cockpit. */
  treat: string | null;
};

export type BoardSession = {
  key: string;
  title: string;
  header: string;
  minutesPerTask: number;
  ids: string[];
  /** Nombre de tâches terminées de la session (le détail n'est envoyé qu'en vue semaine, et plafonné). */
  doneCount: number;
  tasks: { id: string; company: string; companyId: string | null; contact: string | null; status: CalendarEntryStatus; ownerName: string | null; volet: Volet; treat: string | null }[];
  /** Tâches non détaillées au-delà du plafond (elles restent déplaçables avec la session). */
  more: number;
};

/** Nombre maximal de tâches détaillées par session et par jour (vue semaine) : au-delà, la page devient énorme. */
export const MAX_TASKS_LISTED = 40;

export type BoardExternal = { id: string; title: string; time: string | null; ownerName: string };

export type BoardDay = {
  key: string;
  weekday: string;
  dayNum: number;
  isToday: boolean;
  inMonth: boolean;
  entries: BoardEntry[];
  sessions: BoardSession[];
  external: BoardExternal[];
};

type EntryInput = {
  id: string;
  date: Date;
  type: CalendarEntryType;
  status: CalendarEntryStatus;
  notes: string | null;
  googleEventId: string | null;
  companyId: string | null;
  company: { name: string; status?: PipelineStatus } | null;
  title: string | null;
  contact: { name: string; email: string | null; phone: string | null } | null;
  owner: { displayName: string } | null;
  volet: Volet;
};

export function buildDays(days: Date[], monthRef: Date | null, entries: EntryInput[], external: ExternalEvent[], mode: "week" | "month" = "week"): BoardDay[] {
  // Un seul passage pour ranger les tâches par jour (au lieu de re-filtrer toute la liste pour chaque jour).
  const byDay = new Map<string, EntryInput[]>();
  for (const e of entries) {
    const key = format(e.date, "yyyy-MM-dd");
    const list = byDay.get(key);
    if (list) list.push(e);
    else byDay.set(key, [e]);
  }
  return days.map((day) => {
    const dayEntries = byDay.get(format(day, "yyyy-MM-dd")) ?? [];
    return {
      key: format(day, "yyyy-MM-dd"),
      weekday: format(day, "EEEE", { locale: fr }),
      dayNum: day.getDate(),
      isToday: isSameDay(day, new Date()),
      inMonth: monthRef ? isSameMonth(day, monthRef) : true,
      // Rendez-vous, et rappels promis à heure fixe (affichés à leur heure, pas noyés dans la session du jour).
      entries: dayEntries
        .filter((e) => (hasTime(e.type) || isFixedTime(e)) && e.status !== "CANCELLED")
        .map((e) => ({
          id: e.id,
          type: e.type,
          typeLabel: calendarEntryTypeLabels[e.type],
          time: format(e.date, "HH:mm"),
          company: entrySubject(e),
          companyId: e.companyId,
          contact: e.contact?.name ?? null,
          notes: e.notes,
          status: e.status,
          gcalUrl: googleCalendarUrl(e),
          synced: hasGoogleEvent(e.googleEventId),
          ownerName: e.owner?.displayName ?? null,
          volet: e.volet,
          treat: e.status === "PLANNED" ? treatHref(e) : null,
        })),
      sessions: sessions
        .map((def) => {
          const items = dayEntries.filter((e) => def.types.includes(e.type) && e.status !== "CANCELLED" && !isFixedTime(e));
          return {
            key: def.key,
            title: def.title,
            header: def.header,
            minutesPerTask: def.minutesPerTask,
            ids: items.map((e) => e.id),
            doneCount: items.filter((e) => e.status === "DONE").length,
            more: mode === "week" ? Math.max(0, items.length - MAX_TASKS_LISTED) : items.length,
            tasks: (mode === "week" ? items.slice(0, MAX_TASKS_LISTED) : []).map((e) => ({
              id: e.id,
              company: entrySubject(e),
              companyId: e.companyId,
              contact: e.contact?.name ?? null,
              status: e.status,
              ownerName: e.owner?.displayName ?? null,
              volet: e.volet,
              treat: e.status === "PLANNED" ? treatHref(e) : null,
            })),
          };
        })
        .filter((s) => s.ids.length > 0),
      external: external
        .filter((x) => isSameDay(new Date(x.allDay ? `${x.start}T00:00` : x.start), day))
        .map((x) => ({ id: x.id, title: x.title, time: x.allDay ? null : format(new Date(x.start), "HH:mm"), ownerName: x.ownerName })),
    };
  });
}

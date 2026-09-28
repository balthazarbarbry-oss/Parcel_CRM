import { format, isSameDay, isSameMonth } from "date-fns";
import { fr } from "date-fns/locale";
import { calendarEntryTypeLabels, hasTime } from "@/lib/labels";
import { googleCalendarUrl } from "@/lib/gcal";
import { sessions } from "@/lib/sessions";
import type { ExternalEvent } from "@/lib/google";
import type { CalendarEntryStatus, CalendarEntryType, Volet } from "@/generated/prisma";

export type BoardEntry = {
  id: string;
  type: CalendarEntryType;
  typeLabel: string;
  time: string;
  company: string;
  companyId: string;
  contact: string | null;
  notes: string | null;
  status: CalendarEntryStatus;
  gcalUrl: string;
  synced: boolean;
  ownerName: string | null;
  volet: Volet;
};

export type BoardSession = {
  key: string;
  title: string;
  header: string;
  minutesPerTask: number;
  ids: string[];
  tasks: { id: string; company: string; companyId: string; contact: string | null; status: CalendarEntryStatus; ownerName: string | null; volet: Volet }[];
};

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
  companyId: string;
  company: { name: string };
  contact: { name: string; email: string | null; phone: string | null } | null;
  owner: { displayName: string } | null;
  volet: Volet;
};

export function buildDays(days: Date[], monthRef: Date | null, entries: EntryInput[], external: ExternalEvent[]): BoardDay[] {
  return days.map((day) => {
    const dayEntries = entries.filter((e) => isSameDay(e.date, day));
    return {
      key: format(day, "yyyy-MM-dd"),
      weekday: format(day, "EEEE", { locale: fr }),
      dayNum: day.getDate(),
      isToday: isSameDay(day, new Date()),
      inMonth: monthRef ? isSameMonth(day, monthRef) : true,
      entries: dayEntries
        .filter((e) => hasTime(e.type) && e.status !== "CANCELLED")
        .map((e) => ({
          id: e.id,
          type: e.type,
          typeLabel: calendarEntryTypeLabels[e.type],
          time: format(e.date, "HH:mm"),
          company: e.company.name,
          companyId: e.companyId,
          contact: e.contact?.name ?? null,
          notes: e.notes,
          status: e.status,
          gcalUrl: googleCalendarUrl(e),
          synced: Boolean(e.googleEventId),
          ownerName: e.owner?.displayName ?? null,
          volet: e.volet,
        })),
      sessions: sessions
        .map((def) => {
          const items = dayEntries.filter((e) => def.types.includes(e.type) && e.status !== "CANCELLED");
          return {
            key: def.key,
            title: def.title,
            header: def.header,
            minutesPerTask: def.minutesPerTask,
            ids: items.map((e) => e.id),
            tasks: items.map((e) => ({
              id: e.id,
              company: e.company.name,
              companyId: e.companyId,
              contact: e.contact?.name ?? null,
              status: e.status,
              ownerName: e.owner?.displayName ?? null,
              volet: e.volet,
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

import { addDays, addMinutes, format } from "date-fns";
import { calendarEntryTypeLabels } from "@/lib/labels";
import type { CalendarEntryType } from "@/generated/prisma";

function stamp(d: Date) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function buildGoogleCalendarUrl(event: {
  title: string;
  start: Date;
  end: Date;
  details?: string;
  allDay?: boolean;
}) {
  const dates = event.allDay
    ? `${format(event.start, "yyyyMMdd")}/${format(addDays(event.start, 1), "yyyyMMdd")}`
    : `${stamp(event.start)}/${stamp(event.end)}`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates,
    details: event.details ?? "",
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function googleCalendarUrl(entry: {
  date: Date;
  type: CalendarEntryType;
  notes: string | null;
  company: { name: string };
  contact: { name: string; email: string | null; phone: string | null } | null;
}) {
  const details = [
    entry.notes,
    entry.contact?.email && `Email : ${entry.contact.email}`,
    entry.contact?.phone && `Tél : ${entry.contact.phone}`,
  ]
    .filter(Boolean)
    .join("\n");

  return buildGoogleCalendarUrl({
    title: `${calendarEntryTypeLabels[entry.type]} – ${entry.company.name}${
      entry.contact ? ` (${entry.contact.name})` : ""
    }`,
    start: entry.date,
    end: addMinutes(entry.date, 30),
    details,
  });
}

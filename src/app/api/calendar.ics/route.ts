import { addDays, format, startOfDay } from "date-fns";
import { prisma } from "@/lib/prisma";
import { getIcsToken } from "@/lib/settings";
import { calendarEntryTypeLabels, hasTime } from "@/lib/labels";
import { sessions } from "@/lib/sessions";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const utc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const fold = (line: string) => {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 74) {
    let cut = 74;
    while (Buffer.byteLength(rest.slice(0, cut)) > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
};

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  if (!token || token !== (await getIcsToken())) return new Response("Forbidden", { status: 403 });

  const from = addDays(startOfDay(new Date()), -30);
  const entries = await prisma.calendarEntry.findMany({
    where: { status: "PLANNED", date: { gte: from } },
    orderBy: { date: "asc" },
    include: { company: true, contact: true },
  });

  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Parcel CRM//FR", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Prospection CRM"];
  const stamp = utc(new Date());

  for (const e of entries.filter((x) => hasTime(x.type))) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:crm-entry-${e.id}@parcel-crm`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${utc(e.date)}`,
      `DTEND:${utc(new Date(e.date.getTime() + 30 * 60000))}`,
      `SUMMARY:${esc(`${calendarEntryTypeLabels[e.type]} – ${e.company.name}${e.contact ? ` (${e.contact.name})` : ""}`)}`,
      `DESCRIPTION:${esc([e.notes, e.contact?.email && `Email : ${e.contact.email}`, e.contact?.phone && `Tél : ${e.contact.phone}`].filter(Boolean).join("\n"))}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Rappel", "TRIGGER:-PT30M", "END:VALARM",
      "END:VEVENT"
    );
  }

  for (const def of sessions) {
    const byDay = new Map<string, typeof entries>();
    for (const e of entries.filter((x) => def.types.includes(x.type))) {
      const key = format(e.date, "yyyyMMdd");
      byDay.set(key, [...(byDay.get(key) ?? []), e]);
    }
    for (const [key, items] of byDay) {
      const day = new Date(items[0].date);
      lines.push(
        "BEGIN:VEVENT",
        `UID:crm-session-${def.key}-${key}@parcel-crm`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${key}`,
        `DTEND;VALUE=DATE:${format(addDays(day, 1), "yyyyMMdd")}`,
        `SUMMARY:${esc(`Session ${def.title.toLowerCase()} (${items.length})`)}`,
        `DESCRIPTION:${esc(items.map((i) => `• ${i.company.name}${i.contact ? ` (${i.contact.name})` : ""}`).join("\n"))}`,
        "TRANSP:TRANSPARENT",
        "END:VEVENT"
      );
    }
  }

  lines.push("END:VCALENDAR");
  return new Response(lines.map(fold).join("\r\n") + "\r\n", {
    headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "no-store" },
  });
}

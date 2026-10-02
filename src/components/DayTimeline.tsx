import Link from "next/link";
import { format } from "date-fns";
import { buildGoogleCalendarUrl } from "@/lib/gcal";
import type { Block } from "@/lib/agendaPlan";

/**
 * Vue « Jour » du calendrier : la journée heure par heure. Rendez-vous et démos du CRM, rappels promis, événements Google, et les créneaux
 * conseillés pour la prospection (posés dans le temps libre), chacun avec son bouton pour lancer la session.
 */
export type TimelineItem = {
  id: string;
  start: Date;
  end: Date;
  title: string;
  subtitle?: string | null;
  kind: "meeting" | "callback" | "external";
  href?: string | null;
  done?: boolean;
};

const HOUR_PX = 88;
const CHANNEL_STYLE: Record<Block["channel"], { label: string; cls: string; btn: string }> = {
  CALL: { label: "Session d'appels", cls: "border-violet-400 bg-violet-50 text-violet-950", btn: "bg-violet-600 hover:bg-violet-700" },
  EMAIL: { label: "Session de mails", cls: "border-red-400 bg-red-50 text-red-950", btn: "bg-red-600 hover:bg-red-700" },
  LINKEDIN: { label: "Session LinkedIn", cls: "border-orange-400 bg-orange-50 text-orange-950", btn: "bg-orange-600 hover:bg-orange-700" },
};
const KIND_STYLE: Record<TimelineItem["kind"], string> = {
  meeting: "border-blue-950 bg-blue-950 text-white",
  callback: "border-amber-500 bg-amber-100 text-amber-950",
  external: "border-slate-300 bg-slate-100 text-slate-700",
};

export function DayTimeline({
  day,
  fromHour,
  toHour,
  items,
  blocks,
  now,
  sessionHref,
}: {
  day: Date;
  fromHour: number;
  toHour: number;
  items: TimelineItem[];
  blocks: Block[];
  now: Date | null;
  sessionHref: (channel: Block["channel"]) => string;
}) {
  const origin = new Date(day);
  origin.setHours(fromHour, 0, 0, 0);
  const top = (d: Date) => Math.max(0, ((d.getTime() - origin.getTime()) / 3_600_000) * HOUR_PX);
  const height = (s: Date, e: Date) => Math.max(20, ((e.getTime() - s.getTime()) / 3_600_000) * HOUR_PX - 2);
  const hours = Array.from({ length: toHour - fromHour + 1 }, (_, i) => fromHour + i);
  const total = (toHour - fromHour) * HOUR_PX;
  const inRange = (d: Date) => d.getHours() >= fromHour && d.getHours() < toHour;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="relative rounded-xl border border-slate-200 bg-white" style={{ height: total + 24 }}>
        <div className="absolute inset-x-0 top-3" style={{ height: total }}>
          {hours.map((h) => (
            <div key={h} className="absolute inset-x-0 flex items-start" style={{ top: (h - fromHour) * HOUR_PX }}>
              <span className="-mt-2 w-14 shrink-0 pr-2 text-right text-xs tabular-nums text-slate-400">{String(h).padStart(2, "0")}:00</span>
              <span className="mt-0 h-px flex-1 bg-slate-100" />
            </div>
          ))}

          {blocks.map((b, i) => {
            const st = CHANNEL_STYLE[b.channel];
            const gcal = buildGoogleCalendarUrl({ title: `${st.label} (${b.count})`, details: "Créneau de prospection conseillé par le CRM", start: b.start, end: b.end });
            return (
              <div
                key={`b${i}`}
                className={`absolute left-16 right-3 flex items-start justify-between gap-2 overflow-hidden rounded-lg border-2 border-dashed px-3 py-1.5 text-xs ${st.cls}`}
                style={{ top: top(b.start), height: height(b.start, b.end) }}
              >
                <span className="min-w-0">
                  <span className="font-bold">
                    {format(b.start, "HH:mm")}–{format(b.end, "HH:mm")} · {st.label}
                  </span>{" "}
                  <span className="opacity-80">· {b.count} tâche{b.count > 1 ? "s" : ""} · créneau conseillé</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <a href={gcal} target="_blank" rel="noopener noreferrer" className="rounded-md bg-white/70 px-2 py-0.5 font-semibold hover:bg-white" title="Bloquer ce créneau dans Google Agenda">
                    + Agenda
                  </a>
                  <Link href={sessionHref(b.channel)} className={`rounded-md px-2 py-0.5 font-semibold text-white ${st.btn}`}>
                    Lancer →
                  </Link>
                </span>
              </div>
            );
          })}

          {items
            .filter((it) => inRange(it.start))
            .map((it) => {
              const body = (
                <>
                  <span className="font-bold tabular-nums">{format(it.start, "HH:mm")}</span> <span className="font-semibold">{it.title}</span>
                  {it.subtitle && <span className="opacity-80"> · {it.subtitle}</span>}
                </>
              );
              const cls = `absolute left-20 right-6 overflow-hidden rounded-lg border px-3 py-1 text-xs shadow-sm ${KIND_STYLE[it.kind]} ${it.done ? "opacity-50 line-through" : ""}`;
              const style = { top: top(it.start), height: height(it.start, it.end) };
              return it.href ? (
                <Link key={it.id} href={it.href} className={`${cls} hover:ring-2 hover:ring-blue-400`} style={style}>
                  {body}
                </Link>
              ) : (
                <div key={it.id} className={cls} style={style}>
                  {body}
                </div>
              );
            })}

          {now && inRange(now) && (
            <div className="pointer-events-none absolute left-14 right-0 flex items-center" style={{ top: top(now) }}>
              <span className="h-2.5 w-2.5 -translate-x-1 rounded-full bg-red-500" />
              <span className="h-0.5 flex-1 bg-red-500" />
            </div>
          )}
        </div>
      </div>

      <aside className="flex flex-col gap-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <h2 className="font-semibold">Créneaux conseillés</h2>
          {blocks.length === 0 ? (
            <p className="mt-1 text-slate-500">Rien à placer : la prospection du jour est faite, ou l&apos;agenda est plein.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {blocks.map((b, i) => (
                <li key={i} className="flex items-center justify-between gap-2">
                  <span>
                    <span className="font-semibold tabular-nums">{format(b.start, "HH:mm")}</span> {CHANNEL_STYLE[b.channel].label.toLowerCase()} ({b.count})
                  </span>
                  <Link href={sessionHref(b.channel)} className="text-xs font-semibold text-blue-800 hover:underline">
                    Lancer →
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-slate-500">
            Placés dans ton temps libre, entre démos, rappels promis et événements Google. « + Agenda » bloque le créneau dans Google Agenda.
          </p>
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
          <p className="mb-1.5 font-semibold text-slate-800">Légende</p>
          <p>
            <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded bg-blue-950 align-middle" />
            Démo, visite, rendez-vous
          </p>
          <p>
            <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded bg-amber-400 align-middle" />
            Rappel promis (heure fixe)
          </p>
          <p>
            <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded bg-slate-300 align-middle" />
            Événement Google Agenda
          </p>
          <p>
            <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded border-2 border-dashed border-violet-400 align-middle" />
            Créneau conseillé
          </p>
        </section>
      </aside>
    </div>
  );
}

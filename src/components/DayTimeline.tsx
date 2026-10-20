import Link from "next/link";
import { endOfDay, format, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { syncGoogle } from "@/lib/google";
import { agendaEvents, layoutColumns, type AgendaEvent } from "@/lib/agendaData";
import { toneOf } from "@/components/agenda/agendaStyle";

const ROW = 44;

/** Où mène un clic : la tâche à traiter, sinon la fiche, la visio Google, ou le jour dans l'agenda. */
const hrefOf = (e: AgendaEvent) => e.treat ?? (e.companyId ? `/companies/${e.companyId}` : (e.meetUrl ?? `/calendar?view=day&focus=${e.id}`));

/** Agenda du jour en frise horizontale (heures de gauche à droite) : rendez-vous du CRM, rappels promis, sessions et Google Agenda. */
export async function DayTimeline({ userId }: { userId: string }) {
  const now = new Date();
  const [sync, entries] = await Promise.all([
    // Google ne doit jamais empêcher la page de s'afficher : sans réponse, la frise montre les seuls événements du CRM.
    syncGoogle(startOfDay(now), endOfDay(now), { onlyUserId: userId }).catch(() => ({ external: [] })),
    prisma.calendarEntry.findMany({
      where: { date: { gte: startOfDay(now), lte: endOfDay(now) }, OR: [{ ownerId: userId }, { participants: { some: { id: userId } } }] },
      orderBy: { date: "asc" },
      include: { company: { select: { name: true, status: true } }, contact: { select: { name: true, email: true, phone: true } }, owner: { select: { displayName: true } } },
    }),
  ]);
  const { events, allDay } = agendaEvents(entries, sync.external);
  // 8 h – 20 h, élargi si un événement tombe en dehors.
  const from = Math.min(8, ...events.map((e) => Math.floor(e.startMin / 60)));
  const to = Math.max(20, ...events.map((e) => Math.ceil(e.endMin / 60)));
  const span = (to - from) * 60;
  const pct = (min: number) => `${((min - from * 60) / span) * 100}%`;
  const placed = layoutColumns(events);
  const rows = Math.max(1, ...placed.map((e) => e.col + 1));
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5" data-testid="day-timeline">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-medium">
          Agenda du jour <span className="ml-1 text-sm font-normal text-slate-500 first-letter:uppercase">{format(now, "EEEE d MMMM", { locale: fr })}</span>
        </h2>
        <Link href="/calendar?view=day&who=me" className="text-sm text-slate-600 hover:text-slate-900">
          Ouvrir l&apos;agenda →
        </Link>
      </div>
      {allDay.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {allDay.map((a) => (
            <span key={a.id} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
              {a.title}
            </span>
          ))}
        </div>
      )}
      <div className="overflow-x-auto pb-1">
        <div className="relative min-w-[720px] px-3">
          <div className="relative h-5 text-[11px] text-slate-400">
            {hours.map((h) => (
              <span key={h} className="absolute -translate-x-1/2" style={{ left: pct(h * 60) }}>
                {h} h
              </span>
            ))}
          </div>
          <div className="relative rounded-lg bg-slate-50" style={{ height: rows * ROW + 8 }}>
            {hours.map((h) => (
              <span key={h} className="absolute inset-y-0 w-px bg-slate-200" style={{ left: pct(h * 60) }} />
            ))}
            {placed.map((e) => {
              const tone = toneOf(e);
              return (
                <Link
                  key={e.id}
                  href={hrefOf(e)}
                  title={`${e.time}–${e.endTime} · ${e.title}${e.contact ? ` · ${e.contact}` : ""} (${e.typeLabel})`}
                  className={`absolute flex flex-col justify-center overflow-hidden rounded-md border-l-4 px-1.5 text-xs leading-tight ${tone.card}`}
                  style={{ left: pct(e.startMin), width: `calc(${pct(from * 60 + e.endMin - e.startMin)} - 2px)`, top: 4 + e.col * ROW, height: ROW - 4 }}
                >
                  <span className="truncate font-semibold">{e.title}</span>
                  <span className="truncate opacity-75">{e.time}</span>
                </Link>
              );
            })}
            {nowMin >= from * 60 && nowMin <= to * 60 && (
              <span className="absolute inset-y-0 w-0.5 bg-red-500" style={{ left: pct(nowMin) }} title={`Maintenant · ${format(now, "HH:mm")}`} />
            )}
            {events.length === 0 && <p className="absolute inset-0 flex items-center justify-center text-sm text-slate-500">Aucun rendez-vous aujourd&apos;hui.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

import Link from "next/link";
import { endOfDay, format, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { syncGoogle } from "@/lib/google";
import { agendaEvents, layoutColumns, type AgendaEvent } from "@/lib/agendaData";
import { getAgendaColors, getGoogleLooks } from "@/lib/settings";
import { googleTone, toneOf } from "@/components/agenda/agendaStyle";

/** Durée minimale affichée d'un événement (un rappel de 15 min reste lisible). */
const MIN_MINUTES = 30;

/** Où mène un clic : la tâche à traiter, sinon la fiche, la visio Google, ou le jour dans l'agenda. */
const hrefOf = (e: AgendaEvent) => e.treat ?? (e.companyId ? `/companies/${e.companyId}` : (e.meetUrl ?? `/calendar?view=day&focus=${e.id}`));

/**
 * Agenda du jour à la verticale (heures de haut en bas, colonne de gauche de Ma journée) : rendez-vous du CRM, rappels promis,
 * sessions et Google Agenda ; les événements qui se chevauchent sont côte à côte, l'heure actuelle est marquée en rouge.
 * La frise tient dans la hauteur de l'écran, quelle qu'elle soit : les positions sont en pourcentage de sa hauteur.
 */
export async function DayTimeline({ userId }: { userId: string }) {
  const now = new Date();
  const [sync, entries, people, colors] = await Promise.all([
    // Google ne doit jamais empêcher la page de s'afficher : sans réponse, l'agenda montre les seuls événements du CRM.
    syncGoogle(startOfDay(now), endOfDay(now), { onlyUserId: userId }).catch(() => ({ external: [] })),
    prisma.calendarEntry.findMany({
      where: { date: { gte: startOfDay(now), lte: endOfDay(now) }, OR: [{ ownerId: userId }, { participants: { some: { id: userId } } }] },
      orderBy: { date: "asc" },
      include: { company: { select: { name: true, status: true } }, contact: { select: { name: true, email: true, phone: true } }, owner: { select: { displayName: true } } },
    }),
    // Ordre des comptes : les événements Google prennent la couleur de l'agenda de la personne, comme dans l'Agenda.
    prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: { id: true } }),
    getAgendaColors(),
  ]);
  const { events, allDay } = agendaEvents(entries, sync.external, people.map((u) => u.id), colors, await getGoogleLooks(sync.external.map((x) => x.id)));
  // 8 h – 20 h, élargi si un événement tombe en dehors.
  const from = Math.min(8, ...events.map((e) => Math.floor(e.startMin / 60)));
  const to = Math.max(20, ...events.map((e) => Math.ceil(e.endMin / 60)));
  const y = (min: number) => ((min - from * 60) / ((to - from) * 60)) * 100;
  // Placement sur la durée affichée (au moins MIN_MINUTES) : deux blocs ne se recouvrent jamais.
  const placed = layoutColumns(events.map((e) => ({ ...e, endMin: Math.max(e.endMin, e.startMin + MIN_MINUTES) })));
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4" data-testid="day-timeline">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-medium">
          Agenda du jour <span className="ml-1 block text-sm font-normal text-slate-500 first-letter:uppercase">{format(now, "EEEE d MMMM", { locale: fr })}</span>
        </h2>
        <Link href="/calendar?view=day&who=me" className="text-sm text-slate-600 hover:text-slate-900">
          Ouvrir l&apos;agenda →
        </Link>
      </div>
      {allDay.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {allDay.map((a) => (
            <span key={a.id} className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${googleTone(a.slot).chip}`}>
              {a.title}
            </span>
          ))}
        </div>
      )}
      <div className="relative h-[max(26rem,calc(100dvh-19rem))]">
        {hours.map((h) => (
          <div key={h} className="absolute inset-x-0 flex items-start gap-2" style={{ top: `${y(h * 60)}%` }}>
            <span className="-mt-2 w-9 shrink-0 text-right text-[11px] tabular-nums text-slate-400">{h} h</span>
            <span className="h-px flex-1 bg-slate-200" />
          </div>
        ))}
        <div className="absolute inset-y-0 left-11 right-0">
          {placed.map((e) => {
            const tone = toneOf(e);
            const minutes = e.endMin - e.startMin;
            return (
              <Link
                key={e.id}
                href={hrefOf(e)}
                title={`${e.time}–${e.endTime} · ${e.title}${e.contact ? ` · ${e.contact}` : ""} (${e.typeLabel})`}
                className={`absolute flex flex-col overflow-hidden rounded-md border-l-4 px-2 py-1 text-xs leading-tight ${tone.card} ${e.status === "DONE" ? "line-through opacity-55" : ""}`}
                style={{ top: `${y(e.startMin)}%`, height: `calc(${y(e.endMin) - y(e.startMin)}% - 2px)`, left: `${(e.col / e.cols) * 100}%`, width: `calc(${100 / e.cols}% - 4px)` }}
              >
                {/* Le nom passe à la ligne (jamais coupé au milieu) ; le type et le contact s'ajoutent quand il y a la place. */}
                <span className={`break-words font-semibold ${minutes >= 60 ? "line-clamp-2" : "line-clamp-1"}`}>{e.title}</span>
                <span className="truncate opacity-75">
                  {e.time}–{e.endTime}
                  {e.cols === 1 ? ` · ${e.typeLabel}` : ""}
                </span>
                {minutes > 60 && e.contact && <span className="truncate opacity-75">{e.contact}</span>}
              </Link>
            );
          })}
          {events.length === 0 && <p className="absolute inset-x-0 top-1/3 text-center text-sm text-slate-500">Aucun rendez-vous aujourd&apos;hui.</p>}
        </div>
        {nowMin >= from * 60 && nowMin <= to * 60 && (
          <div className="pointer-events-none absolute inset-x-0 flex items-center" style={{ top: `${y(nowMin)}%` }} title={`Maintenant · ${format(now, "HH:mm")}`}>
            <span className="ml-9 h-2 w-2 rounded-full bg-red-500" />
            <span className="h-0.5 flex-1 bg-red-500" />
          </div>
        )}
      </div>
    </section>
  );
}

import Link from "next/link";
import { addDays, endOfDay, format, startOfDay } from "date-fns";
import { isHoliday, isOffDay, workday } from "@/lib/dates";
import { backFrom, leaveOn } from "@/lib/leaves";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { REPLY_NOTE_PREFIX, isFixedTime, isReplyTask } from "@/lib/outcomes";
import { treatHref } from "@/lib/treat";
import { LinkedText } from "@/components/LinkedText";
import { BriefButton } from "@/components/BriefButton";
import type { CalendarEntryType, Prisma } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE, ENTRY_RATED } from "@/lib/companyFilters";
import { ENTRY_FOLLOW, ENTRY_PROSPECTING, isFollowStatus } from "@/lib/followUp";
import { todayObjective } from "@/lib/weekly";
import { getCallSlots } from "@/lib/callSlotSettings";

const CHANNELS: { key: "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP"; label: string; verb: string; types: CalendarEntryType[]; className: string }[] = [
// Carte sobre : fond de carte, filet et chiffre à la couleur du canal (la même partout dans le CRM).
  { key: "CALL", label: "Appels", verb: "Démarrer les appels", types: ["CALL"], className: "border-l-violet-500 [&_.ink]:text-violet-700" },
  { key: "EMAIL", label: "Mails", verb: "Démarrer les mails", types: ["EMAIL", "FOLLOW_UP"], className: "border-l-red-500 [&_.ink]:text-red-700" },
  { key: "LINKEDIN", label: "LinkedIn", verb: "Démarrer LinkedIn", types: ["LINKEDIN"], className: "border-l-sky-600 [&_.ink]:text-sky-700" },
  { key: "WHATSAPP", label: "WhatsApp", verb: "Démarrer WhatsApp", types: ["WHATSAPP"], className: "border-l-green-600 [&_.ink]:text-green-700" },
];
const channelCard = "flex items-center justify-between gap-3 rounded-lg border border-l-4 border-slate-200 bg-white px-4 py-3 text-slate-800 transition-colors hover:bg-slate-50";

/** Jour off (week-end, jour férié, congé, journée non travaillée chaque semaine) : ni prospection ni tâches ce jour-là. */
export function OffDayNotice({ day, leave }: { day: Date; leave?: { end: string; weekly: boolean } | null }) {
  const until = leave && !leave.weekly ? leave.end : undefined;
  const back = until ? backFrom(until) : leave ? workday(addDays(day, 1)) : workday(day);
  const [title, why] = until
    ? ["Tu es en congé", `Pas de prospection jusqu'au ${format(new Date(`${until}T12:00`), "d MMMM", { locale: fr })} inclus : tes tâches t'attendent à ton retour.`]
    : leave
      ? ["Jour non travaillé", "Tu ne travailles pas ce jour-là chaque semaine : pas de prospection, tes tâches passent au jour suivant."]
      : isHoliday(day)
        ? ["C'est un jour férié", "Pas de prospection les jours fériés : aucune tâche aujourd'hui."]
        : ["C'est le week-end", "Pas de prospection le samedi et le dimanche : aucune tâche ces jours-là."];
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col gap-2">
      <h2 className="font-semibold text-lg">{title}</h2>
      <p className="text-sm text-slate-600">{why} Tout reprend {format(back, "EEEE d MMMM", { locale: fr })}.</p>
      <Link href={`/today?date=${format(back, "yyyy-MM-dd")}`} className="self-start text-sm font-semibold text-blue-800 hover:underline">
        Voir ce jour-là →
      </Link>
    </section>
  );
}

/** « Quoi faire maintenant » : démos du jour, réponses de prospects à traiter, puis la prospection due (relances en retard comprises). */
export async function NowPanel({ userId, restricted = false }: { userId: string; restricted?: boolean }) {
  const now = new Date();
  const leave = await leaveOn(userId, now);
  if (isOffDay(now) || leave) return <OffDayNotice day={now} leave={leave} />;
  const start = startOfDay(now);
  const end = endOfDay(now);
  // Un profil restreint ne voit que ses propres tâches (pas celles sans responsable).
  // Les entreprises de pertinence « Peu » sont hors pipeline : rien à faire pour elles.
  const mine: Prisma.CalendarEntryWhereInput = {
    AND: [ENTRY_IN_PIPELINE],
    // Tâches dont on est responsable, ou sur lesquelles on a été ajouté (« Avec aussi »).
    ...(restricted
      ? { OR: [{ ownerId: userId }, { participants: { some: { id: userId } } }] }
      : { OR: [{ ownerId: userId }, { ownerId: null }, { participants: { some: { id: userId } } }] }),
  };

  const scoped = (scope: Prisma.CalendarEntryWhereInput): Prisma.CalendarEntryWhereInput => ({ ...mine, AND: [ENTRY_IN_PIPELINE, scope] });
  const dueWhere = (scope: Prisma.CalendarEntryWhereInput): Prisma.CalendarEntryWhereInput => ({
    status: "PLANNED",
    type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] },
    date: { lte: end },
    ...scoped(scope),
  });

  const [goal, slots, demosAll, repliesAll, due, dueFollow, timedAll] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } }).then((u) => (u ? todayObjective({ uid: userId, displayName: u.displayName }).catch(() => null) : null)),
    getCallSlots(),
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: "DEMO", date: { gte: start, lte: end }, ...mine },
      orderBy: { date: "asc" },
      include: { company: { select: { id: true, name: true } }, contact: { select: { name: true } } },
    }),
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: "EMAIL", notes: { startsWith: REPLY_NOTE_PREFIX }, ...mine },
      orderBy: { date: "asc" },
      take: 8,
      include: { company: { select: { id: true, name: true, status: true } }, contact: { select: { name: true } } },
    }),
    // La prospection du jour ne compte plus les clients en suivi (démo et après) : ils ont leur propre ligne, vers « Suivre ».
    prisma.calendarEntry.findMany({ where: dueWhere({ AND: [ENTRY_PROSPECTING, ENTRY_RATED] }), select: { type: true, date: true, notes: true } }),
    prisma.calendarEntry.findMany({ where: dueWhere(ENTRY_FOLLOW), select: { type: true, date: true, notes: true } }),
    // Rappels promis à heure fixe aujourd'hui (repérés ensuite d'après leur marque).
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] }, date: { gte: start, lte: end }, ...scoped({}) },
      orderBy: { date: "asc" },
      take: 200,
      include: { company: { select: { id: true, name: true, status: true } }, contact: { select: { name: true } } },
    }),
  ]);
  const promised = timedAll.filter((e) => e.company && isFixedTime(e)).slice(0, 8);

  // Démos et réponses de prospects sont toujours liées à une entreprise.
  const hasCompany = <T extends { company: { id: string; name: string } | null }>(e: T): e is T & { company: { id: string; name: string } } => e.company !== null;
  const demos = demosAll.filter(hasCompany);
  const replies = repliesAll.filter(hasCompany);

  const perChannel = CHANNELS.map((c) => {
    const rows = due.filter((d) => c.types.includes(d.type) && !isReplyTask(d.notes));
    return { ...c, total: rows.length, late: rows.filter((d) => d.date < start).length };
  });
  const perFollow = CHANNELS.map((c) => {
    const rows = dueFollow.filter((d) => c.types.includes(d.type) && !isReplyTask(d.notes));
    return { ...c, total: rows.length, late: rows.filter((d) => d.date < start).length };
  });
  const nothing = demos.length === 0 && promised.length === 0 && replies.length === 0 && perChannel.every((c) => c.total === 0) && perFollow.every((c) => c.total === 0);
  const day = format(now, "EEEE d MMMM", { locale: fr });

  return (
    <section className="rounded-lg border-2 border-violet-200 bg-violet-50/40 p-5 flex flex-col gap-4">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="font-semibold text-lg">À faire maintenant</h2>
        <span className="flex items-baseline gap-3">
          <span className="text-sm text-slate-500 capitalize">{day}</span>
          <Link href="/today" className="text-sm font-semibold text-blue-800 hover:underline">
            Toutes les tâches du jour →
          </Link>
        </span>
      </div>

      {(goal && goal.calls + goal.mails > 0) || slots.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-white px-4 py-2.5 text-sm ring-1 ring-inset ring-violet-100" data-testid="now-goal">
          {goal && goal.calls + goal.mails > 0 && (
            <span>
              <span aria-hidden>🎯 </span>
              <strong>Objectif du jour :</strong> {goal.callsDone} / {goal.calls} appels · {goal.mailsDone} / {goal.mails} mails
            </span>
          )}
          {slots.length > 0 && (
            <span className="text-slate-600">
              📞 Créneaux d&apos;appels : {slots.map((s) => `${s.start}–${s.end}`).join(", ")}
            </span>
          )}
          <Link href="/semaine" className="ml-auto text-sm font-semibold text-blue-800 hover:underline">
            Ma semaine →
          </Link>
        </div>
      ) : null}

      {demos.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Démos du jour</h3>
          <ul className="flex flex-col gap-2">
            {demos.map((d) => (
              <li key={d.id} className="rounded-lg border border-blue-200 bg-white px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="font-mono text-sm font-bold text-blue-950">{format(d.date, "HH:mm")}</span>
                  <Link href={`/companies/${d.company.id}`} className="font-semibold hover:underline">
                    {d.company.name}
                  </Link>
                  {d.contact && <span className="text-sm text-slate-500">— {d.contact.name}</span>}
                  {d.notes && <LinkedText text={d.notes} className="text-sm text-slate-600" />}
                </div>
                <span className="flex items-center gap-2">
                  <BriefButton companyId={d.company.id} />
                  <Link href={`/companies/${d.company.id}`} className="rounded-md border border-black/15 px-3 py-1.5 text-sm font-medium hover:bg-slate-50">
                    Préparer la démo
                  </Link>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {promised.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-blue-900">Rappels promis ({promised.length})</h3>
          <ul className="flex flex-col gap-2">
            {promised.map((p) => {
              const soon = p.date.getTime() - now.getTime() <= 15 * 60_000;
              return (
                <li key={p.id} className={`rounded-lg border px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap ${soon ? "border-amber-300 bg-amber-50" : "border-blue-200 bg-white"}`}>
                  <div className="flex items-center gap-3 flex-wrap min-w-0">
                    <span className="font-mono text-sm font-bold text-blue-950">{format(p.date, "HH:mm")}</span>
                    <Link href={`/companies/${p.company!.id}`} className="font-semibold hover:underline">
                      {p.company!.name}
                    </Link>
                    {p.contact && <span className="text-sm text-slate-500">— {p.contact.name}</span>}
                    {p.notes && <span className="text-sm text-slate-600 truncate">{p.notes}</span>}
                  </div>
                  <Link href={treatHref(p) ?? `/companies/${p.company!.id}`} className="rounded-md bg-blue-950 text-white px-3 py-1.5 text-sm font-semibold hover:bg-blue-900">
                    {soon ? "C'est l'heure →" : "Traiter →"}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {replies.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-700">Réponses à traiter ({replies.length})</h3>
          <ul className="flex flex-col gap-2">
            {replies.map((r) => (
              <li key={r.id} className="rounded-lg border border-emerald-300 bg-white px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap min-w-0">
                  <Link href={`/companies/${r.company.id}`} className="font-semibold hover:underline">
                    {r.company.name}
                  </Link>
                  <span className="text-sm text-slate-600 truncate">{(r.notes ?? "").replace(REPLY_NOTE_PREFIX, "").replace(/^ de /, "")}</span>
                </div>
                <Link
                  href={`${isFollowStatus(r.company.status) ? "/suivre" : "/prospecter"}?canal=EMAIL&focus=${r.id}`}
                  className="rounded-md bg-emerald-600 text-white px-3 py-1.5 text-sm font-semibold hover:bg-emerald-700"
                >
                  Répondre →
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Prospection du jour</h3>
        {nothing ? (
          <p className="text-sm text-slate-600">
            Rien d&apos;urgent : tout est traité.{" "}
            <Link href="/prospecter" className="text-blue-800 underline">
              Remplir ma file
            </Link>{" "}
            pour continuer à prospecter.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {perChannel.map((c) => (
              <Link
                key={c.key}
                href={`/prospecter?canal=${c.key}`}
                className={`${channelCard} ${c.className} ${c.total === 0 ? "opacity-60" : ""}`}
              >
                <span className="flex flex-col">
                  <span className="ink text-2xl font-bold leading-none">{c.total}</span>
                  <span className="text-sm font-medium">
                    {c.label}
                    {c.late > 0 && <span className="ml-1.5 rounded-full bg-red-50 px-1.5 py-0.5 text-[11px] font-bold text-red-700">{c.late} en retard</span>}
                  </span>
                </span>
                <span className="ink text-sm font-semibold">{c.total > 0 ? `${c.verb} →` : "Rien à faire"}</span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {perFollow.some((c) => c.total > 0) && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-sky-700">Clients (démo et après)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {perFollow.map((c) => (
              <Link
                key={c.key}
                href={`/suivre?canal=${c.key}`}
                className={`${channelCard} border-l-sky-500 ${c.total === 0 ? "opacity-60" : ""}`}
              >
                <span className="flex flex-col">
                  <span className="text-2xl font-bold leading-none text-sky-700">{c.total}</span>
                  <span className="text-sm font-medium">
                    {c.label}
                    {c.late > 0 && <span className="ml-1.5 rounded-full bg-red-50 px-1.5 py-0.5 text-[11px] font-bold text-red-700">{c.late} en retard</span>}
                  </span>
                </span>
                <span className="text-sm font-semibold text-sky-700">{c.total > 0 ? "Clients →" : "Rien à faire"}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

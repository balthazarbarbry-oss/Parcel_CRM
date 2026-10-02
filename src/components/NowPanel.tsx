import Link from "next/link";
import { endOfDay, format, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { REPLY_NOTE_PREFIX, isFixedTime, isReplyTask } from "@/lib/outcomes";
import { treatHref } from "@/lib/treat";
import { LinkedText } from "@/components/LinkedText";
import type { CalendarEntryType, Prisma } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE, ENTRY_RATED } from "@/lib/companyFilters";
import { ENTRY_FOLLOW, ENTRY_PROSPECTING, isFollowStatus } from "@/lib/followUp";

// Une couleur par canal (mêmes teintes que l'agenda, Aujourd'hui et Prospecter), posée en accent sur une carte blanche.
const CHANNELS: { key: "CALL" | "EMAIL" | "LINKEDIN"; label: string; verb: string; types: CalendarEntryType[]; icon: string; accent: string; cta: string }[] = [
  { key: "CALL", label: "Appels", verb: "Lancer les appels", types: ["CALL"], icon: "📞", accent: "bg-violet-100 text-violet-700", cta: "text-violet-700" },
  { key: "EMAIL", label: "Mails", verb: "Lancer les mails", types: ["EMAIL", "FOLLOW_UP"], icon: "✉️", accent: "bg-rose-100 text-rose-700", cta: "text-rose-700" },
  { key: "LINKEDIN", label: "LinkedIn", verb: "Lancer LinkedIn", types: ["LINKEDIN"], icon: "in", accent: "bg-sky-100 text-sky-700 font-bold", cta: "text-sky-700" },
];
const tile = "group flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm transition-all hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md";

/** « Quoi faire maintenant » : démos du jour, réponses de prospects à traiter, puis la prospection due (relances en retard comprises). */
export async function NowPanel({ userId, restricted = false }: { userId: string; restricted?: boolean }) {
  const now = new Date();
  const start = startOfDay(now);
  const end = endOfDay(now);
  // Un profil restreint ne voit que ses propres tâches (pas celles sans responsable).
  // Les entreprises de pertinence « Peu » sont hors pipeline : rien à faire pour elles.
  const mine: Prisma.CalendarEntryWhereInput = {
    AND: [ENTRY_IN_PIPELINE],
    ...(restricted ? { ownerId: userId } : { OR: [{ ownerId: userId }, { ownerId: null }] }),
  };

  const scoped = (scope: Prisma.CalendarEntryWhereInput): Prisma.CalendarEntryWhereInput => ({ ...mine, AND: [ENTRY_IN_PIPELINE, scope] });
  const dueWhere = (scope: Prisma.CalendarEntryWhereInput): Prisma.CalendarEntryWhereInput => ({
    status: "PLANNED",
    type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN"] },
    date: { lte: end },
    ...scoped(scope),
  });

  const [demosAll, repliesAll, due, dueFollow, timedAll] = await Promise.all([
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
      where: { status: "PLANNED", type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN"] }, date: { gte: start, lte: end }, ...scoped({}) },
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
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col gap-5">
      <div className="flex items-baseline justify-between flex-wrap gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-blue-700 text-sm text-white shadow-sm">⚡</span>
          À faire maintenant
        </h2>
        <span className="flex items-baseline gap-3">
          <span className="text-sm text-slate-500 capitalize">{day}</span>
          <Link href="/today" className="text-sm font-semibold text-blue-800 hover:underline">
            Ma journée →
          </Link>
        </span>
      </div>

      {demos.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Démos du jour</h3>
          <ul className="flex flex-col gap-2">
            {demos.map((d) => (
              <li key={d.id} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="font-mono text-sm font-bold text-blue-950">{format(d.date, "HH:mm")}</span>
                  <Link href={`/companies/${d.company.id}`} className="font-semibold hover:underline">
                    {d.company.name}
                  </Link>
                  {d.contact && <span className="text-sm text-slate-500">— {d.contact.name}</span>}
                  {d.notes && <LinkedText text={d.notes} className="text-sm text-slate-600" />}
                </div>
                <Link href={`/companies/${d.company.id}`} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
                  Préparer la démo
                </Link>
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
                  <Link href={treatHref(p) ?? `/companies/${p.company!.id}`} className="rounded-lg bg-blue-950 text-white shadow-sm px-3 py-1.5 text-sm font-semibold hover:bg-blue-900">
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
              <li key={r.id} className="rounded-xl border border-emerald-200 bg-emerald-50/40 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap min-w-0">
                  <Link href={`/companies/${r.company.id}`} className="font-semibold hover:underline">
                    {r.company.name}
                  </Link>
                  <span className="text-sm text-slate-600 truncate">{(r.notes ?? "").replace(REPLY_NOTE_PREFIX, "").replace(/^ de /, "")}</span>
                </div>
                <Link
                  href={`${isFollowStatus(r.company.status) ? "/suivre" : "/prospecter"}?canal=EMAIL&focus=${r.id}`}
                  className="rounded-lg bg-emerald-600 text-white shadow-sm px-3 py-1.5 text-sm font-semibold hover:bg-emerald-700"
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
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {perChannel.map((c) => (
              <Link key={c.key} href={`/prospecter?canal=${c.key}`} className={`${tile} ${c.total === 0 ? "opacity-60" : ""}`}>
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-lg ${c.accent}`}>{c.icon}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-2xl font-bold leading-none tabular-nums text-slate-900">{c.total}</span>
                  <span className="text-sm font-medium text-slate-600">
                    {c.label}
                    {c.late > 0 && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">{c.late} en retard</span>}
                  </span>
                </span>
                <span className={`whitespace-nowrap text-sm font-semibold ${c.total > 0 ? c.cta : "text-slate-400"}`}>{c.total > 0 ? `${c.verb} →` : "Rien à faire"}</span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {perFollow.some((c) => c.total > 0) && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-sky-700">Clients (démo et après)</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {perFollow.map((c) => (
              <Link key={c.key} href={`/suivre?canal=${c.key}`} className={`${tile} ${c.total === 0 ? "opacity-60" : ""}`}>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-lg text-sky-700">{c.icon}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-2xl font-bold leading-none tabular-nums text-slate-900">{c.total}</span>
                  <span className="text-sm font-medium text-slate-600">
                    {c.label}
                    {c.late > 0 && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">{c.late} en retard</span>}
                  </span>
                </span>
                <span className={`whitespace-nowrap text-sm font-semibold ${c.total > 0 ? "text-sky-700" : "text-slate-400"}`}>{c.total > 0 ? "Clients →" : "Rien à faire"}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

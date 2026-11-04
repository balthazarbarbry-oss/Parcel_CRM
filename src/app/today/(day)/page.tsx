import Link from "next/link";
import { addDays, endOfDay, format, isSameDay, startOfDay, subDays } from "date-fns";
import { isOffDay } from "@/lib/dates";
import { leaveOn } from "@/lib/leaves";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { updateCalendarEntryStatus } from "@/app/actions";
import { googleCalendarUrl } from "@/lib/gcal";
import { calendarEntryTypeLabels, companyRelevanceOrder, entrySubject, hasTime, voletLabels, voletOrder } from "@/lib/labels";
import { formatDuration, sessions } from "@/lib/sessions";
import { ENTRY_FOLLOW, ENTRY_PROSPECTING } from "@/lib/followUp";
import { currentUser } from "@/lib/currentUser";
import { DoneButton } from "@/components/StatusButtons";
import { FollowUpBadge } from "@/components/FollowUpBadge";
import { VoletDot } from "@/components/VoletBadge";
import { LinkedText } from "@/components/LinkedText";
import { ProductTaskBoard } from "@/components/ProductTaskBoard";
import { AdminTaskBoard } from "@/components/AdminTaskBoard";
import { DayHero } from "@/components/DayHero";
import { OffDayNotice } from "@/components/NowPanel";
import { isStorageConfigured } from "@/lib/supabaseStorage";
import { adminTaskCategoryLabels, adminTaskCategoryOrder } from "@/lib/labels";
import type { CalendarEntryType, Prisma, Volet } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE, ENTRY_RATED } from "@/lib/companyFilters";
import { LINKEDIN_REQUEST_NOTE, REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import { COCKPIT_TYPES, channelOf, treatHref } from "@/lib/treat";
import { LANES, LANE_ORDER, laneOf, priorityRank, reasonOf, type Lane } from "@/lib/priority";
import { ensureDayPlan } from "@/lib/dayPlan";
import { dayStats } from "@/lib/stats";
import { contactedChannels } from "@/lib/contactHistory";
import { getGoogleAccount, isGoogleConfigured } from "@/lib/google";

export const metadata = { title: "À faire aujourd'hui" };

export const dynamic = "force-dynamic";

type Entry = Awaited<
  ReturnType<typeof prisma.calendarEntry.findMany<{ include: { company: true; contact: true; owner: { select: { displayName: true } } } }>>
>[number];

const otherTypes: CalendarEntryType[] = ["VISIT", "OTHER"];
/** Lignes affichées par rubrique (les autres passent une par une dans la session), et maximum avec « Tout afficher ». */
const LANE_ROWS = 10;
const OVERDUE_MAX = 500;
const SESSION_CHANNEL: Record<string, string> = { mail: "EMAIL", call: "CALL", linkedin: "LINKEDIN", whatsapp: "WHATSAPP" };
const SESSION_ROWS = 40;

export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{
    who?: string;
    volet?: string;
    date?: string;
    retard?: string;
  }>;
}) {
  const { who: whoParam, volet: voletParam, date: dateParam, retard } = await searchParams;
  const now = new Date();
  const parsedDay = dateParam ? new Date(`${dateParam}T00:00`) : now;
  const viewDay = Number.isNaN(parsedDay.getTime()) ? now : parsedDay;
  const isToday = isSameDay(viewDay, now);
  const dayKey = format(viewDay, "yyyy-MM-dd");
  const volet = (voletOrder.includes(voletParam as Volet) ? voletParam : "all") as Volet | "all";

  const [user, users] = await Promise.all([
    currentUser(),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
  ]);
  const restricted = user?.role === "RESTRICTED";
  const who = restricted ? "me" : (whoParam ?? "me");
  const userOptions = users.map((u) => ({ id: u.id, displayName: u.displayName }));

  // Jour off (week-end, férié) pour tout le monde ; congé seulement dans sa propre vue.
  const leave = who === "me" && user ? await leaveOn(user.uid, viewDay) : null;
  if (isOffDay(viewDay) || leave) {
    return (
      <TodayShell viewDay={viewDay} now={now} isToday={isToday} who={who} volet={volet} user={user} restricted={restricted}>
        <OffDayNotice day={viewDay} leave={leave} />
      </TodayShell>
    );
  }

  if (volet === "TECH") {
    const productTasks = await prisma.productTask.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        assignees: { select: { id: true, displayName: true } },
        attachments: { orderBy: { createdAt: "asc" } },
        checklist: { orderBy: { order: "asc" } },
      },
    });
    return (
      <TodayShell viewDay={viewDay} now={now} isToday={isToday} who={who} volet={volet} user={user} restricted={restricted}>
        <ProductTaskBoard
          tasks={productTasks.map((t) => ({
            id: t.id,
            title: t.title,
            description: t.description,
            status: t.status,
            priority: t.priority,
            category: t.category,
            dueDate: t.dueDate ? t.dueDate.toISOString() : null,
            assigneeIds: t.assignees.map((u) => u.id),
            assigneeNames: t.assignees.map((u) => u.displayName),
            attachments: t.attachments.map((a) => ({
              id: a.id,
              url: a.url,
              name: a.name,
              contentType: a.contentType,
              content: a.content,
            })),
            checklist: t.checklist.map((c) => ({ id: c.id, text: c.text, done: c.done })),
          }))}
          users={userOptions}
          storageConfigured={isStorageConfigured()}
        />
      </TodayShell>
    );
  }

  if (volet === "ADMIN") {
    const adminTasks = await prisma.adminTask.findMany({
      orderBy: { createdAt: "desc" },
      include: { owner: { select: { displayName: true } } },
    });
    return (
      <TodayShell viewDay={viewDay} now={now} isToday={isToday} who={who} volet={volet} user={user} restricted={restricted}>
        {adminTaskCategoryOrder.map((category) => (
          <section key={category} className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
            <h2 className="font-medium text-lg">{adminTaskCategoryLabels[category]}</h2>
            <AdminTaskBoard
              tasks={adminTasks
                .filter((t) => t.category === category)
                .map((t) => ({
                  id: t.id,
                  title: t.title,
                  description: t.description,
                  link: t.link,
                  status: t.status,
                  priority: t.priority,
                  ownerId: t.ownerId,
                  ownerName: t.owner?.displayName ?? null,
                }))}
              users={userOptions}
              linkPlaceholder={category === "DOCS" ? "Lien vers le document (optionnel)" : "Lien (optionnel)"}
            />
          </section>
        ))}
      </TodayShell>
    );
  }

  // Règle de chargement : le filtre par responsable se fait en base (jamais « tout charger puis trier dans la page »).
  // Un profil restreint ne voit que ses propres tâches. Les tâches en retard s'accumulent : on n'en affiche qu'un nombre raisonnable.
  // Une tâche à plusieurs (« Avec aussi ») apparaît aussi dans la journée de chaque personne ajoutée.
  const personId = restricted || who === "me" ? (user?.uid ?? "") : who;
  const ownerWhere: Prisma.CalendarEntryWhereInput = restricted
    ? { OR: [{ ownerId: personId }, { participants: { some: { id: personId } } }] }
    : who === "all"
      ? {}
      : { OR: [{ ownerId: personId }, { ownerId: null }, { participants: { some: { id: personId } } }] };

  // Journée préparée toute seule (une fois par jour, au premier passage) : plus de bouton « Générer ma journée ».
  const mine = isToday && !restricted && who === "me";
  const plan = mine ? await ensureDayPlan(user) : null;

  // Les entreprises de pertinence « Peu » sont hors pipeline : leurs tâches n'apparaissent pas ici.
  const scope: Prisma.CalendarEntryWhereInput = { ...ownerWhere, ...(volet === "all" ? {} : { volet }), AND: [ENTRY_IN_PIPELINE] };
  const dayStart = startOfDay(viewDay);
  const dayEnd = endOfDay(viewDay);
  const showAll = retard === "tout";
  const entryInclude = { company: true, contact: true, owner: { select: { displayName: true } } } as const;
  // Prospection due (du jour et en retard) : jamais une entreprise « non classifiée » (sauf une réponse à traiter), ni un client en suivi.
  const prospectWhere: Prisma.CalendarEntryWhereInput = {
    status: "PLANNED",
    date: { lte: dayEnd },
    type: { in: COCKPIT_TYPES },
    ...scope,
    AND: [ENTRY_IN_PIPELINE, ENTRY_PROSPECTING, { OR: [ENTRY_RATED, { notes: { startsWith: REPLY_NOTE_PREFIX } }] }],
  };

  const [dueEntries, dueTotal, followEntries, timedEntries, othersEntries, recentDone, unratedHidden, stats, calendarAccount] = await Promise.all([
    prisma.calendarEntry.findMany({ where: prospectWhere, orderBy: [{ date: "asc" }, { createdAt: "asc" }], take: OVERDUE_MAX, include: entryInclude }),
    prisma.calendarEntry.count({ where: prospectWhere }),
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", date: { lte: dayEnd }, type: { in: COCKPIT_TYPES }, ...scope, AND: [ENTRY_IN_PIPELINE, ENTRY_FOLLOW] },
      orderBy: [{ date: "asc" }],
      take: SESSION_ROWS,
      include: entryInclude,
    }),
    // Démos du jour (et celles restées « prévues » dans le passé : leur résultat est à noter).
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: "DEMO", date: { lte: dayEnd }, ...scope },
      orderBy: [{ date: "asc" }],
      take: 50,
      include: entryInclude,
    }),
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: { in: otherTypes }, date: { lte: dayEnd }, ...scope },
      orderBy: [{ date: "asc" }],
      take: 100,
      include: entryInclude,
    }),
    prisma.calendarEntry.findMany({
      where: { status: "DONE", ...(restricted ? { ownerId: user?.uid ?? "" } : {}) },
      orderBy: [{ completedAt: "desc" }],
      take: 20,
      include: { company: true, owner: { select: { displayName: true } } },
    }),
    prisma.calendarEntry.count({
      where: { status: "PLANNED", date: { lte: dayEnd }, type: { in: COCKPIT_TYPES }, ...scope, AND: [ENTRY_IN_PIPELINE, ENTRY_PROSPECTING, { company: { is: { relevance: null } } }, { NOT: { notes: { startsWith: REPLY_NOTE_PREFIX } } }] },
    }),
    user && who === "me" && !restricted ? dayStats(user.uid) : null,
    user && isGoogleConfigured() ? getGoogleAccount(user.uid, "CALENDAR") : null,
  ]);
  const showOwner = who === "all";
  const nowMs = now.getTime();
  // État de chaque entreprise dans la pipe (déjà contactée ? en attente ?) : il décide de la rubrique et de l'ordre.
  const contacted = await contactedChannels(dueEntries.map((e) => e.companyId ?? "").filter(Boolean));
  const cls = (e: Entry) => ({ ...e, contacted: e.companyId ? (contacted.get(e.companyId) ?? []) : [], companyStatus: e.company?.status ?? null });

  // Rangement par priorité : ce qui ne peut pas attendre d'abord (voir lib/priority).
  const byLane = new Map<Lane, Entry[]>(LANE_ORDER.map((l) => [l, []]));
  for (const e of dueEntries) byLane.get(laneOf(cls(e)))!.push(e);
  for (const list of byLane.values()) {
    // Puis le travail du jour d'abord (un arriéré ne doit pas l'enterrer), puis les retards du plus récent au plus ancien.
    // Dans chaque rubrique, la pertinence de l'entreprise passe en premier.
    list.sort(
      (a, b) =>
        relevanceRank(a.company?.relevance ?? null) - relevanceRank(b.company?.relevance ?? null) ||
        Number(a.date < dayStart) - Number(b.date < dayStart) ||
        (a.date < dayStart ? b.date.getTime() - a.date.getTime() : 0) ||
        (b.company?.score ?? 0) - (a.company?.score ?? 0) ||
        a.date.getTime() - b.date.getTime()
    );
  }
  const fixed = [...byLane.get("fixed")!, ...timedEntries].sort((a, b) => a.date.getTime() - b.date.getTime());
  const lanes = LANE_ORDER.filter((l) => l !== "fixed").map((l) => ({ lane: l, entries: byLane.get(l)! }));
  const perChannel = (["CALL", "WHATSAPP", "EMAIL", "LINKEDIN"] as const).map((c) => {
    const rows = dueEntries.filter((e) => channelOf(e.type) === c);
    const def = sessions.find((d) => SESSION_CHANNEL[d.key] === c)!;
    return { channel: c, def, total: rows.length, late: rows.filter((e) => e.date < dayStart).length };
  });
  const remainingMinutes = perChannel.reduce((sum, c) => sum + c.total * c.def.minutesPerTask, 0);
  // « Démarrer » : la file du canal de la tâche la plus prioritaire (rappel dont l'heure approche, réponse, échange en cours…).
  const top = [...dueEntries].sort((a, b) => priorityRank(cls(a), nowMs) - priorityRank(cls(b), nowMs) || a.date.getTime() - b.date.getTime())[0];
  const sessionParams = (c: string) => {
    const params = new URLSearchParams({ canal: c, jour: dayKey });
    if (who === "all") params.set("who", "all");
    else if (who !== "me") {
      params.set("who", "all");
      params.set("owner", who);
    }
    return `/prospecter?${params.toString()}`;
  };
  const startHref = top ? sessionParams(channelOf(top.type)) : null;
  const soon = fixed.find((e) => e.date.getTime() >= nowMs - 15 * 60_000 && e.date.getTime() <= nowMs + 60 * 60_000);
  const hiddenTotal = dueTotal - dueEntries.length;
  const overdueHref = `/today?${new URLSearchParams({ date: dayKey, who, ...(volet !== "all" ? { volet } : {}), retard: "tout" }).toString()}`;
  const laneRows = showAll ? OVERDUE_MAX : LANE_ROWS;
  const shownTotal = lanes.reduce((n, l) => n + Math.min(l.entries.length, laneRows), 0) + byLane.get("fixed")!.length;
  const notShown = dueTotal - shownTotal;

  return (
    <TodayShell viewDay={viewDay} now={now} isToday={isToday} who={who} volet={volet} user={user} restricted={restricted}>
      <DayHero
        stats={stats}
        plan={plan}
        remaining={dueTotal}
        remainingMinutes={remainingMinutes}
        startHref={startHref}
        isToday={isToday}
        soon={soon ? { id: soon.id, at: format(soon.date, "HH:mm"), label: entrySubject(soon), contact: soon.contact?.name ?? null, href: treatHref(soon) ?? (soon.companyId ? `/companies/${soon.companyId}` : null) } : null}
        canFill={!restricted && isToday}
        unratedHidden={unratedHidden}
      />

      <nav aria-label="Par canal" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {perChannel.map(({ channel, def, total, late }) => (
          <Link
            key={channel}
            href={sessionParams(channel)}
            className={`group flex items-center justify-between gap-3 rounded-xl border border-l-4 border-slate-200 bg-white px-4 py-3 text-slate-800 transition-colors hover:bg-slate-50 ${def.accent}`}
          >
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-semibold text-slate-600">{def.title}</span>
              <span className="ink text-2xl font-bold tabular-nums leading-tight">{total}</span>
              <span className="text-xs text-slate-500">
                ≈ {formatDuration(total * def.minutesPerTask)}
                {late ? ` · dont ${late} en retard` : ""}
              </span>
            </span>
            <span className="ink whitespace-nowrap text-sm font-semibold">Démarrer →</span>
          </Link>
        ))}
      </nav>

      {fixed.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <h2 className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-black/5 bg-slate-50 px-5 py-3 font-semibold text-slate-900">
            <span className="flex items-center gap-2">
              <span aria-hidden className={`h-2.5 w-2.5 self-center rounded-full ${LANES.fixed.dot}`} />
              À heure fixe <span className="font-normal text-slate-500">· {fixed.length}</span>
            </span>
            <span className="text-xs font-normal text-slate-500">Démos, rappels promis et rendez-vous</span>
          </h2>
          <ul className="divide-y divide-slate-100">
            {fixed.map((e) => {
              const past = e.date.getTime() < nowMs - 15 * 60_000;
              const nowish = !past && e.date.getTime() <= nowMs + 15 * 60_000;
              return (
                <TaskRow
                  key={e.id}
                  entry={e}
                  showOwner={showOwner}
                  time={format(e.date, isSameDay(e.date, viewDay) ? "HH:mm" : "dd/MM HH:mm")}
                  reason={e.type === "DEMO" ? (past ? "Démo passée : note le résultat" : "Démo") : reasonOf(cls(e))}
                  highlight={isToday && nowish}
                  late={past && isToday}
                  meet={e.type === "DEMO" ? meetLinkOf(e.notes) : null}
                  calendarLink={hasTime(e.type) && !calendarAccount}
                />
              );
            })}
          </ul>
        </section>
      )}

      <div className="flex flex-col gap-4">
        {lanes
          .filter((l) => l.entries.length > 0)
          .map(({ lane, entries }) => (
            <section key={lane} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-x-3 border-b border-black/5 bg-slate-50 px-5 py-2.5">
                <h2 className="flex items-center gap-2 font-semibold text-slate-900">
                  <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${LANES[lane].dot}`} />
                  {LANES[lane].label} <span className="font-normal text-slate-500">· {entries.length}</span>
                </h2>
                <span className="text-xs text-slate-500">{LANES[lane].hint}</span>
              </div>
              <ul className="divide-y divide-slate-100">
                {entries.slice(0, laneRows).map((e) => (
                  <TaskRow key={e.id} entry={e} showOwner={showOwner} reason={reasonOf(cls(e))} late={e.date < dayStart} date={e.date < dayStart ? e.date : null} channelDot />
                ))}
              </ul>
              {entries.length > laneRows && (
                <p className="border-t border-slate-100 px-5 py-2 text-sm text-slate-600">
                  + {entries.length - laneRows} autre{entries.length - laneRows > 1 ? "s" : ""} : elles passent une par une dans la session.
                </p>
              )}
            </section>
          ))}
        {dueTotal === 0 && fixed.length === 0 && (
          <section className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-8 text-center">
            <p className="mt-1 font-semibold text-emerald-900">Rien à faire en prospection {isToday ? "aujourd'hui" : "ce jour-là"} : piste dégagée.</p>
          </section>
        )}
        {(notShown > 0 || hiddenTotal > 0) && (
          <p className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-950">
            <span>
              {Math.max(notShown, hiddenTotal).toLocaleString("fr-FR")} tâche{Math.max(notShown, hiddenTotal) > 1 ? "s" : ""} non affichée{Math.max(notShown, hiddenTotal) > 1 ? "s" : ""} ici (les plus
              prioritaires sont en haut).
            </span>
            {!showAll && (
              <Link href={overdueHref} className="font-semibold underline">
                {dueTotal > OVERDUE_MAX ? `Afficher les ${OVERDUE_MAX}` : "Tout afficher"}
              </Link>
            )}
            {startHref && (
              <Link href={startHref} className="font-semibold underline">
                Les traiter une par une
              </Link>
            )}
          </p>
        )}
        <FollowCard entries={followEntries} showOwner={showOwner} />
      </div>

      {othersEntries.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <h2 className="px-5 py-3 border-b border-slate-200 font-medium">Autres tâches ({othersEntries.length})</h2>
          <ul className="divide-y divide-slate-100">
            {othersEntries.map((e) => (
              <TaskRow
                key={e.id}
                entry={e}
                showOwner={showOwner}
                time={format(e.date, isSameDay(e.date, viewDay) ? "HH:mm" : "dd/MM")}
                late={e.date < dayStart}
                reason={calendarEntryTypeLabels[e.type]}
                calendarLink={hasTime(e.type) && !calendarAccount}
              />
            ))}
          </ul>
        </section>
      )}

      <details className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <summary className="cursor-pointer px-5 py-3 font-medium">
          Terminé récemment{restricted ? "" : " (toute l'équipe)"}
          <Link href="/historique?period=today" className="ml-3 text-xs font-semibold text-blue-800 hover:underline">
            Tout l&apos;historique →
          </Link>
        </summary>
        {recentDone.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">Aucune tâche marquée « Fait » pour le moment.</p>
        ) : (
          <ul className="divide-y divide-slate-100 border-t border-slate-200">
            {recentDone.map((e) => (
              <li key={e.id} className="px-5 py-3 flex items-center gap-4 text-sm flex-wrap">
                <span className="w-32 shrink-0 text-slate-500">{e.completedAt ? format(e.completedAt, "dd/MM HH:mm") : "—"}</span>
                <span className="shrink-0 rounded-full bg-emerald-50 text-emerald-800 text-xs px-2 py-1">{calendarEntryTypeLabels[e.type]}</span>
                {e.companyId ? (
                  <Link href={`/companies/${e.companyId}`} className="font-medium hover:underline">
                    {entrySubject(e)}
                  </Link>
                ) : (
                  <span className="font-medium">{entrySubject(e)}</span>
                )}
                <span className="ml-auto text-slate-500">
                  par <strong className="text-slate-700">{e.owner?.displayName ?? "quelqu'un"}</strong>
                </span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </TodayShell>
  );
}

const relevanceRank = (r: string | null) => {
  const i = companyRelevanceOrder.indexOf(r as (typeof companyRelevanceOrder)[number]);
  return i === -1 ? companyRelevanceOrder.length : i;
};

const meetLinkOf = (notes: string | null) => notes?.match(/https:\/\/meet\.google\.com\/[a-z0-9-]+/i)?.[0] ?? null;

function TodayShell({
  viewDay,
  now,
  isToday,
  who,
  volet,
  user,
  restricted,
  children,
}: {
  viewDay: Date;
  now: Date;
  isToday: boolean;
  who: string;
  volet: Volet | "all";
  user: { uid: string; displayName: string } | null;
  restricted: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {isToday ? "À faire aujourd'hui" : "À faire"}
          </h1>
          <p className="text-2xl sm:text-3xl font-bold text-slate-800 capitalize mt-1">
            {format(viewDay, "EEEE d MMMM yyyy", { locale: fr })}
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm flex-wrap">
          <div className="inline-flex rounded-md border border-black/15 overflow-hidden">
            <Link href={dayHref(subDays(viewDay, 1), who, volet)} className="px-3 py-1.5 hover:bg-slate-50" aria-label="Jour précédent">←</Link>
            <Link
              href={dayHref(now, who, volet)}
              className={`px-3 py-1.5 capitalize ${isToday ? "bg-brand text-on-brand" : "hover:bg-slate-50"}`}
            >
              {isToday ? "Aujourd'hui" : format(viewDay, "d MMM", { locale: fr })}
            </Link>
            <Link href={dayHref(addDays(viewDay, 1), who, volet)} className="px-3 py-1.5 hover:bg-slate-50" aria-label="Jour suivant">→</Link>
          </div>
          {!restricted && (
            <div className="inline-flex rounded-md border border-black/15 overflow-hidden">
              {[
                ...(user ? [{ key: "me", label: `${user.displayName} (moi)` }] : []),
                { key: "all", label: "Tout le monde" },
              ].map((t) => (
                <Link
                  key={t.key}
                  href={dayHref(viewDay, t.key, volet)}
                  className={`px-3 py-1.5 ${who === t.key ? "bg-brand text-on-brand" : "hover:bg-slate-50"}`}
                >
                  {t.label}
                </Link>
              ))}
            </div>
          )}
          <div className="inline-flex rounded-md border border-black/15 overflow-hidden">
            <Link
              href={dayHref(viewDay, who, "all")}
              className={`px-3 py-1.5 ${volet === "all" ? "bg-brand text-on-brand" : "hover:bg-slate-50"}`}
            >
              Tous les pôles
            </Link>
            {voletOrder.map((v) => (
              <Link
                key={v}
                href={dayHref(viewDay, who, v)}
                className={`px-3 py-1.5 ${volet === v ? "bg-brand text-on-brand" : "hover:bg-slate-50"}`}
              >
                {voletLabels[v]}
              </Link>
            ))}
          </div>
        </div>
      </div>
      {children}
    </div>
  );
}

/** Tâches du jour des clients en suivi (démo et après) : elles se traitent dans « Suivre ». */
function FollowCard({ entries, showOwner }: { entries: Entry[]; showOwner: boolean }) {
  if (entries.length === 0) return null;
  return (
    <section className="rounded-xl border border-sky-300 bg-white overflow-hidden">
      <div className="px-5 py-3 flex items-center justify-between gap-3 flex-wrap text-white bg-sky-500">
        <h3 className="font-semibold">
          Clients <span className="font-normal opacity-80">· {entries.length} tâche(s)</span>
        </h3>
        <Link href="/suivre" className="text-sm font-medium bg-white text-sky-700 rounded-md px-3 py-1.5 hover:bg-white/90 transition-colors">
          Voir les clients →
        </Link>
      </div>
      <ul className="divide-y divide-black/10">
        {entries.slice(0, SESSION_ROWS).map((e) => (
          <TaskRow key={e.id} entry={e} showOwner={showOwner} channelDot reason={e.notes ?? calendarEntryTypeLabels[e.type]} />
        ))}
      </ul>
    </section>
  );
}

function dayHref(day: Date, who: string, volet: Volet | "all") {
  const params = new URLSearchParams({ date: format(day, "yyyy-MM-dd") });
  if (who !== "me") params.set("who", who);
  if (volet !== "all") params.set("volet", volet);
  return `/today?${params.toString()}`;
}

const CHANNEL_DOT: Record<"CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP", { cls: string; label: string }> = {
  CALL: { cls: "bg-violet-100 text-violet-800", label: "Appel" },
  EMAIL: { cls: "bg-red-100 text-red-800", label: "Mail" },
  LINKEDIN: { cls: "bg-orange-100 text-orange-800", label: "LinkedIn" },
  WHATSAPP: { cls: "bg-green-100 text-green-800", label: "WhatsApp" },
};

function TaskRow({
  entry: e,
  showOwner,
  reason,
  time,
  date,
  late,
  highlight,
  channelDot,
  meet,
  calendarLink,
}: {
  entry: Entry;
  showOwner?: boolean;
  reason?: string;
  time?: string;
  date?: Date | null;
  late?: boolean;
  highlight?: boolean;
  channelDot?: boolean;
  meet?: string | null;
  calendarLink?: boolean;
}) {
  const href = treatHref(e);
  const dot = channelDot && COCKPIT_TYPES.includes(e.type) ? CHANNEL_DOT[channelOf(e.type)] : null;
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm ${highlight ? "bg-amber-50" : ""}`}>
      {!dot && <VoletDot volet={e.volet} />}
      {time && <span className={`w-20 shrink-0 font-semibold tabular-nums ${highlight ? "text-amber-700" : "text-slate-700"}`}>{time}</span>}
      {dot && <span className={`w-16 shrink-0 rounded-full px-2 py-0.5 text-center text-xs font-semibold ${dot.cls}`}>{dot.label}</span>}
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 max-sm:basis-full">
        {e.companyId ? (
          <Link href={`/companies/${e.companyId}`} className="font-semibold text-slate-900 hover:underline">
            {entrySubject(e)}
          </Link>
        ) : (
          <span className="font-semibold text-slate-900">{entrySubject(e)}</span>
        )}
        {e.contact && <span className="text-slate-500">· {e.contact.name}</span>}
        {reason && <span className="text-slate-600">· {reason}</span>}
        {e.notes && reason !== e.notes && e.type !== "DEMO" && e.notes !== LINKEDIN_REQUEST_NOTE && <LinkedText text={e.notes} className="text-slate-400" />}
      </span>
      <FollowUpBadge n={e.followUpNumber} />
      {late && (
        <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
          en retard{date ? ` · ${format(date, "dd/MM")}` : ""}
        </span>
      )}
      {showOwner && e.owner && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{e.owner.displayName}</span>}
      <span className="ml-auto flex items-center gap-2">
        {meet && (
          <a href={meet} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-strong">
            Rejoindre le Meet
          </a>
        )}
        {calendarLink && (
          <a href={googleCalendarUrl(e)} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-800 hover:underline">
            + Google Agenda
          </a>
        )}
        {href ? (
          <Link href={href} className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-on-brand hover:bg-brand-strong" title="Ouvrir dans le cockpit : résultat, suite et relances automatiques">
            Traiter →
          </Link>
        ) : (
          <DoneButton action={updateCalendarEntryStatus.bind(null, e.id, "DONE")} />
        )}
        <form action={updateCalendarEntryStatus.bind(null, e.id, "CANCELLED")}>
          <button className="rounded-md px-1.5 py-1 text-xs text-red-600 hover:bg-red-50" title="Supprimer la tâche (elle sort des listes)" aria-label="Supprimer la tâche">
            Supprimer
          </button>
        </form>
      </span>
    </li>
  );
}

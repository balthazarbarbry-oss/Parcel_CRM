import Link from "next/link";
import { addDays, endOfDay, format, isSameDay, startOfDay, subDays } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { PROSPECTING_STATUSES, syncProspectingStatuses } from "@/lib/statusSync";
import { deleteCalendarEntry, generateDailyQueue, markNoResponse, updateCalendarEntryStatus } from "@/app/actions";
import { googleCalendarUrl } from "@/lib/gcal";
import { SessionCalendarLink } from "@/components/SessionCalendarLink";
import { calendarEntryTypeLabels, entrySubject, hasTime, voletLabels, voletOrder } from "@/lib/labels";
import { formatDuration, sessions, type SessionDef } from "@/lib/sessions";
import { isFollowStatus } from "@/lib/followUp";
import { canFollowUp } from "@/lib/followUps";
import { currentUser } from "@/lib/currentUser";
import { DoneButton, NoResponseButton } from "@/components/StatusButtons";
import { CallOutcomeButtons } from "@/components/CallOutcomeButtons";
import { FollowUpBadge } from "@/components/FollowUpBadge";
import { VoletDot } from "@/components/VoletBadge";
import { LinkedText } from "@/components/LinkedText";
import { ProductTaskBoard } from "@/components/ProductTaskBoard";
import { AdminTaskBoard } from "@/components/AdminTaskBoard";
import { isStorageConfigured } from "@/lib/supabaseStorage";
import { adminTaskCategoryLabels, adminTaskCategoryOrder } from "@/lib/labels";
import type { CalendarEntryType, Prisma, Volet } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE, IN_PIPELINE } from "@/lib/companyFilters";

export const dynamic = "force-dynamic";

type Entry = Awaited<
  ReturnType<typeof prisma.calendarEntry.findMany<{ include: { company: true; contact: true; owner: { select: { displayName: true } } } }>>
>[number];

type Done = Awaited<
  ReturnType<typeof prisma.calendarEntry.findMany<{ include: { company: true; owner: { select: { displayName: true } } } }>>
>[number];

const otherTypes: CalendarEntryType[] = ["VISIT", "OTHER"];
/** Tâches en retard affichées d'emblée, et maximum si on demande à tout voir (elles s'accumulent avec les séquences de relance). */
const OVERDUE_SHOWN = 30;
const OVERDUE_MAX = 500;
/** Tâches détaillées par session sur la page : les autres se traitent depuis « Lancer la session ». */
const SESSION_CHANNEL: Record<string, string> = { mail: "EMAIL", call: "CALL", linkedin: "LINKEDIN" };
const SESSION_ROWS = 40;

export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{
    who?: string;
    volet?: string;
    date?: string;
    generated?: string;
    emailAdded?: string;
    linkedinAdded?: string;
    callAdded?: string;
    retard?: string;
  }>;
}) {
  const { who: whoParam, volet: voletParam, date: dateParam, generated, emailAdded, linkedinAdded, callAdded, retard } = await searchParams;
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
          <section key={category} className="rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-4">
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
  const ownerWhere: Prisma.CalendarEntryWhereInput = restricted
    ? { ownerId: user?.uid ?? "" }
    : who === "all"
      ? {}
      : { OR: [{ ownerId: who === "me" ? (user?.uid ?? "") : who }, { ownerId: null }] };
  // Les entreprises de pertinence « Peu » sont hors pipeline : leurs tâches n'apparaissent pas ici.
  const scope: Prisma.CalendarEntryWhereInput = { ...ownerWhere, ...(volet === "all" ? {} : { volet }), AND: [ENTRY_IN_PIPELINE] };
  const dayStart = startOfDay(viewDay);
  const showAllOverdue = retard === "tout";
  const entryInclude = { company: true, contact: true, owner: { select: { displayName: true } } } as const;

  // Mise à jour automatique des statuts (écriture) : inutile, et source de contention, pour un profil qui ne fait que consulter.
  if (!restricted) await syncProspectingStatuses();
  const [todayEntries, overdueTotal, overdueRecent, recentDone] = await Promise.all([
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", date: { gte: dayStart, lte: endOfDay(viewDay) }, ...scope },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      include: entryInclude,
    }),
    prisma.calendarEntry.count({ where: { status: "PLANNED", date: { lt: dayStart }, ...scope } }),
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", date: { lt: dayStart }, ...scope },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: showAllOverdue ? OVERDUE_MAX : OVERDUE_SHOWN,
      include: entryInclude,
    }),
    prisma.calendarEntry.findMany({
      where: { status: "DONE", ...(restricted ? { ownerId: user?.uid ?? "" } : {}) },
      orderBy: [{ completedAt: "desc" }],
      take: 20,
      include: { company: true, owner: { select: { displayName: true } } },
    }),
  ]);

  // « Reste à mettre en file » : réservé à ceux qui génèrent une journée, donc jamais calculé pour un profil restreint.
  const [emailBacklog, linkedinBacklog, callBacklog] = restricted
    ? [0, 0, 0]
    : await Promise.all([
    user
      ? prisma.company.count({
          where: {
            status: { in: PROSPECTING_STATUSES },
            assignedToId: user.uid,
            AND: [IN_PIPELINE],
            calendarEntries: { none: { type: "EMAIL", status: { not: "CANCELLED" } } },
            interactions: { none: { type: "EMAIL" } },
          },
        })
      : 0,
    user
      ? prisma.company.count({
          where: {
            status: { in: PROSPECTING_STATUSES },
            assignedToId: user.uid,
            AND: [IN_PIPELINE],
            calendarEntries: { none: { type: "LINKEDIN", status: { not: "CANCELLED" } } },
          },
        })
      : 0,
    prisma.company.count({
      where: { status: "TO_CALL", AND: [IN_PIPELINE], calendarEntries: { none: { type: "CALL", status: { not: "CANCELLED" } } } },
    }),
  ]);
  const showOwner = who === "all";

  const today = todayEntries;
  const overdue = [...overdueRecent].reverse(); // les plus récentes, dans l'ordre chronologique
  const overdueHidden = overdueTotal - overdue.length;
  const overdueHref = `/today?${new URLSearchParams({ date: dayKey, who, ...(volet !== "all" ? { volet } : {}), retard: "tout" }).toString()}`;
  const demos = today.filter((e) => e.type === "DEMO");
  const others = today.filter((e) => otherTypes.includes(e.type));
  const prospection = sessions.map((def) => ({
    def,
    // Les clients en suivi (démo et après) ont leur propre carte, vers « Suivre » : ils ne sont plus dans les sessions de prospection.
    entries: today.filter((e) => def.types.includes(e.type) && !(e.company && isFollowStatus(e.company.status))),
  }));
  const followEntries = today.filter((e) => e.company && isFollowStatus(e.company.status) && sessions.some((def) => def.types.includes(e.type)));

  return (
    <TodayShell viewDay={viewDay} now={now} isToday={isToday} who={who} volet={volet} user={user} restricted={restricted}>

      {generated === "1" && (
        <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-4 py-2">
          Journée générée : {emailAdded ?? 0} entreprise(s) en mail, {linkedinAdded ?? 0} en LinkedIn, {callAdded ?? 0} en cold call.
          {(Number(emailAdded) === 0 && Number(linkedinAdded) === 0 && Number(callAdded) === 0) && " Rien à ajouter (backlog vide ou déjà en file)."}
        </p>
      )}

      {!restricted && (
      <section className="rounded-lg border border-black/10 bg-white p-5">
        <h2 className="font-medium mb-3">Générer ma prospection du jour</h2>
        <p className="text-sm text-slate-600 mb-3">
          Reste à mettre en file : <strong>{emailBacklog.toLocaleString("fr-FR")}</strong> à contacter par mail,{" "}
          <strong>{linkedinBacklog.toLocaleString("fr-FR")}</strong> par LinkedIn,{" "}
          <strong>{callBacklog.toLocaleString("fr-FR")}</strong> à appeler.
        </p>
        <form action={generateDailyQueue} className="flex flex-wrap items-end gap-4">
          <input type="hidden" name="date" value={dayKey} />
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-slate-700">Entreprises à contacter par mail</span>
            <input type="number" name="emailCount" min={0} max={200} defaultValue={20} className="border border-black/15 rounded-md px-3 py-1.5 text-sm w-24" />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-slate-700">Entreprises à contacter par LinkedIn</span>
            <input type="number" name="linkedinCount" min={0} max={200} defaultValue={20} className="border border-black/15 rounded-md px-3 py-1.5 text-sm w-24" />
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-medium text-slate-700">Entreprises à appeler</span>
            <input type="number" name="callCount" min={0} max={200} defaultValue={15} className="border border-black/15 rounded-md px-3 py-1.5 text-sm w-24" />
          </label>
          <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 h-[34px] hover:bg-blue-900">
            Générer ma journée
          </button>
        </form>
      </section>
      )}

      {overdueTotal > 0 && (
        <section className="rounded-lg border border-red-200 bg-white overflow-hidden">
          <h2 className="px-5 py-3 border-b border-red-200 font-medium text-red-600">En retard ({overdueTotal.toLocaleString("fr-FR")})</h2>
          {overdueHidden > 0 && (
            <p className="px-5 py-2.5 border-b border-red-100 bg-red-50/50 text-sm text-slate-700 flex items-center gap-3 flex-wrap">
              <span>
                Les {overdue.length} plus récentes sont affichées ; {overdueHidden.toLocaleString("fr-FR")} plus ancienne{overdueHidden > 1 ? "s" : ""} non affichée
                {overdueHidden > 1 ? "s" : ""}.
              </span>
              <Link href="/prospecter" className="text-blue-800 underline">
                Les traiter dans Prospecter
              </Link>
              {!showAllOverdue && overdueTotal <= OVERDUE_MAX && (
                <Link href={overdueHref} className="text-blue-800 underline">
                  Tout afficher
                </Link>
              )}
              {!showAllOverdue && overdueTotal > OVERDUE_MAX && (
                <Link href={overdueHref} className="text-blue-800 underline">
                  Afficher les {OVERDUE_MAX}
                </Link>
              )}
            </p>
          )}
          <ul className="divide-y divide-black/10">
            {overdue.map((e) => (
              <TaskRow key={e.id} entry={e} showDate showType showLink={hasTime(e.type)} showOwner={showOwner} />
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-lg bg-blue-950 text-white overflow-hidden">
        <h2 className="px-5 py-3 font-semibold">
          Call de démo <span className="font-normal text-blue-200">· {demos.length}</span>
        </h2>
        {demos.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-blue-200">Aucun call de démo aujourd&apos;hui.</p>
        ) : (
          <ul className="divide-y divide-white/15 border-t border-white/15">
            {demos.map((e) => (
              <TaskRow key={e.id} entry={e} showTime showLink dark showOwner={showOwner} />
            ))}
          </ul>
        )}
      </section>

      <div className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold tracking-tight">Prospection</h2>
        {prospection.map(({ def, entries }) => (
          <Session key={def.key} def={def} entries={entries} showOwner={showOwner} dayKey={dayKey} who={who} />
        ))}
        <FollowCard entries={followEntries} showOwner={showOwner} />
      </div>

      {others.length > 0 && (
        <section className="rounded-lg border border-black/10 bg-white overflow-hidden">
          <h2 className="px-5 py-3 border-b border-black/10 font-medium">Autres tâches ({others.length})</h2>
          <ul className="divide-y divide-black/10">
            {others.map((e) => (
              <TaskRow key={e.id} entry={e} showTime showType showLink showOwner={showOwner} />
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-lg border border-black/10 bg-white overflow-hidden">
        <h2 className="px-5 py-3 border-b border-black/10 font-medium">Terminé récemment{restricted ? "" : " (toute l'équipe)"}</h2>
        {recentDone.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-500">Aucune tâche marquée « Fait » pour le moment.</p>
        ) : (
          <ul className="divide-y divide-black/10">
            {recentDone.map((e) => (
              <li key={e.id} className="px-5 py-3 flex items-center gap-4 text-sm flex-wrap">
                <span className="w-32 shrink-0 text-slate-500">
                  {e.completedAt ? format(e.completedAt, "dd/MM HH:mm") : "—"}
                </span>
                <span className="shrink-0 rounded-full bg-emerald-50 text-emerald-800 text-xs px-2 py-1">
                  {calendarEntryTypeLabels[e.type]}
                </span>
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
      </section>
    </TodayShell>
  );
}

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
              className={`px-3 py-1.5 capitalize ${isToday ? "bg-blue-950 text-white" : "hover:bg-slate-50"}`}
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
                  className={`px-3 py-1.5 ${who === t.key ? "bg-blue-950 text-white" : "hover:bg-slate-50"}`}
                >
                  {t.label}
                </Link>
              ))}
            </div>
          )}
          <div className="inline-flex rounded-md border border-black/15 overflow-hidden">
            <Link
              href={dayHref(viewDay, who, "all")}
              className={`px-3 py-1.5 ${volet === "all" ? "bg-blue-950 text-white" : "hover:bg-slate-50"}`}
            >
              Tous les volets
            </Link>
            {voletOrder.map((v) => (
              <Link
                key={v}
                href={dayHref(viewDay, who, v)}
                className={`px-3 py-1.5 ${volet === v ? "bg-blue-950 text-white" : "hover:bg-slate-50"}`}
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

function Session({
  def,
  entries,
  showOwner,
  dayKey,
  who,
}: {
  def: SessionDef;
  entries: Entry[];
  showOwner: boolean;
  dayKey: string;
  who: string;
}) {
  const details = entries
    .map((e) => `• ${entrySubject(e)}${e.contact ? ` (${e.contact.name})` : ""}${e.notes ? ` – ${e.notes}` : ""}`)
    .join("\n");
  // « Lancer la session » ouvre le cockpit de prospection (même écran que « Prospecter »), sur les tâches de ce jour.
  const params = new URLSearchParams({ canal: SESSION_CHANNEL[def.key] ?? "CALL", jour: dayKey });
  if (who === "all") params.set("who", "all");
  else if (who !== "me") {
    params.set("who", "all");
    params.set("owner", who);
  }
  const sessionHref = `/prospecter?${params.toString()}`;
  const buttonTextColor: Record<string, string> =
    { mail: "text-red-700", call: "text-violet-700", linkedin: "text-orange-700" };

  return (
    <section className="rounded-lg border border-black/10 bg-white overflow-hidden">
      <div className={`px-5 py-3 flex items-center justify-between gap-3 flex-wrap text-white ${def.header}`}>
        <h3 className="font-semibold">
          {def.title}{" "}
          <span className="font-normal opacity-80">
            · {entries.length} tâche(s) · ≈ {formatDuration(entries.length * def.minutesPerTask)}
          </span>
        </h3>
        {entries.length > 0 && (
          <div className="flex items-center gap-3">
            <Link
              href={sessionHref}
              className={`text-sm font-medium bg-white rounded-md px-3 py-1.5 hover:bg-white/90 transition-colors ${buttonTextColor[def.key] ?? "text-slate-900"}`}
            >
              Lancer la session →
            </Link>
            <SessionCalendarLink
              title={`Session ${def.title.toLowerCase()} (${entries.length})`}
              details={details}
              estimatedMinutes={entries.length * def.minutesPerTask}
            />
          </div>
        )}
      </div>
      {entries.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-500">Rien de prévu aujourd&apos;hui.</p>
      ) : (
        <ul className="divide-y divide-black/10">
          {entries.slice(0, SESSION_ROWS).map((e) => (
            <TaskRow key={e.id} entry={e} showOwner={showOwner} />
          ))}
          {entries.length > SESSION_ROWS && (
            <li className="px-5 py-3 text-sm text-slate-600">
              + {entries.length - SESSION_ROWS} autre{entries.length - SESSION_ROWS > 1 ? "s" : ""} tâche{entries.length - SESSION_ROWS > 1 ? "s" : ""} :{" "}
              <Link href={sessionHref} className="text-blue-800 underline">
                lance la session
              </Link>{" "}
              pour les traiter une par une.
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** Tâches du jour des clients en suivi (démo et après) : elles se traitent dans « Suivre ». */
function FollowCard({ entries, showOwner }: { entries: Entry[]; showOwner: boolean }) {
  if (entries.length === 0) return null;
  return (
    <section className="rounded-lg border border-sky-300 bg-white overflow-hidden">
      <div className="px-5 py-3 flex items-center justify-between gap-3 flex-wrap text-white bg-sky-500">
        <h3 className="font-semibold">
          Suivi des clients <span className="font-normal opacity-80">· {entries.length} tâche(s)</span>
        </h3>
        <Link href="/suivre" className="text-sm font-medium bg-white text-sky-700 rounded-md px-3 py-1.5 hover:bg-white/90 transition-colors">
          Suivre les clients →
        </Link>
      </div>
      <ul className="divide-y divide-black/10">
        {entries.slice(0, SESSION_ROWS).map((e) => (
          <TaskRow key={e.id} entry={e} showOwner={showOwner} />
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

function TaskRow({
  entry: e,
  showDate,
  showTime,
  showType,
  showLink,
  showOwner,
  dark,
}: {
  entry: Entry;
  showDate?: boolean;
  showTime?: boolean;
  showType?: boolean;
  showLink?: boolean;
  showOwner?: boolean;
  dark?: boolean;
}) {
  const muted = dark ? "text-blue-200" : "text-slate-500";
  const dateLabel = showDate
    ? format(e.date, hasTime(e.type) ? "dd/MM HH:mm" : "dd/MM")
    : showTime
      ? format(e.date, "HH:mm")
      : null;

  return (
    <li className="px-5 py-3 flex items-center gap-4 text-sm flex-wrap">
      <VoletDot volet={e.volet} />
      {dateLabel && <span className={`w-24 shrink-0 ${muted}`}>{dateLabel}</span>}
      {showType && (
        <span className="shrink-0 rounded-full bg-blue-50 text-blue-900 text-xs px-2 py-1 text-center">
          {calendarEntryTypeLabels[e.type]}
        </span>
      )}
      {e.companyId ? (
        <Link href={`/companies/${e.companyId}`} className="font-medium hover:underline">
          {entrySubject(e)}
        </Link>
      ) : (
        <span className="font-medium">{entrySubject(e)}</span>
      )}
      {e.contact && <span className={muted}>— {e.contact.name}</span>}
      <FollowUpBadge n={e.followUpNumber} />
      {showOwner && e.owner && (
        <span className={`text-xs rounded-full px-2 py-0.5 ${dark ? "bg-white/10 text-blue-100" : "bg-slate-100 text-slate-600"}`}>
          {e.owner.displayName}
        </span>
      )}
      {e.notes && <LinkedText text={e.notes} className={muted} />}
      <span className="ml-auto flex gap-3">
        {showLink && (
          <a
            href={googleCalendarUrl(e)}
            target="_blank"
            rel="noopener noreferrer"
            className={dark ? "text-white underline" : "text-blue-800 hover:underline"}
          >
            + Google Agenda
          </a>
        )}
        {e.type === "CALL" ? (
          <CallOutcomeButtons entryId={e.id} />
        ) : canFollowUp(e.type, e.followUpNumber) ? (
          <>
            <DoneButton action={updateCalendarEntryStatus.bind(null, e.id, "DONE")} label="Répondu" />
            <NoResponseButton action={markNoResponse.bind(null, e.id)} />
          </>
        ) : (
          <DoneButton action={updateCalendarEntryStatus.bind(null, e.id, "DONE")} />
        )}
        <form action={deleteCalendarEntry.bind(null, e.id)}>
          <button className={dark ? "text-red-300 hover:underline" : "text-red-600 hover:underline"}>Suppr.</button>
        </form>
      </span>
    </li>
  );
}

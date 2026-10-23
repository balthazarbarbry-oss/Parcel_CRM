import Link from "next/link";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { goalsWithProgress } from "@/lib/goals";
import { GoalBars } from "@/components/GoalBars";
import { NowPanel } from "@/components/NowPanel";
import { VoletBadge } from "@/components/VoletBadge";
import { currentUser } from "@/lib/currentUser";
import { completeAssignedTask, createCrmSuggestion } from "@/app/actions";
import {
  pipelineStatusLabels,
  pipelineStatusOrder,
  calendarEntryTypeLabels,
  hasTime,
  voletOrder,
  voletColors,
  PRE_DEMO_STATUSES,
  taskPriorityLabels,
  taskPriorityColors,
} from "@/lib/labels";
import type { PipelineStatus, Volet, TaskPriority } from "@/generated/prisma";
import type { GoalRow } from "@/components/GoalBars";
import { ENTRY_IN_PIPELINE, IN_PIPELINE, POOLS } from "@/lib/companyFilters";
import { ensureDayPlan } from "@/lib/dayPlan";
import { dailyAutoMerge } from "@/lib/autoMerge";
import { SpaceNav } from "@/components/SpaceNav";
import { DayTimeline } from "@/components/DayTimeline";
import { CHANNEL_ENTRY_TYPES } from "@/lib/outcomes";
import { LANES, LANE_LABELS, isCycleStage, stageLabel, stageOfEntry } from "@/lib/salesCycle";
import { conversationStages } from "@/lib/cycleEngine";

export const dynamic = "force-dynamic";

const UPCOMING_PER_POLE = 8;

/** Frise du parcours : « En attente » et « Perdu » n'y figurent pas, seulement dans la liste des entreprises. */
// « En veille » n'est pas une étape de la ligne : c'est une pause (sa tuile est à gauche).
const mainSteps = pipelineStatusOrder.filter((s) => s !== "ON_HOLD" && s !== "LOST" && s !== "STANDBY");

const circleColors: Partial<Record<PipelineStatus, string>> = {
  TO_CONTACT: "bg-red-100 border-red-300 text-red-700",
  TO_CALL: "bg-violet-100 border-violet-300 text-violet-700",
  DEMO_SCHEDULED: "bg-blue-200 border-blue-800 text-blue-900",
  AWAITING_TEST: "bg-indigo-100 border-indigo-300 text-indigo-700",
  TESTING: "bg-sky-100 border-sky-300 text-sky-700",
  PILOT_1: "bg-yellow-100 border-yellow-400 text-yellow-800",
  PILOT_2: "bg-emerald-100 border-emerald-300 text-emerald-700",
  DEPLOYMENT: "bg-teal-100 border-teal-300 text-teal-700",
};

/** « À contacter » = mes prospects avec un email (les mails se répartissent par responsable) ; « À appeler » = ceux de toute l'équipe avec un numéro (une seule file d'appels). */
const leftTiles: { status: PipelineStatus; label: string; className: string; title?: string }[] = [
  { status: "TO_CONTACT", label: "À contacter (moi)", className: "border-t-red-500 [&_.ink]:text-red-700", title: "Mes prospects d'avant le call de démo qui ont au moins un email" },
  { status: "TO_CALL", label: "À appeler (équipe)", className: "border-t-violet-500 [&_.ink]:text-violet-700", title: "Prospects de l'équipe d'avant le call de démo qui ont au moins un numéro de téléphone" },
  { status: "TESTING", label: "En test", className: "border-t-sky-500 [&_.ink]:text-sky-700" },
  { status: "STANDBY", label: "En veille (chaud)", className: "border-t-pink-500 [&_.ink]:text-pink-700", title: "Clients chauds mis en veille : on reprend contact à la date de réveil" },
];

/** Nom de la tâche : lien vers l'entreprise, ou simple titre pour une tâche sans entreprise (ex. Management). */
function EntryName({ entry }: { entry: { companyId: string | null; company: { name: string } | null; title: string | null } }) {
  return entry.companyId && entry.company ? (
    <Link href={`/companies/${entry.companyId}`} className="font-medium hover:underline">
      {entry.company.name}
    </Link>
  ) : (
    <span className="font-medium">{entry.title ?? "Tâche"}</span>
  );
}

type FreeObjective = { id: string; name: string; priority: TaskPriority; dueDate: Date | null; done: boolean };

function ObjectivesPanel({ volet, goals, freeObjectives }: { volet: Volet; goals: GoalRow[]; freeObjectives: FreeObjective[] }) {
  if (volet === "SALES") {
    return goals.length === 0 ? (
      <p className="text-xs text-slate-500">
        Aucun objectif.{" "}
        <Link href="/gestion#objectifs" className="underline">Ajoute-en un</Link>.
      </p>
    ) : (
      <GoalBars goals={goals} />
    );
  }
  return freeObjectives.length === 0 ? (
    <p className="text-xs text-slate-500">
      Aucun objectif.{" "}
      <Link href={`/gestion?gv=${volet}#objectifs`} className="underline">Ajoute-en un</Link>.
    </p>
  ) : (
    <ul className="flex flex-col gap-2">
      {freeObjectives.map((o) => (
        <li key={o.id} className="text-sm flex items-center gap-1.5 flex-wrap">
          <span className={o.done ? "line-through text-slate-400" : "font-medium"}>{o.name}</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${taskPriorityColors[o.priority].bg} ${taskPriorityColors[o.priority].text}`}>
            {taskPriorityLabels[o.priority]}
          </span>
          {o.dueDate && <span className="text-xs text-slate-500">📅 {format(o.dueDate, "dd/MM")}</span>}
        </li>
      ))}
    </ul>
  );
}

function SuggestionBox() {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-3">
      <h2 className="font-medium">Idées CRM</h2>
      <p className="text-xs text-slate-500">
        Une idée, un bug, une amélioration à proposer ? Note-la ici, elle part directement à Balthazar.
      </p>
      <form action={createCrmSuggestion} className="flex flex-col gap-2">
        <textarea name="content" rows={2} required placeholder="Ton idée…" className="rounded-md border border-black/15 px-3 py-2 text-sm" />
        <button className="self-start rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">Envoyer</button>
      </form>
    </section>
  );
}

function Tile({
  href,
  count,
  label,
  className,
  title,
}: {
  href: string;
  count: number;
  label: string;
  className: string;
  title?: string;
}) {
  return (
    <Link
      href={href}
      title={title}
      // Tuile sobre : fond de carte, liseré et chiffre à la couleur de l'étape.
      className={`h-24 w-full rounded-lg border border-t-4 border-slate-200 bg-white text-slate-700 flex flex-col items-center justify-center gap-1 text-center px-1 transition-colors hover:bg-slate-50 ${className}`}
    >
      <span className="ink text-2xl font-semibold leading-none">{count}</span>
      <span className="text-xs font-medium leading-tight">{label}</span>
    </Link>
  );
}

export default async function Home() {
  const now = new Date();
  const user = await currentUser();

  if (user?.role === "RESTRICTED") {
    return <RestrictedDashboard userId={user.uid} now={now} />;
  }
  // Journée préparée toute seule au premier passage du jour (rien à générer à la main).
  await ensureDayPlan(user);
  // Doublons certains fusionnés une fois par jour (Entreprises › Doublons pour régler ou désactiver).
  await dailyAutoMerge().catch((e) => console.error("Fusion automatique des doublons", e));

  const [statusGroups, toContactMine, toCallAll, upcomingEntries, weekly] = await Promise.all([
    // Les entreprises de pertinence « Peu » (archivées) sont hors pipeline : elles ne comptent pas dans les chiffres.
    prisma.company.groupBy({ by: ["status"], _count: true, where: IN_PIPELINE }),
    // « À contacter » / « À appeler » : les prospects d'avant le call de démo qui ont au moins un email / un numéro (« À contacter » = les miens).
    user ? prisma.company.count({ where: { AND: [POOLS.TO_CONTACT, { assignedToId: user.uid }] } }) : Promise.resolve(0),
    prisma.company.count({ where: POOLS.TO_CALL }),
    // Prospection Sales par canal (appels, LinkedIn, mails) : pas les entreprises déjà passées en démo (elles sont dans Clients).
    Promise.all(
      LANES.map((ch) => {
        const where = {
          status: "PLANNED" as const,
          volet: "SALES" as const,
          date: { gte: startOfToday() },
          type: { in: [...CHANNEL_ENTRY_TYPES[ch]] },
          AND: [ENTRY_IN_PIPELINE, { company: { is: { status: { in: PRE_DEMO_STATUSES } } } }],
        };
        return Promise.all([
          prisma.calendarEntry.findMany({ where, orderBy: { date: "asc" }, take: UPCOMING_PER_POLE, include: { company: true, contact: true } }),
          prisma.calendarEntry.count({ where }),
        ]).then(async ([entries, total]) => {
          // Étape réelle (Mail 1, relance 1…, LinkedIn 1, 2…) d'après ce qui a été envoyé au contact, comme dans le cockpit.
          const convo = await conversationStages(
            entries.filter((e) => isCycleStage(e.cycleStage) || !e.notes).map((e) => ({ id: e.id, companyId: e.companyId!, contactId: e.contactId, stage: stageOfEntry(e) }))
          );
          return { ch, entries: entries.map((e) => ({ ...e, stage: convo.get(e.id) ?? stageOfEntry(e) })), total };
        });
      })
    ),
    goalsWithProgress("WEEK", now),
  ]);

  const byStatus = Object.fromEntries(statusGroups.map((g) => [g.status, g._count])) as Partial<Record<PipelineStatus, number>>;
  const displayCount = (s: PipelineStatus) => (s === "TO_CONTACT" ? toContactMine : s === "TO_CALL" ? toCallAll : (byStatus[s] ?? 0));
  const hrefFor = (s: PipelineStatus) =>
    s === "TO_CONTACT" ? `/companies?status=TO_CONTACT${user ? `&assignedTo=${user.uid}` : ""}` : `/companies?status=${s}`;

  return (
    <div className="flex flex-col gap-8">
      <SpaceNav space="journee" />
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Ma journée</h1>
        <Link
          href="/companies/new"
          className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900 transition-colors"
        >
          + Nouvelle entreprise
        </Link>
      </div>

      {user && <DayTimeline userId={user.uid} />}

      {user && <NowPanel userId={user.uid} />}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="font-medium">Parcours de prospection</h2>
        <p className="mb-4 mt-1 text-xs text-slate-500">
          Un prospect d&apos;avant le call de démo est <strong>à contacter</strong> dès qu&apos;il a un email et <strong>à appeler</strong> dès qu&apos;il a un numéro : il peut être
          les deux. Sans email ni numéro, il n&apos;a pas encore de statut. Les entreprises de pertinence « Peu » sont hors pipeline.
        </p>
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-3 gap-3">
            {leftTiles.map((t) => (
              <Tile
                key={t.status}
                href={hrefFor(t.status)}
                count={displayCount(t.status)}
                className={t.className}
                title={t.title}
                label={t.label}
              />
            ))}
          </div>

          <div className="flex-1 overflow-x-auto pb-2">
            <ol className="flex items-start min-w-[760px]">
              {mainSteps.map((status, i) => (
                <li key={status} className="flex-1 flex flex-col items-center relative">
                  {i > 0 && <span className="absolute top-7 right-1/2 w-full h-px bg-black/40" />}
                  <Link
                    href={hrefFor(status)}
                    title={leftTiles.find((t) => t.status === status)?.title}
                    className="relative flex flex-col items-center gap-2 group"
                  >
                    <span
                      className={`h-14 w-14 rounded-full flex items-center justify-center text-lg font-semibold border-2 transition-colors ${
                        circleColors[status] ?? "bg-white border-blue-200 text-slate-500"
                      } ${displayCount(status) === 0 ? "opacity-60" : ""} group-hover:border-blue-700`}
                    >
                      {displayCount(status)}
                    </span>
                    <span className="text-sm text-center font-medium text-slate-700 max-w-[120px] leading-tight">
                      {leftTiles.find((t) => t.status === status)?.label ?? pipelineStatusLabels[status]}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </div>

        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="font-medium">Objectifs de la semaine</h2>
            <p className="text-xs text-slate-500">
              {format(weekly.start, "d MMM", { locale: fr })} – {format(weekly.end, "d MMM", { locale: fr })}
            </p>
          </div>
          <Link href="/gestion#objectifs" className="text-sm text-slate-600 hover:text-slate-900">
            Gérer les objectifs →
          </Link>
        </div>
        <ObjectivesPanel volet="SALES" goals={weekly.goals.filter((g) => g.volet === "SALES")} freeObjectives={[]} />
      </section>

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="px-5 py-4 border-b border-black/10 flex items-center justify-between">
          <h2 className="font-medium">Prochaines actions de prospection</h2>
          <Link href="/calendar" className="text-sm text-slate-600 hover:text-slate-900">
            Voir l&apos;agenda →
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-black/10">
          {upcomingEntries.map(({ ch, entries, total }) => {
            return (
              <div key={ch} className="p-4 flex flex-col gap-3">
                <span className="text-sm font-semibold text-slate-900">
                  {LANE_LABELS[ch]} <span className="font-normal text-slate-500">· {total}</span>
                </span>
                {entries.length === 0 ? (
                  <p className="text-xs text-slate-500">Rien de planifié.</p>
                ) : (
                  <ul className="flex flex-col gap-2.5">
                    {entries.map((entry) => (
                      <li key={entry.id} className="flex flex-col gap-0.5 text-sm">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs text-slate-500 shrink-0">
                            {format(entry.date, hasTime(entry.type) ? "dd/MM HH:mm" : "dd/MM")}
                          </span>
                          <span className="shrink-0 rounded-full bg-blue-50 text-blue-900 text-xs px-2 py-0.5 text-center">
                            {stageLabel(entry.stage) ?? calendarEntryTypeLabels[entry.type]}
                          </span>
                        </div>
                        <EntryName entry={entry} />
                        {entry.contact && <span className="text-xs text-slate-500">— {entry.contact.name}</span>}
                      </li>
                    ))}
                    {total > entries.length && (
                      <li>
                        <Link href={`/prospecter?canal=${ch}`} className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline">
                          + {total - entries.length} autre(s) dans Prospecter →
                        </Link>
                      </li>
                    )}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
        {upcomingEntries.every((l) => l.total === 0) && (
          <p className="px-5 py-6 text-sm text-slate-500 border-t border-black/10">
            Aucune action planifiée. Ajoute des créneaux depuis l&apos;{" "}
            <Link href="/calendar" className="underline">
              agenda
            </Link>
            .
          </p>
        )}
      </section>
    </div>
  );
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

async function RestrictedDashboard({ userId, now }: { userId: string; now: Date }) {
  const [entries, tasks, weekly, freeObjectives] = await Promise.all([
    // Les dates de ses tâches de Management s'affichent sur la tâche elle-même (pas en double dans cette liste).
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", ownerId: userId, assignedTaskId: null, date: { gte: startOfToday() }, AND: [ENTRY_IN_PIPELINE] },
      orderBy: { date: "asc" },
      take: 30,
      include: { company: true, contact: true },
    }),
    prisma.assignedTask.findMany({
      where: { ownerId: userId, done: false },
      orderBy: { createdAt: "asc" },
      include: { calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 1, select: { date: true } } },
    }),
    goalsWithProgress("WEEK", now),
    prisma.productObjective.findMany({ where: { volet: { in: ["TECH", "ADMIN"] } }, orderBy: { createdAt: "desc" } }),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <SpaceNav space="journee" admin={false} />
      <h1 className="text-2xl font-semibold tracking-tight">Ma journée</h1>

      <NowPanel userId={userId} restricted />

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="px-5 py-4 border-b border-black/10 flex items-center justify-between">
          <h2 className="font-medium">Prochaines actions</h2>
          <Link href="/calendar" className="text-sm text-slate-600 hover:text-slate-900">
            Voir l&apos;agenda →
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-black/10">
          {voletOrder.map((v) => {
            const voletEntries = entries.filter((e) => e.volet === v);
            const voletTasks = tasks.filter((t) => t.volet === v);
            const empty = voletEntries.length === 0 && voletTasks.length === 0;
            return (
              <div key={v} className="p-4 flex flex-col gap-3">
                <VoletBadge volet={v} />
                {empty ? (
                  <p className="text-xs text-slate-500">Rien de planifié.</p>
                ) : (
                  <ul className="flex flex-col gap-2.5">
                    {voletEntries.map((entry) => (
                      <li key={entry.id} className="flex flex-col gap-0.5 text-sm">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs text-slate-500 shrink-0">
                            {format(entry.date, hasTime(entry.type) ? "dd/MM HH:mm" : "dd/MM")}
                          </span>
                          <span className="shrink-0 rounded-full bg-blue-50 text-blue-900 text-xs px-2 py-0.5 text-center">
                            {calendarEntryTypeLabels[entry.type]}
                          </span>
                        </div>
                        <EntryName entry={entry} />
                        {entry.contact && <span className="text-xs text-slate-500">— {entry.contact.name}</span>}
                      </li>
                    ))}
                    {voletTasks.map((task) => (
                      <li key={task.id} className="flex flex-col gap-0.5 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{task.title}</span>
                          <form action={completeAssignedTask.bind(null, task.id)}>
                            <button className="text-xs text-emerald-700 hover:underline shrink-0">Fait</button>
                          </form>
                        </div>
                        {task.calendarEntries[0] && (
                          <span className="text-xs font-medium text-blue-900">📅 <span className="inline-block first-letter:uppercase">{format(task.calendarEntries[0].date, "EEE d MMM 'à' HH:mm", { locale: fr })}</span></span>
                        )}
                        {task.description && <span className="text-xs text-slate-500">{task.description}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4">
          <h2 className="font-medium">Objectifs de la semaine</h2>
          <p className="text-xs text-slate-500">
            {format(weekly.start, "d MMM", { locale: fr })} – {format(weekly.end, "d MMM", { locale: fr })}
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {voletOrder.map((v) => {
            const goals = weekly.goals.filter((g) => g.volet === v);
            return (
              <div key={v} className={`rounded-md border p-4 ${voletColors[v].border}`}>
                <VoletBadge volet={v} className="mb-3" />
                <ObjectivesPanel volet={v} goals={goals} freeObjectives={freeObjectives.filter((o) => o.volet === v)} />
              </div>
            );
          })}
        </div>
      </section>

      <SuggestionBox />
    </div>
  );
}

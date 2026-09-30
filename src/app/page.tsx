import Link from "next/link";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { syncProspectingStatuses } from "@/lib/statusSync";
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
  taskPriorityLabels,
  taskPriorityColors,
} from "@/lib/labels";
import type { PipelineStatus, Volet, TaskPriority } from "@/generated/prisma";
import type { GoalRow } from "@/components/GoalBars";
import { ENTRY_IN_PIPELINE, IN_PIPELINE } from "@/lib/companyFilters";

export const dynamic = "force-dynamic";

/** Frise du parcours de prospection : « En attente » et « Perdu » n'y figurent pas, seulement dans la liste des entreprises. */
const mainSteps = pipelineStatusOrder.filter((s) => s !== "ON_HOLD" && s !== "LOST" && s !== "DEPLOYMENT");

const circleColors: Partial<Record<PipelineStatus, string>> = {
  TO_CONTACT: "bg-red-100 border-red-300 text-red-700",
  TO_CALL: "bg-violet-100 border-violet-300 text-violet-700",
  DEMO_SCHEDULED: "bg-blue-200 border-blue-800 text-blue-900",
  PROPOSAL_TO_SEND: "bg-sky-100 border-sky-300 text-sky-700",
  NEGOTIATION_CALL: "bg-yellow-100 border-yellow-400 text-yellow-800",
  WON: "bg-emerald-100 border-emerald-300 text-emerald-700",
};

const leftTiles: { status: PipelineStatus; label: string; className: string }[] = [
  { status: "TO_CONTACT", label: "À contacter", className: "bg-red-500 text-white hover:bg-red-600" },
  { status: "TO_CALL", label: "À appeler", className: "bg-violet-500 text-white hover:bg-violet-600" },
  { status: "PROPOSAL_TO_SEND", label: "Proposition", className: "bg-sky-400 text-white hover:bg-sky-500" },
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
    <section className="rounded-lg border border-black/10 bg-white p-5 flex flex-col gap-3">
      <h2 className="font-medium">Améliorations CRM</h2>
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
}: {
  href: string;
  count: number;
  label: string;
  className: string;
}) {
  return (
    <Link
      href={href}
      className={`h-24 w-full rounded-lg flex flex-col items-center justify-center gap-1 text-center px-1 transition-colors ${className}`}
    >
      <span className="text-2xl font-semibold leading-none">{count}</span>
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

  await syncProspectingStatuses();
  const [companies, upcomingEntries, weekly, freeObjectives] = await Promise.all([
    // Les entreprises de pertinence « Peu » sont hors pipeline : elles ne comptent pas dans les chiffres.
    prisma.company.findMany({ where: IN_PIPELINE, select: { status: true, assignedToId: true } }),
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", date: { gte: startOfToday() }, AND: [ENTRY_IN_PIPELINE] },
      orderBy: { date: "asc" },
      take: 24,
      include: { company: true, contact: true },
    }),
    goalsWithProgress("WEEK", now),
    prisma.productObjective.findMany({ where: { volet: { in: ["TECH", "ADMIN"] } }, orderBy: { createdAt: "desc" } }),
  ]);

  const count = (s: PipelineStatus) => companies.filter((c) => c.status === s).length;
  const myToContact = companies.filter((c) => c.status === "TO_CONTACT" && c.assignedToId === user?.uid).length;
  const displayCount = (s: PipelineStatus) => (s === "TO_CONTACT" ? myToContact : count(s));
  const hrefFor = (s: PipelineStatus) =>
    s === "TO_CONTACT" && user ? `/companies?status=${s}&assignedTo=${user.uid}` : `/companies?status=${s}`;

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Suivi</h1>
        <Link
          href="/companies/new"
          className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900 transition-colors"
        >
          + Nouvelle entreprise
        </Link>
      </div>

      {user && <NowPanel userId={user.uid} />}

      <section className="rounded-lg border border-black/10 bg-white p-5">
        <h2 className="font-medium mb-4">Parcours de prospection</h2>
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-3 gap-3">
            {leftTiles.map((t) => (
              <Tile
                key={t.status}
                href={hrefFor(t.status)}
                count={displayCount(t.status)}
                className={t.className}
                label={t.status === "TO_CONTACT" ? `${t.label} (moi)` : t.label}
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
                    className="relative z-10 flex flex-col items-center gap-2 group"
                  >
                    <span
                      className={`h-14 w-14 rounded-full flex items-center justify-center text-lg font-semibold border-2 transition-colors ${
                        circleColors[status] ?? "bg-white border-blue-200 text-slate-500"
                      } ${displayCount(status) === 0 ? "opacity-60" : ""} group-hover:border-blue-700`}
                    >
                      {displayCount(status)}
                    </span>
                    <span className="text-sm text-center font-medium text-slate-700 max-w-[120px] leading-tight">
                      {status === "TO_CONTACT" ? `${pipelineStatusLabels[status]} (moi)` : pipelineStatusLabels[status]}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </div>

        </div>
      </section>

      <section className="rounded-lg border border-black/10 bg-white p-5">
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

      <section className="rounded-lg border border-black/10 bg-white">
        <div className="px-5 py-4 border-b border-black/10 flex items-center justify-between">
          <h2 className="font-medium">Prochaines actions de prospection</h2>
          <Link href="/calendar" className="text-sm text-slate-600 hover:text-slate-900">
            Voir le calendrier →
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-black/10">
          {voletOrder.map((v) => {
            const entries = upcomingEntries.filter((e) => e.volet === v);
            return (
              <div key={v} className="p-4 flex flex-col gap-3">
                <VoletBadge volet={v} />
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
                            {calendarEntryTypeLabels[entry.type]}
                          </span>
                        </div>
                        <EntryName entry={entry} />
                        {entry.contact && <span className="text-xs text-slate-500">— {entry.contact.name}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
        {upcomingEntries.length === 0 && (
          <p className="px-5 py-6 text-sm text-slate-500 border-t border-black/10">
            Aucune action planifiée. Ajoute des créneaux depuis le{" "}
            <Link href="/calendar" className="underline">
              calendrier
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
      <h1 className="text-2xl font-semibold tracking-tight">Suivi</h1>

      <NowPanel userId={userId} restricted />

      <section className="rounded-lg border border-black/10 bg-white">
        <div className="px-5 py-4 border-b border-black/10 flex items-center justify-between">
          <h2 className="font-medium">Prochaines actions</h2>
          <Link href="/calendar" className="text-sm text-slate-600 hover:text-slate-900">
            Voir le calendrier →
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

      <section className="rounded-lg border border-black/10 bg-white p-5">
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

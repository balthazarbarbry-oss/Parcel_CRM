import Link from "next/link";
import { format, startOfWeek } from "date-fns";
import { CalendarCheck, CalendarDays, Check, Mail, PhoneCall, Plus } from "lucide-react";
import { formatPhone } from "@/lib/format";
import { phonesOf } from "@/lib/contactPlan";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { goalsWithProgress } from "@/lib/goals";
import { GoalBars } from "@/components/GoalBars";
import { NowPanel } from "@/components/NowPanel";
import { RelancePanel, type RelanceItem } from "@/components/RelancePanel";
import { VoletBadge } from "@/components/VoletBadge";
import { currentUser } from "@/lib/currentUser";
import { completeAssignedTask, createCrmSuggestion, moveDemoToLastWeek, setCallList } from "@/app/actions";
import {
  pipelineStatusLabels,
  pipelineStatusOrder,
  calendarEntryTypeLabels,
  hasTime,
  voletOrder,
  voletColors,
  taskPriorityLabels,
  taskPriorityColors,
  statusName,
} from "@/lib/labels";
import type { CalendarEntryType, PipelineStatus, Volet, TaskPriority } from "@/generated/prisma";
import type { GoalRow } from "@/components/GoalBars";
import { ENTRY_IN_PIPELINE, IN_PIPELINE, POOLS } from "@/lib/companyFilters";
import { ensureDayPlan } from "@/lib/dayPlan";
import { dailyAutoMerge } from "@/lib/autoMerge";
import { DayTimeline } from "@/components/DayTimeline";
import { TodoPanel } from "@/components/TodoPanel";
import { PEOPLE_COLORS } from "@/components/agenda/agendaStyle";
import { isTodoCategory, type TodoItem } from "@/lib/todos";

export const metadata = { title: "Ma journée" };

// Ma journée recalcule la file (Tiers, étapes impossibles) à chaque passage, et après chaque action : jusqu'à 60 secondes.
export const maxDuration = 60;

export const dynamic = "force-dynamic";

/** Frise du parcours : « En attente » et « Perdu » n'y figurent pas, seulement dans la liste des entreprises. */
// « Chaud à recontacter » et « En veille » ne sont pas des étapes de la ligne : ce sont des pauses.
const mainSteps = pipelineStatusOrder.filter((s) => s !== "ON_HOLD" && s !== "LOST" && s !== "STANDBY" && s !== "DORMANT");

const circleColors: Partial<Record<PipelineStatus, string>> = {
  TO_CONTACT: "bg-red-100 border-red-300 text-red-700",
  TO_CALL: "bg-violet-100 border-violet-300 text-violet-700",
  DEMO_SCHEDULED: "bg-blue-200 border-blue-800 text-blue-900",
  AWAITING_TEST: "bg-indigo-100 border-indigo-300 text-indigo-700",
  TESTING: "bg-sky-100 border-sky-300 text-sky-700",
  PILOT_1: "bg-yellow-100 border-yellow-400 text-yellow-800",
  PILOT_2: "bg-emerald-100 border-emerald-300 text-emerald-700",
  AWAITING_PRODUCTION: "bg-lime-100 border-lime-300 text-lime-800",
  DEPLOYMENT: "bg-teal-100 border-teal-300 text-teal-700",
};

/** Frise : « À contacter » = mes prospects avec un email (les mails se répartissent par responsable) ; « À appeler » = ceux de toute l'équipe avec un numéro. */
const STEP_LABELS: Partial<Record<PipelineStatus, { label: string; title: string }>> = {
  TO_CONTACT: { label: "À contacter (moi)", title: "Mes prospects d'avant le call de démo qui ont au moins un email" },
  TO_CALL: { label: "À appeler (équipe)", title: "Prospects de l'équipe d'avant le call de démo qui ont au moins un numéro de téléphone" },
};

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
          {o.dueDate && <span className="text-xs text-slate-500">{format(o.dueDate, "dd/MM")}</span>}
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
        <button className="self-start rounded-md bg-brand text-on-brand text-sm px-4 py-2 hover:bg-brand-strong">Envoyer</button>
      </form>
    </section>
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

  const [statusGroups, toContactMine, toCallAll, weekly] = await Promise.all([
    // Les entreprises de pertinence « Peu » (archivées) sont hors pipeline : elles ne comptent pas dans les chiffres.
    prisma.company.groupBy({ by: ["status"], _count: true, where: IN_PIPELINE }),
    // « À contacter » / « À appeler » : les prospects d'avant le call de démo qui ont au moins un email / un numéro (« À contacter » = les miens).
    user ? prisma.company.count({ where: { AND: [POOLS.TO_CONTACT, { assignedToId: user.uid }] } }) : Promise.resolve(0),
    prisma.company.count({ where: POOLS.TO_CALL }),
    goalsWithProgress("WEEK", now),
  ]);

  const byStatus = Object.fromEntries(statusGroups.map((g) => [g.status, g._count])) as Partial<Record<PipelineStatus, number>>;
  const displayCount = (s: PipelineStatus) => (s === "TO_CONTACT" ? toContactMine : s === "TO_CALL" ? toCallAll : (byStatus[s] ?? 0));
  const hrefFor = (s: PipelineStatus) =>
    s === "TO_CONTACT" ? `/companies?status=TO_CONTACT${user ? `&assignedTo=${user.uid}` : ""}` : `/companies?status=${s}`;

  return (
    // Comme la maquette : la page à gauche, une colonne à droite (profil, actions rapides, carte, dernières activités).
    <div className="home-grid grid gap-8">
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Ma journée</h1>
          {user && <CallList userId={user.uid} />}
        </div>
        {user && <TodayKpis userId={user.uid} />}
      </div>

      {/* Agenda du jour à la verticale sur le tiers gauche (8 h – 20 h visibles sans descendre) ; à droite, ce qu'il y a à faire. */}
      <div className="-mt-2 grid gap-6 lg:grid-cols-3 lg:items-start">
        {user && <DayTimeline userId={user.uid} />}
        <div className="flex flex-col gap-6 lg:col-span-2">
          {user && <NowPanel userId={user.uid} />}
          {user && (
            // À faire à gauche, Relance à droite.
            <div className="grid gap-6 md:grid-cols-2 md:items-start">
              <TodoList userId={user.uid} />
              <RelanceList userId={user.uid} />
            </div>
          )}
        </div>
      </div>

      {user && <ManagementTasks userId={user.uid} />}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-4 font-medium">Parcours de prospection</h2>
        <div className="flex flex-col gap-6">
          <div className="flex-1 overflow-x-auto pb-2">
            <ol className="flex items-start min-w-[760px]">
              {mainSteps.map((status, i) => (
                <li key={status} className="flex-1 flex flex-col items-center relative">
                  {i > 0 && <span className="absolute top-7 right-1/2 w-full h-px bg-black/40" />}
                  <Link
                    href={hrefFor(status)}
                    title={STEP_LABELS[status]?.title}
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
                      {STEP_LABELS[status]?.label ?? pipelineStatusLabels[status]}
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

    </div>
    {user && <HomeAside userId={user.uid} />}
    </div>
  );
}

const kpiPill = "flex items-center divide-x divide-black/10 rounded-full border border-black/10 bg-[var(--card-fill)] py-1.5 pl-1.5 pr-2 shadow-sm";

/** Chiffres du jour en pilule, à droite du titre (comme la maquette) : appels faits, mails envoyés, démos planifiées de la semaine. */
async function TodayKpis({ userId }: { userId: string }) {
  const today = startOfToday();
  const done = (types: CalendarEntryType[], outcome?: string) =>
    prisma.calendarEntry.count({ where: { status: "DONE", ownerId: userId, type: { in: types }, completedAt: { gte: today }, ...(outcome ? { outcome } : {}) } });
  const [calls, mails, demos] = await Promise.all([
    done(["CALL"]),
    done(["EMAIL", "FOLLOW_UP"], "SENT"),
    // Démos décrochées cette semaine (toute l'équipe) : passage en « Call de démo planifié » daté de la semaine où elle a été décrochée.
    prisma.statusChange.findMany({
      where: { status: "DEMO_SCHEDULED", createdAt: { gte: startOfWeek(new Date(), { weekStartsOn: 1 }) } },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, user: { select: { displayName: true } }, company: { select: { id: true, name: true } } },
    }),
  ]);
  const items = [
    { label: "Appels faits", value: calls, icon: <PhoneCall aria-hidden className="h-3.5 w-3.5" /> },
    { label: "Mails envoyés", value: mails, icon: <Mail aria-hidden className="h-3.5 w-3.5" /> },
  ];
  const kpi = (label: string, value: number, icon: React.ReactNode) => (
    <>
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-slate-600">{icon}</span>
      <span className="flex flex-col leading-tight">
        <span className="text-[11px] text-slate-500">{label}</span>
        <span className="text-sm font-semibold tabular-nums text-slate-900">{value}</span>
      </span>
    </>
  );
  return (
    <div className={kpiPill} data-testid="today-kpis">
      {items.map((it) => (
        <div key={it.label} className="flex items-center gap-2 px-3 first:pl-1.5">
          {kpi(it.label, it.value, it.icon)}
        </div>
      ))}
      {/* Clic sur le chiffre : les démos décrochées cette semaine ; une démo notée en retard passe dans la semaine dernière. */}
      <details className="relative px-3">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full hover:opacity-80" data-testid="kpi-demos" title="Voir les démos décrochées cette semaine">
          {kpi("Démos (semaine)", demos.length, <CalendarCheck aria-hidden className="h-3.5 w-3.5" />)}
        </summary>
        <div className="absolute right-0 z-30 mt-3 flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-lg" data-testid="kpi-demos-list">
          <p className="px-1 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Démos décrochées cette semaine</p>
          {demos.length === 0 && <p className="px-1 text-slate-600">Aucune pour l&apos;instant.</p>}
          {demos.map((d) => (
            <div key={d.id} className="flex items-center gap-2 rounded-lg px-1 py-1.5 hover:bg-slate-50">
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <Link href={`/companies/${d.company.id}`} className="truncate font-semibold text-slate-900 hover:underline">
                  {d.company.name}
                </Link>
                <span className="text-xs text-slate-500 first-letter:uppercase">
                  {format(d.createdAt, "EEEE d MMM", { locale: fr })}
                  {d.user ? ` · ${d.user.displayName}` : ""}
                </span>
              </span>
              <form action={moveDemoToLastWeek.bind(null, d.id)}>
                <button type="submit" className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-slate-600 ring-1 ring-inset ring-slate-300 hover:bg-slate-100" title="Démo décrochée la semaine dernière : elle compte dans la semaine dernière">
                  Semaine dernière
                </button>
              </form>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}

/** Bouton « À appeler » : ouvre la liste des contacts mis de côté depuis leur fiche entreprise (les plus anciens d'abord). */
async function CallList({ userId }: { userId: string }) {
  const rows = await prisma.callListItem.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { contact: { select: { id: true, name: true, role: true, phone: true, phone2: true, company: { select: { id: true, name: true } } } } },
  });
  return (
    <details className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50" data-testid="call-list">
        <PhoneCall aria-hidden className="h-4 w-4 text-violet-600" />
        À appeler
        <span className="rounded-full bg-violet-50 px-2 text-xs tabular-nums text-violet-800">{rows.length}</span>
      </summary>
      <div className="absolute left-0 z-30 mt-2 flex w-[24rem] max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-xl border border-slate-200 bg-white p-3 text-sm shadow-lg" data-testid="call-list-panel">
        <p className="px-1 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Contacts à appeler</p>
        {rows.length === 0 && <p className="px-1 text-slate-600">Personne pour l&apos;instant. Sur une fiche entreprise, « À appeler » sur un contact l&apos;ajoute ici.</p>}
        {rows.map(({ contact: c }) => {
          const phone = phonesOf(c)[0];
          return (
            <div key={c.id} className="flex items-center gap-2 rounded-lg px-1 py-1.5 hover:bg-slate-50">
              <span className="flex min-w-0 flex-1 flex-col leading-tight">
                <Link href={`/companies/${c.company.id}#contacts`} className="truncate font-semibold text-slate-900 hover:underline">
                  {c.name}
                </Link>
                <span className="truncate text-xs text-slate-500">
                  {c.company.name}
                  {c.role ? ` · ${c.role}` : ""}
                </span>
              </span>
              {phone ? (
                <a href={`tel:${phone.replace(/\s/g, "")}`} className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold tabular-nums text-violet-800 ring-1 ring-inset ring-violet-300 hover:bg-violet-50">
                  {formatPhone(phone)}
                </a>
              ) : (
                <span className="shrink-0 text-xs text-slate-500">Aucun numéro</span>
              )}
              <form action={setCallList.bind(null, c.id, false)}>
                <button type="submit" className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 ring-1 ring-inset ring-slate-300 hover:bg-slate-100" title="Appelé : retirer de la liste" aria-label={`Retirer ${c.name} de la liste À appeler`}>
                  <Check aria-hidden className="h-4 w-4" />
                </button>
              </form>
            </div>
          );
        })}
      </div>
    </details>
  );
}

/**
 * Colonne de droite de Ma journée (comme la maquette) : profil, actions rapides, carte « clients en cours » à l'orange de l'accent,
 * dernières activités de la personne.
 */
async function HomeAside({ userId }: { userId: string }) {
  const [me, inProgress, pilots, demos, recent] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { displayName: true, role: true, prospects: true } }),
    prisma.company.count({ where: { status: { in: ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT"] } } }),
    prisma.company.count({ where: { status: { in: ["PILOT_1", "PILOT_2"] } } }),
    prisma.statusChange.count({ where: { status: "DEMO_SCHEDULED", createdAt: { gte: startOfWeek(new Date(), { weekStartsOn: 1 }) } } }),
    prisma.activity.findMany({ where: { userId }, orderBy: { at: "desc" }, take: 4, select: { id: true, at: true, summary: true, companyName: true, companyId: true } }),
  ]);
  const actions = [
    { href: "/companies/new", label: "Nouvelle", icon: <Plus aria-hidden className="h-4 w-4" /> },
    { href: "/prospecter?canal=CALL", label: "Appeler", icon: <PhoneCall aria-hidden className="h-4 w-4" /> },
    { href: "/prospecter?canal=EMAIL", label: "Mails", icon: <Mail aria-hidden className="h-4 w-4" /> },
    { href: "/calendar", label: "Agenda", icon: <CalendarDays aria-hidden className="h-4 w-4" /> },
  ].filter((a) => me?.prospects !== false || !a.href.startsWith("/prospecter"));
  return (
    <aside className="home-aside flex-col gap-6 xl:border-l xl:border-black/10 xl:pl-6" data-testid="home-aside">
      <div className="flex flex-col items-center gap-2 pt-2 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand text-2xl font-semibold text-on-brand ring-4 ring-brand-soft/30">
          {me?.displayName.charAt(0).toUpperCase()}
        </span>
        <span className="text-[11px] text-slate-500">{me?.role === "RESTRICTED" ? "Sales" : "Administrateur"}</span>
        <span className="text-base font-semibold text-slate-900">{me?.displayName}</span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {actions.map((a) => (
          <Link key={a.label} href={a.href} className="group flex flex-col items-center gap-1.5 text-[11px] text-slate-500 hover:text-slate-900">
            <span className="flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-[var(--card-fill)] text-slate-700 transition-colors group-hover:bg-brand group-hover:text-on-brand">
              {a.icon}
            </span>
            {a.label}
          </Link>
        ))}
      </div>
      {/* Carte, comme la carte bancaire de la maquette : dégradé orange, chiffres en blanc. */}
      <Link
        href="/suivre"
        data-testid="home-card"
        className="relative block overflow-hidden rounded-2xl p-4 text-[#fff] shadow-[0_18px_40px_-16px_rgb(244_99_29/0.7)] transition-transform hover:-translate-y-0.5"
        style={{ background: "radial-gradient(120% 140% at 0% 0%, #ffb27a 0%, #f4631d 38%, #9a2c06 78%, #3a1204 100%)" }}
      >
        <span aria-hidden className="absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#fff]/15 blur-2xl" />
        <span aria-hidden className="absolute -bottom-16 left-10 h-40 w-40 rounded-full bg-[#000]/20 blur-2xl" />
        <div className="relative flex items-center justify-between">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-white.png" alt="" className="h-5 w-auto" />
          <span className="rounded-md bg-[#fff]/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider">CRM</span>
        </div>
        <p className="relative mt-6 text-xs text-[#fff]/80">Clients en cours</p>
        <p className="relative text-4xl font-semibold tabular-nums">{inProgress}</p>
        <div className="relative mt-3 flex justify-between text-[11px] text-[#fff]/85">
          <span>{pilots} en pilote</span>
          <span>
            {demos} démo{demos > 1 ? "s" : ""} cette semaine
          </span>
        </div>
      </Link>
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Dernières activités</h2>
        {recent.length === 0 && <p className="text-xs text-slate-500">Rien pour l&apos;instant.</p>}
        {recent.map((r) => (
          <Link
            key={r.id}
            href={r.companyId ? `/companies/${r.companyId}` : "/historique"}
            className="flex items-center gap-3 rounded-xl border border-black/10 bg-[var(--card-fill)] px-3 py-2 hover:bg-slate-100"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
              {(r.companyName ?? "·").charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900">{r.companyName ?? "CRM"}</span>
              <span className="block truncate text-[11px] text-slate-500">{r.summary}</span>
            </span>
            <span className="shrink-0 text-[11px] text-slate-500">{format(r.at, "HH:mm")}</span>
          </Link>
        ))}
        <Link href="/historique" className="flex items-center justify-between rounded-xl border border-black/10 px-3 py-2 text-xs text-slate-500 hover:text-slate-900">
          Voir tout l&apos;historique <span aria-hidden>→</span>
        </Link>
      </div>
    </aside>
  );
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * « À faire » à droite de l'agenda : tâches pas faites prévues jusqu'à aujourd'hui (les reportées comprises), celles à venir, et celles
 * cochées aujourd'hui. Toute l'équipe est chargée (quelques dizaines de tâches) : « Moi » / « Équipe » filtre à l'écran.
 */
/** Relances choisies à la main par la personne connectée : pas faites, ou faites aujourd'hui. */
async function RelanceList({ userId }: { userId: string }) {
  const rows = await prisma.relance.findMany({
    where: { createdById: userId, OR: [{ doneAt: null }, { doneAt: { gte: startOfToday() } }] },
    orderBy: [{ day: "asc" }, { createdAt: "asc" }],
    take: 200,
    include: { company: { select: { id: true, name: true } }, contacts: { select: { id: true, name: true }, orderBy: { name: "asc" } } },
  });
  const items: RelanceItem[] = rows.map((r) => ({ id: r.id, day: r.day, note: r.note, doneAt: r.doneAt?.toISOString() ?? null, company: r.company, contacts: r.contacts }));
  return <RelancePanel items={items} today={format(new Date(), "yyyy-MM-dd")} />;
}

async function TodoList({ userId }: { userId: string }) {
  const [rows, users] = await Promise.all([
    prisma.todo.findMany({
      where: { OR: [{ doneAt: null }, { doneAt: { gte: startOfToday() } }] },
      orderBy: [{ day: "asc" }, { createdAt: "asc" }],
      take: 400,
      include: {
        assignees: { select: { id: true } },
        company: { select: { id: true, name: true, status: true } },
        createdBy: { select: { displayName: true } },
        doneBy: { select: { displayName: true } },
      },
    }),
    // Même ordre que l'agenda : chaque personne garde sa couleur partout.
    prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, displayName: true, role: true } }),
  ]);
  const todos: TodoItem[] = rows.map((t) => ({
    id: t.id,
    title: t.title,
    notes: t.notes,
    category: isTodoCategory(t.category) ? t.category : "OTHER",
    kind: t.kind,
    priority: t.priority,
    day: t.day,
    time: t.time,
    company: t.company ? { id: t.company.id, name: t.company.name, status: statusName(t.company.status) } : null,
    assigneeIds: t.assignees.map((a) => a.id),
    createdBy: t.createdBy?.displayName ?? null,
    createdAt: t.createdAt.toISOString(),
    doneAt: t.doneAt?.toISOString() ?? null,
    doneBy: t.doneBy?.displayName ?? null,
  }));
  const people = users.map((u, i) => ({ id: u.id, name: u.displayName, color: PEOPLE_COLORS[i % PEOPLE_COLORS.length], role: u.role }));
  return <TodoPanel todos={todos} people={people.filter((p) => p.role !== "RESTRICTED")} meId={userId} today={format(new Date(), "yyyy-MM-dd")} />;
}

const openAssignedTasks = (userId: string) =>
  prisma.assignedTask.findMany({
    where: { ownerId: userId, done: false },
    orderBy: { createdAt: "asc" },
    include: { calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 1, select: { date: true } } },
  });

function AssignedTaskItem({ task }: { task: Awaited<ReturnType<typeof openAssignedTasks>>[number] }) {
  return (
    <li className="flex flex-col gap-0.5 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{task.title}</span>
        <form action={completeAssignedTask.bind(null, task.id)}>
          <button className="text-xs text-emerald-700 hover:underline shrink-0">Fait</button>
        </form>
      </div>
      {task.calendarEntries[0] && (
        <span className="text-xs font-medium text-blue-900"><span className="inline-block first-letter:uppercase">{format(task.calendarEntries[0].date, "EEE d MMM 'à' HH:mm", { locale: fr })}</span></span>
      )}
      {task.description && <span className="text-xs text-slate-500">{task.description}</span>}
    </li>
  );
}

/** Tâches de Management assignées depuis Gestion à un administrateur (compte qui ne prospecte pas) : rien s'il n'en a pas. */
async function ManagementTasks({ userId }: { userId: string }) {
  const tasks = await openAssignedTasks(userId);
  if (!tasks.length) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 font-medium">Tâches de Management</h2>
      <ul className="flex flex-col gap-2.5">
        {tasks.map((task) => (
          <AssignedTaskItem key={task.id} task={task} />
        ))}
      </ul>
    </section>
  );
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
    openAssignedTasks(userId),
    goalsWithProgress("WEEK", now),
    prisma.productObjective.findMany({ where: { volet: { in: ["TECH", "ADMIN"] } }, orderBy: { createdAt: "desc" } }),
  ]);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Ma journée</h1>
        <CallList userId={userId} />
      </div>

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
                      <AssignedTaskItem key={task.id} task={task} />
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

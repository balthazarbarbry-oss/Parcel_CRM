import { BounceScan } from "@/components/BounceScan";
import Link from "next/link";
import { headers } from "next/headers";
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  isWeekend,
  isSameDay,
  isSameMonth,
  endOfDay,
  endOfMonth,
  endOfWeek,
  format,
  startOfDay,
  startOfMonth,
  startOfWeek,
  subMonths,
  subWeeks,
} from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { rollOverdueDaily } from "@/lib/rollover";
import { disconnectGoogle, planWeek, saveGoogleCalendars } from "@/app/actions";
import { AddActionForm } from "@/components/AddActionForm";
import { AgendaView, type AgendaBlock, type AgendaDay, type AgendaPerson } from "@/components/agenda/AgendaView";
import { BLOCK_TONE, LEGEND, PEOPLE_COLORS, toneOf } from "@/components/agenda/agendaStyle";
import { agendaEvents } from "@/lib/agendaData";
import { ConfirmButton } from "@/components/ConfirmButton";
import { canListCalendars, getGoogleAccount, googleConfig, hasGmailAccess, isGoogleConfigured, listCalendars, listConnectedAccounts, readCalendars, syncGoogle } from "@/lib/google";
import { currentUser } from "@/lib/currentUser";
import { getAgendaColors, getGoogleLooks, getIcsToken } from "@/lib/settings";
import { AGENDA_CATEGORY_LABELS, categoryOf, hueOf } from "@/lib/agendaColors";
import { CategoryLegend } from "@/components/agenda/ColorPicker";
import { calendarEntryTypeLabels, STAGE_STATUSES, pipelineStatusLabels } from "@/lib/labels";
import { suggestBlocks, type Busy } from "@/lib/agendaPlan";
import { holidayName, isOffDay } from "@/lib/dates";
import { isFullDay, leaveMatches, leaveOn } from "@/lib/leaves";
import { blockedSlots, dueByChannel, getCapacity, prospectingWindow } from "@/lib/dayPlan";

export const metadata = { title: "Agenda" };

// Agenda : synchro Google de toute l'équipe, et actions depuis l'agenda : jusqu'à 60 secondes.
export const maxDuration = 60;

export const dynamic = "force-dynamic";

/** Vue Planning : les jours à venir sous forme de liste (comme le « Planning » de Google Agenda). */
const PLANNING_DAYS = 30;

const input = "border border-black/15 rounded-md px-3 py-2 text-sm";
const primaryBtn = "rounded-md bg-brand text-on-brand text-sm px-4 py-2 hover:bg-brand-strong transition-colors";

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; date?: string; view?: string; google?: string; purpose?: string; msg?: string; who?: string; focus?: string; we?: string }>;
}) {
  const sp = await searchParams;
  await rollOverdueDaily();
  const view = sp.view === "month" ? "month" : sp.view === "day" ? "day" : sp.view === "agenda" ? "agenda" : "week";
  // Week-ends off : masqués par défaut dans les vues Semaine et Mois, comme l'option « Afficher les week-ends » de Google Agenda.
  const showWeekends = sp.we === "1";
  const raw = sp.date ?? sp.week;
  const parsed = raw ? new Date(raw) : new Date();
  // Week-ends masqués, un samedi ou un dimanche : la semaine qui vient, pas celle qui est finie.
  const weekOver = !raw && !showWeekends && view === "week" && [0, 6].includes(parsed.getDay());
  const anchor = Number.isNaN(parsed.getTime()) ? new Date() : weekOver ? addDays(parsed, 2) : parsed;

  const weekStart = startOfWeek(anchor, { weekStartsOn: 1 });
  const monthStart = startOfMonth(anchor);
  const rangeStart = view === "month" ? startOfWeek(monthStart, { weekStartsOn: 1 }) : view === "day" || view === "agenda" ? startOfDay(anchor) : weekStart;
  const rangeEnd =
    view === "month" ? endOfWeek(endOfMonth(anchor), { weekStartsOn: 1 }) : view === "day" ? endOfDay(anchor) : view === "agenda" ? endOfDay(addDays(anchor, PLANNING_DAYS - 1)) : endOfWeek(weekStart, { weekStartsOn: 1 });
  const allDays = eachDayOfInterval({ start: rangeStart, end: rangeEnd });

  // Règle de chargement : on ne va chercher (en base comme dans Google Agenda) que ce qui concerne la vue demandée.
  // Un profil restreint ne charge que ses propres tâches et son propre agenda ; « moi » ou un collègue, uniquement cet agenda.
  const user = await currentUser();
  const restricted = user?.role === "RESTRICTED";
  // Agendas affichés (cases à cocher, comme dans Google Agenda) : tout le monde, ou une sélection de personnes.
  const who = restricted ? "me" : (sp.who ?? "all");
  const ownerIds: string[] | undefined = who === "all" ? undefined : who === "me" ? [user?.uid ?? ""] : who.split(",").filter(Boolean);
  const ownerId = ownerIds?.length === 1 ? ownerIds[0] : undefined;

  const [sync, entries, users, colors, todos] = await Promise.all([
    syncGoogle(startOfDay(rangeStart), endOfDay(rangeEnd), ownerId ? { onlyUserId: ownerId } : {}),
    prisma.calendarEntry.findMany({
      // Une tâche s'affiche dans l'agenda de son responsable et dans celui des personnes « avec aussi ».
      where: {
        date: { gte: startOfDay(rangeStart), lte: endOfDay(rangeEnd) },
        ...(ownerIds ? { OR: [{ ownerId: { in: ownerIds } }, { participants: { some: { id: { in: ownerIds } } } }] } : {}),
      },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      include: {
        company: { select: { name: true, status: true } },
        contact: { select: { name: true, email: true, phone: true } },
        owner: { select: { displayName: true } },
        participants: { select: { id: true, displayName: true } },
      },
    }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    getAgendaColors(),
    // Tâches « À faire » encore à faire de la personne connectée : un créneau peut leur être réservé (création d'événement).
    user && !restricted
      ? prisma.todo.findMany({ where: { doneAt: null, assignees: { some: { id: user.uid } } }, orderBy: [{ day: "asc" }, { createdAt: "asc" }], take: 100, select: { id: true, title: true, category: true } })
      : [],
  ]);
  const shownNames = ownerIds ? new Set(users.filter((u) => ownerIds.includes(u.id)).map((u) => u.displayName)) : null;
  const externalFiltered = shownNames ? sync.external.filter((x) => shownNames.has(x.ownerName)) : sync.external;
  // Week-ends masqués, sauf ceux où il se passe quelque chose : rien ne disparaît sans qu'on le voie.
  const busyDays = new Set([
    ...entries.filter((e) => e.status !== "CANCELLED").map((e) => format(e.date, "yyyy-MM-dd")),
    ...externalFiltered.map((x) => x.start.slice(0, 10)),
  ]);
  const busyWeekend = (d: Date) => isWeekend(d) && busyDays.has(format(d, "yyyy-MM-dd"));
  // Mois : une grille régulière, donc tous les week-ends dès que l'un d'eux est occupé.
  const monthWeekends = showWeekends || allDays.some(busyWeekend);
  const days = allDays.filter((d) =>
    view === "day" || view === "agenda" ? true : view === "month" ? monthWeekends || !isWeekend(d) : showWeekends || !isWeekend(d) || busyWeekend(d)
  );
  const { events, allDay } = agendaEvents(entries, externalFiltered, users.map((u) => u.id), colors, await getGoogleLooks(externalFiltered.map((x) => x.id)));
  // Bandeau « toute la journée » : jours fériés et congés des personnes affichées.
  const dayKeys = days.map((d) => format(d, "yyyy-MM-dd"));
  for (const d of days) {
    const name = holidayName(d);
    if (name) allDay.push({ id: `h:${format(d, "yyyy-MM-dd")}`, dayKey: format(d, "yyyy-MM-dd"), title: `Férié · ${name}`, ownerName: "", kind: "holiday" });
  }
  const leaves = await prisma.leave.findMany({
    where: { start: { lte: dayKeys.at(-1) ?? "" }, end: { gte: dayKeys[0] ?? "" }, ...(ownerIds ? { userId: { in: ownerIds } } : {}) },
    include: { user: { select: { displayName: true } } },
  });
  for (const l of leaves) {
    for (const d of days.filter((d) => leaveMatches(l, d))) {
      const what = isFullDay(l) ? (l.weekly ? "ne travaille pas" : "en congé") : `indisponible ${l.fromTime}–${l.toTime}`;
      const key = format(d, "yyyy-MM-dd");
      allDay.push({ id: `l:${l.id}:${key}`, dayKey: key, title: `${l.user.displayName} ${what}${l.note ? ` · ${l.note}` : ""}`, ownerName: l.user.displayName, kind: "leave" });
    }
  }

  // Heures affichées : 7 h – 21 h, élargies si un événement tombe en dehors.
  const inView = view === "month" ? [] : events;
  const fromHour = Math.max(0, Math.min(7, ...inView.map((e) => Math.floor(e.startMin / 60))));
  const toHour = Math.min(24, Math.max(21, ...inView.map((e) => Math.ceil(e.endMin / 60))));

  // Créneaux de prospection conseillés (son propre agenda, aujourd'hui ou le jour affiché s'il est à venir) : posés dans le temps libre.
  const ownView = !!user && ownerId === user.uid;
  const blocks: AgendaBlock[] = [];
  if (ownView && user && view !== "month") {
    const todayKey = format(new Date(), "yyyy-MM-dd");
    const target = view === "day" ? (format(anchor, "yyyy-MM-dd") >= todayKey ? startOfDay(anchor) : null) : days.some((d) => format(d, "yyyy-MM-dd") === todayKey) ? new Date() : null;
    if (target && !isOffDay(target) && !(await leaveOn(user.uid, target))) {
      const key = format(target, "yyyy-MM-dd");
      const isToday = key === todayKey;
      const [cap, due] = await Promise.all([getCapacity(user.uid), dueByChannel(user.uid, target)]);
      // Un canal qui a déjà sa session posée ce jour-là n'a pas besoin de créneau conseillé.
      for (const e of events) if (e.session && e.dayKey === key && e.status === "PLANNED") due[e.session] = 0;
      const at = (hm: string) => {
        const d = new Date(`${key}T00:00`);
        d.setHours(Number(hm.slice(0, 2)), Number(hm.slice(3)), 0, 0);
        return d;
      };
      // Jamais pendant un rendez-vous (CRM, Google), une indisponibilité, la pause de midi ni après 19 h ; 8 h au plus.
      const shown: Busy[] = events
        .filter((e) => e.dayKey === key && e.status === "PLANNED")
        .map((e) => ({ start: new Date(at("00:00").getTime() + e.startMin * 60_000), end: new Date(at("00:00").getTime() + e.endMin * 60_000) }));
      const busy = await blockedSlots(user.uid, at("00:00"), cap, shown);
      const { from, to } = prospectingWindow(at("00:00"), cap);
      for (const b of suggestBlocks({ from, to, busy, due, now: isToday ? new Date() : undefined, maxMinutes: cap.hours * 60 })) {
        blocks.push({ channel: b.channel, dayKey: key, startMin: b.start.getHours() * 60 + b.start.getMinutes(), endMin: b.end.getHours() * 60 + b.end.getMinutes(), count: b.count });
      }
    }
  }

  // Prochains rendez-vous (7 jours) de la personne affichée, pour la colonne de droite.
  const upcoming = await prisma.calendarEntry.findMany({
    where: {
      status: "PLANNED",
      type: { in: ["DEMO", "VISIT", "OTHER"] },
      session: null,
      date: { gte: new Date(), lte: addDays(new Date(), 7) },
      ...(ownerIds ? { OR: [{ ownerId: { in: ownerIds } }, { participants: { some: { id: { in: ownerIds } } } }] } : {}),
    },
    orderBy: { date: "asc" },
    take: 6,
    include: { company: { select: { name: true } }, owner: { select: { displayName: true } } },
  });

  const account = user ? await getGoogleAccount(user.uid, "CALENDAR") : null;
  const mailAccount = user ? await getGoogleAccount(user.uid, "MAIL") : null;
  const connected = await listConnectedAccounts("CALENDAR");
  // Agendas Google lus en plus du principal (Parcel-ia…) : la liste vient de Google (droit « liste des agendas » accordé à la connexion).
  const [googleCalendars, chosenCalendars] = account && user && canListCalendars(account)
    ? await Promise.all([listCalendars(user.uid).catch(() => null), readCalendars(user.uid)])
    : [null, [] as Awaited<ReturnType<typeof readCalendars>>];
  const icsToken = await getIcsToken();
  const host = (await headers()).get("host") ?? "localhost:3000";
  const icsUrl = `http://${host}/api/calendar.ics?token=${icsToken}`;
  const gc = googleConfig("CALENDAR");
  const gcMail = googleConfig("MAIL");

  // Chaque lien garde les agendas affichés et l'option week-ends.
  const whoParam = `${sp.who ? `&who=${sp.who}` : ""}${showWeekends ? "&we=1" : ""}`;
  const nav = (d: Date) => `/calendar?view=${view}&date=${format(d, "yyyy-MM-dd")}${whoParam}`;
  const prev = view === "month" ? subMonths(monthStart, 1) : view === "day" ? addDays(anchor, -1) : view === "agenda" ? addDays(anchor, -14) : subWeeks(weekStart, 1);
  const next = view === "month" ? addMonths(monthStart, 1) : view === "day" ? addDays(anchor, 1) : view === "agenda" ? addDays(anchor, 14) : addWeeks(weekStart, 1);
  const label =
    view === "month"
      ? format(monthStart, "MMMM yyyy", { locale: fr })
      : view === "day"
        ? format(anchor, "EEEE d MMMM", { locale: fr })
        : view === "agenda"
          ? `${format(anchor, "d MMM", { locale: fr })} – ${format(addDays(anchor, PLANNING_DAYS - 1), "d MMM yyyy", { locale: fr })}`
          : `${format(days[0] ?? weekStart, "d MMM", { locale: fr })} – ${format(days.at(-1) ?? addDays(weekStart, 6), "d MMM yyyy", { locale: fr })}`;
  // Cocher / décocher un agenda (une personne) : tout le monde au départ, comme dans Google Agenda.
  const allIds = users.map((u) => u.id);
  const shownIds = ownerIds ?? allIds;
  const toggleWho = (id: string) => {
    const nextIds = shownIds.includes(id) ? shownIds.filter((x) => x !== id) : [...shownIds, id];
    const value = nextIds.length === 0 || nextIds.length === allIds.length ? "all" : nextIds.join(",");
    return `/calendar?view=${view}&date=${format(anchor, "yyyy-MM-dd")}&who=${value}${showWeekends ? "&we=1" : ""}`;
  };
  const typeOptions = Object.entries(calendarEntryTypeLabels);
  const people: AgendaPerson[] = users.map((u, i) => ({ id: u.id, name: u.displayName, color: PEOPLE_COLORS[i % PEOPLE_COLORS.length] }));
  const agendaDays: AgendaDay[] = days.map((d) => ({
    key: format(d, "yyyy-MM-dd"),
    weekday: format(d, "EEEE", { locale: fr }),
    short: format(d, "EEE", { locale: fr }).replace(".", ""),
    dayNum: d.getDate(),
    isToday: isSameDay(d, new Date()),
    inMonth: view !== "month" || isSameMonth(d, monthStart),
  }));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Agenda</h1>

      {sp.google === "connected" && sp.purpose === "mail" && <Flash tone="ok">Compte Gmail connecté. Le bouton « Mail » crée maintenant un brouillon pré-rempli et les réponses de tes prospects sont détectées automatiquement.</Flash>}
      {sp.google === "connected" && sp.purpose !== "mail" && <Flash tone="ok">Google Agenda connecté. Les call de démo, visites et autres tâches horodatées y sont maintenant envoyés automatiquement.</Flash>}
      {sp.google === "missing" && sp.purpose === "mail" && <Flash tone="warn">Renseigne GOOGLE_MAIL_CLIENT_ID et GOOGLE_MAIL_CLIENT_SECRET dans le fichier .env, puis relance le serveur (voir la marche à suivre ci-dessous).</Flash>}
      {sp.google === "missing" && sp.purpose !== "mail" && <Flash tone="warn">Renseigne GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET dans le fichier .env, puis relance le serveur (voir la marche à suivre ci-dessous).</Flash>}
      {sp.google === "error" && <Flash tone="error">Connexion à Google échouée : {sp.msg ?? "erreur inconnue"}.</Flash>}
      {sync.errors.map((e) => {
        const mine = e.userId === user?.uid;
        // Accès refusé ou expiré (jeton révoqué, mot de passe changé…) : seule une reconnexion règle le problème. Sinon, Google ne répond pas pour l'instant.
        const expired = /invalid_grant|expired|revoked|invalid_token|unauthorized|401|403/i.test(e.message);
        return (
          <Flash key={e.userId} tone="error">
            <span title={e.message}>
              {expired
                ? `L'accès au Google Agenda de ${mine ? "ton compte" : e.ownerName} a expiré : ses rendez-vous Google ne s'affichent plus ici.`
                : `Google Agenda ne répond pas pour ${mine ? "ton compte" : e.ownerName} : ses rendez-vous Google ne s'affichent pas pour le moment.`}{" "}
              {mine ? (
                <a href="/api/google/connect" className="font-semibold underline">Reconnecter</a>
              ) : (
                `Demande à ${e.ownerName} de le reconnecter depuis sa page Agenda.`
              )}
            </span>
          </Flash>
        );
      })}
      {sync.updated > 0 && <Flash tone="ok">{sync.updated} tâche(s) mise(s) à jour depuis Google Agenda.</Flash>}

      <AgendaView
        view={view}
        label={label}
        days={agendaDays}
        events={events}
        allDay={allDay}
        blocks={blocks}
        fromHour={fromHour}
        toHour={toHour}
        people={people}
        colors={colors}
        todos={todos}
        showOwners={shownIds.length > 1}
        canEdit={!restricted}
        showWeekends={showWeekends}
        monthCols={monthWeekends ? 7 : 5}
        defaultOwnerId={ownerId ?? user?.uid ?? null}
        meId={user?.uid ?? null}
        focusId={sp.focus ?? null}
        nav={{
          prev: nav(prev),
          next: nav(next),
          today: `/calendar?view=${view}${whoParam}`,
          day: `/calendar?view=day&date=${format(anchor, "yyyy-MM-dd")}&who=${restricted ? "me" : (sp.who ?? "me")}${showWeekends ? "&we=1" : ""}`,
          week: `/calendar?view=week&date=${format(anchor, "yyyy-MM-dd")}${whoParam}`,
          month: `/calendar?view=month&date=${format(anchor, "yyyy-MM-dd")}${whoParam}`,
          agenda: `/calendar?view=agenda&date=${format(view === "agenda" ? anchor : new Date(), "yyyy-MM-dd")}${whoParam}`,
          weekends: `/calendar?view=${view}&date=${format(anchor, "yyyy-MM-dd")}${sp.who ? `&who=${sp.who}` : ""}${showWeekends ? "" : "&we=1"}`,
          dayBase: `/calendar?view=day${whoParam}`,
        }}
        calendars={
          restricted
            ? null
            : people.map((u) => ({
                id: u.id,
                label: u.id === user?.uid ? `${u.name} (moi)` : u.name,
                color: u.color,
                checked: shownIds.includes(u.id),
                href: toggleWho(u.id),
                google: sync.errors.some((e) => e.userId === u.id) ? ("expired" as const) : connected.some((c) => c.userId === u.id) ? ("ok" as const) : ("off" as const),
              }))
        }
        miniMonth={<MiniMonth anchor={anchor} rangeStart={rangeStart} rangeEnd={rangeEnd} hrefOf={(d) => `/calendar?view=day&date=${format(d, "yyyy-MM-dd")}${whoParam}`} />}
        sidebar={
          <>
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">Prochains rendez-vous</h2>
              {upcoming.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">Aucun rendez-vous dans les 7 jours.</p>
              ) : (
                <ul className="mt-2 flex flex-col gap-2">
                  {upcoming.map((u) => {
                    const tone = toneOf({ kind: "meeting", type: u.type, hue: hueOf(u, colors) });
                    return (
                      <li key={u.id}>
                        <Link href={`/calendar?view=day&date=${format(u.date, "yyyy-MM-dd")}&focus=${u.id}${whoParam}`} className="flex items-start gap-2.5 rounded-lg p-1.5 -m-1.5 hover:bg-slate-50">
                          <span className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${tone.dot}`} />
                          <span className="min-w-0 text-sm">
                            <span className="block truncate font-medium text-slate-900">{u.company?.name ?? u.title ?? calendarEntryTypeLabels[u.type]}</span>
                            <span className="block text-xs text-slate-500 first-letter:uppercase">
                              {format(u.date, "EEE d MMM · HH:mm", { locale: fr })} · {categoryOf(u) ? AGENDA_CATEGORY_LABELS[categoryOf(u)!] : calendarEntryTypeLabels[u.type]}
                              {shownIds.length > 1 && u.owner ? ` · ${u.owner.displayName}` : ""}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {blocks.length > 0 && (
              <section className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4">
                <h2 className="text-sm font-semibold text-violet-950">Créneaux conseillés</h2>
                <ul className="mt-2 flex flex-col gap-1.5 text-sm">
                  {blocks.map((b, i) => (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <span>
                        <span className="font-semibold tabular-nums">{String(Math.floor(b.startMin / 60)).padStart(2, "0")}:{String(b.startMin % 60).padStart(2, "0")}</span>{" "}
                        {BLOCK_TONE[b.channel].label.toLowerCase()} ({b.count})
                      </span>
                      <Link href={`/prospecter?canal=${b.channel}`} className="text-xs font-semibold text-violet-800 hover:underline">
                        Démarrer →
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-violet-900/60">
                  Placés dans ton temps libre, entre démos, rappels promis et événements Google. Pour fixer les tiens : glisse sur la grille, puis « Prospection ».
                </p>
              </section>
            )}

            <section className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 shadow-sm">
              <p className="mb-2 text-sm font-semibold text-slate-900">Légende</p>
              <CategoryLegend colors={colors} canEdit={!restricted} />
              {!restricted && <p className="mb-2 mt-1 text-[11px] text-slate-400">Clique sur une couleur pour la changer.</p>}
              <ul className="mt-1.5 flex flex-col gap-1.5">
                {LEGEND.map((t) => (
                  <li key={t.label} className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-full ${t.dot}`} />
                    {t.label}
                  </li>
                ))}
                <li className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-violet-400" />
                  Créneau de prospection conseillé
                </li>
              </ul>
            </section>
          </>
        }
      />

      <details className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
        <summary className="flex cursor-pointer items-center justify-between gap-2 px-5 py-4 font-semibold text-slate-900">
          <span>Connexions (Google Agenda, Gmail, iCal) et outils de planification</span>
          <span className="text-sm font-normal text-slate-400 group-open:hidden">Afficher</span>
        </summary>
        <div className="flex flex-col gap-4 border-t border-slate-100 p-5">
      {!restricted && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-slate-900 mb-3">Ajout détaillé</h2>
          <AddActionForm
            users={users.map((u) => ({ id: u.id, displayName: u.displayName }))}
            defaultOwnerId={user?.uid}
            typeOptions={typeOptions}
          />
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <details className="rounded-xl border border-slate-200 bg-white p-5" open={!account}>
          <summary className="font-medium cursor-pointer flex items-center gap-2">
            Google Agenda — {user?.displayName ?? "toi"}
            {account ? (
              <span className="text-xs font-normal rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5">Connecté</span>
            ) : (
              <span className="text-xs font-normal rounded-full bg-slate-100 text-slate-600 border border-black/10 px-2 py-0.5">Non connecté</span>
            )}
          </summary>

          {account ? (
            <div className="mt-3 flex flex-col gap-3 text-sm">
              <p>
                Chaque personne connecte son propre agenda. Compte connecté : <strong>{account.email ?? "Google"}</strong>. Les
                call de démo, visites et autres tâches à horaire précis que tu crées (ou qui te sont assignées) sont créés,
                déplacés et supprimés automatiquement dans <strong>ton</strong> agenda (rappel 30 min avant). Les modifications
                faites dans Google (heure déplacée, événement supprimé) sont reprises ici à l&apos;ouverture de cette page, et
                les autres événements de chacun s&apos;affichent en gris, avec leur nom.
              </p>
              <p className="text-xs text-slate-500">Les sessions de mail, cold call et LinkedIn n&apos;ont pas d&apos;horaire : elles ne sont pas envoyées dans Google (utilise le flux iCal ou le lien de la page Aujourd&apos;hui).</p>
              {account && canListCalendars(account) ? (
                googleCalendars ? (
                  <form action={saveGoogleCalendars} className="flex flex-col gap-1.5 border-t border-slate-200 pt-3" data-testid="google-calendars">
                    <p className="font-medium">Agendas lus par le CRM</p>
                    <p className="text-xs text-slate-500">
                      Leurs événements s&apos;affichent ici (avec le nom de l&apos;agenda) et la prospection ne se place pas pendant leurs réunions. Le CRM
                      n&apos;écrit que dans ton agenda principal.
                    </p>
                    {googleCalendars.map((c) => (
                      <label key={c.id} className="flex items-center gap-2">
                        <input type="checkbox" name="cal" value={c.id} defaultChecked={c.primary || chosenCalendars.some((x) => x.id === c.id)} disabled={c.primary} />
                        <span>
                          {c.name}
                          {c.primary && <span className="text-xs text-slate-500"> (principal, toujours lu)</span>}
                        </span>
                      </label>
                    ))}
                    <button className={`${primaryBtn} self-start`}>Enregistrer</button>
                  </form>
                ) : (
                  <p className="text-xs text-amber-700">Liste de tes agendas indisponible pour le moment : réessaie, ou reconnecte Google Agenda.</p>
                )
              ) : (
                <p className="border-t border-slate-200 pt-3 text-sm">
                  Pour lire aussi tes autres agendas (Parcel-ia, agendas partagés, abonnements),{" "}
                  <a href="/api/google/connect" className="font-semibold text-blue-800 underline">reconnecte Google Agenda</a> : Google te demandera
                  l&apos;accès à la liste de tes agendas.
                </p>
              )}
              {connected.filter((c) => c.userId !== user?.uid).length > 0 && (
                <p className="text-xs text-slate-500">
                  Autres comptes connectés : {connected.filter((c) => c.userId !== user?.uid).map((c) => c.user.displayName).join(", ")}.
                </p>
              )}
              <ConfirmButton
                action={disconnectGoogle.bind(null, "CALENDAR")}
                message="Déconnecter ton Google Agenda ? Les événements déjà créés restent dans ton agenda."
                className="self-start text-sm text-red-600 hover:underline"
              >
                Déconnecter mon Google Agenda
              </ConfirmButton>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-3 text-sm">
              {isGoogleConfigured("CALENDAR") ? (
                <>
                  <p>Identifiants Google détectés. Clique pour autoriser l&apos;accès à ton agenda.</p>
                  <a href="/api/google/connect" className={`${primaryBtn} self-start`}>Connecter Google Agenda</a>
                </>
              ) : (
                <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                  Configuration requise : GOOGLE_CLIENT_ID et GOOGLE_CLIENT_SECRET sont vides dans <code>.env</code>.
                </p>
              )}
              <ol className="list-decimal pl-5 flex flex-col gap-1 text-slate-700">
                <li>Ouvre <strong>console.cloud.google.com</strong> et crée un projet (par exemple « Parcel CRM »).</li>
                <li>Menu « API et services » → « Bibliothèque » → active <strong>Google Calendar API</strong>.</li>
                <li>« Écran de consentement OAuth » : type Externe, ajoute ton adresse comme utilisateur de test.</li>
                <li>« Identifiants » → « Créer des identifiants » → <strong>ID client OAuth</strong>, type « Application Web ».</li>
                <li>URI de redirection autorisée : <code className="break-all">{gc.redirectUri}</code></li>
                <li>Copie l&apos;ID client et le code secret dans <code>.env</code> (<code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>), relance le serveur, puis reviens ici cliquer sur « Connecter ».</li>
              </ol>
            </div>
          )}
        </details>

        <details className="rounded-xl border border-slate-200 bg-white p-5" open={!hasGmailAccess(mailAccount)}>
          <summary className="font-medium cursor-pointer flex items-center gap-2">
            Gmail (brouillons et réponses) — {user?.displayName ?? "toi"}
            {mailAccount && hasGmailAccess(mailAccount) ? (
              <span className="text-xs font-normal rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5">Connecté</span>
            ) : mailAccount ? (
              <span className="text-xs font-normal rounded-full bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5">À reconnecter</span>
            ) : (
              <span className="text-xs font-normal rounded-full bg-slate-100 text-slate-600 border border-black/10 px-2 py-0.5">Non connecté</span>
            )}
          </summary>

          {mailAccount ? (
            <div className="mt-3 flex flex-col gap-3 text-sm">
              <p>
                Compte connecté pour le mail : <strong>{mailAccount.email ?? "Google"}</strong>. Ce compte peut être différent
                de ton Google Agenda ci-dessus (par exemple une adresse pro dédiée à la prospection).
              </p>
              {hasGmailAccess(mailAccount) ? (
                <ul className="list-disc pl-5 text-slate-700 flex flex-col gap-1">
                  <li>
                    Le bouton « Mail » crée un <strong>vrai brouillon</strong> dans ce compte, entièrement pré-rempli (destinataire, objet,
                    message, et dans le même fil que ton premier mail pour une relance). <strong>Le CRM n&apos;envoie jamais rien</strong> :
                    c&apos;est toi qui cliques sur « Envoyer » dans Gmail.
                  </li>
                  <li>Le CRM lit ta boîte (lecture seule) : quand tu envoies le brouillon, la tâche est terminée et la relance planifiée toute seule.</li>
                  <li>
                    Quand un prospect répond, sa séquence de relances s&apos;arrête et une tâche « Répondre » passe en tête de ta file. Un mail
                    rejeté fait passer à la 2e adresse (sinon les mails s&apos;arrêtent pour ce contact), et l&apos;adresse n&apos;est plus jamais proposée.
                  </li>
                  <li className="list-none -ml-5 mt-2">
                    <BounceScan className={primaryBtn} />
                  </li>
                </ul>
              ) : (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-800 flex flex-col gap-2">
                  <p>
                    Ce compte a été connecté avant les brouillons Gmail : reconnecte-le pour créer de vrais brouillons pré-remplis et détecter
                    automatiquement les réponses des prospects (Google te demandera d&apos;autoriser la création de brouillons et la lecture
                    du mail — jamais l&apos;envoi).
                  </p>
                  {isGoogleConfigured("MAIL") && <a href="/api/google/connect?purpose=mail" className={`${primaryBtn} self-start`}>Reconnecter Gmail</a>}
                </div>
              )}
              <ConfirmButton
                action={disconnectGoogle.bind(null, "MAIL")}
                message="Déconnecter ce compte Gmail ? Les brouillons pré-remplis et la détection des réponses ne seront plus disponibles."
                className="self-start text-sm text-red-600 hover:underline"
              >
                Déconnecter ce compte Gmail
              </ConfirmButton>
            </div>
          ) : (
            <div className="mt-3 flex flex-col gap-3 text-sm">
              {isGoogleConfigured("MAIL") ? (
                <>
                  <p>Connecte un compte Google (le même ou un autre que ton Agenda) pour créer tes brouillons de mail pré-remplis dans ce compte Gmail et détecter automatiquement les réponses de tes prospects. Le CRM ne peut jamais envoyer de mail.</p>
                  <a href="/api/google/connect?purpose=mail" className={`${primaryBtn} self-start`}>Connecter un compte Gmail</a>
                </>
              ) : (
                <>
                  <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                    Configuration requise : ajoute <code>GOOGLE_MAIL_CLIENT_ID</code> et <code>GOOGLE_MAIL_CLIENT_SECRET</code> dans <code>.env</code>
                    (ou laisse-les vides pour réutiliser le même projet que Google Agenda ci-dessus).
                  </p>
                  <p className="text-slate-600">
                    Si tu utilises un projet Google Cloud différent (compte différent) pour ce mail :
                  </p>
                  <ol className="list-decimal pl-5 flex flex-col gap-1 text-slate-700">
                    <li>Ouvre <strong>console.cloud.google.com</strong> et crée (ou choisis) ce projet différent.</li>
                    <li>Menu « API et services » → « Bibliothèque » → active <strong>Gmail API</strong>.</li>
                    <li>
                      « Écran de consentement OAuth » → « Accès aux données » : ajoute les droits <code>gmail.compose</code> (créer des brouillons) et{" "}
                      <code>gmail.readonly</code> (lire la boîte). Aucun droit d&apos;envoi n&apos;est demandé.
                    </li>
                    <li>« Écran de consentement OAuth » : type Externe, ajoute l&apos;adresse à connecter comme utilisateur de test.</li>
                    <li>« Identifiants » → « Créer des identifiants » → <strong>ID client OAuth</strong>, type « Application Web ».</li>
                    <li>URI de redirection autorisée : <code className="break-all">{gcMail.redirectUri}</code></li>
                    <li>Copie l&apos;ID client et le code secret dans <code>.env</code> (<code>GOOGLE_MAIL_CLIENT_ID</code>, <code>GOOGLE_MAIL_CLIENT_SECRET</code>), relance le serveur, puis reviens ici cliquer sur « Connecter ».</li>
                  </ol>
                </>
              )}
            </div>
          )}
        </details>

        <details className="rounded-xl border border-slate-200 bg-white p-5">
          <summary className="font-medium cursor-pointer">Flux iCal (Apple Calendrier, Outlook, Google)</summary>
          <div className="mt-3 flex flex-col gap-2 text-sm">
            <p className="text-slate-600">
              Abonne-toi à ce lien : tes call de démo et visites (avec rappel 30 min avant) et une entrée « Session mail / cold
              call / LinkedIn » par jour s&apos;affichent dans ton agenda, mis à jour automatiquement.
            </p>
            <input readOnly value={icsUrl} className={`${input} w-full font-mono text-xs`} />
            <p className="text-xs text-slate-500">
              Ce lien est secret et pointe vers ton ordinateur : il fonctionne pour Apple Calendrier ou Outlook sur cette machine.
              Google Agenda ne peut s&apos;abonner qu&apos;à une adresse accessible sur Internet (donc après hébergement du CRM).
            </p>
          </div>
        </details>
      </div>

      {!restricted && (
      <details className="rounded-xl border border-slate-200 bg-white p-5">
        <summary className="font-medium cursor-pointer">Planifier toute la semaine d&apos;un coup</summary>
        <p className="text-sm text-slate-500 mt-2">
          Choisis un statut et un nombre d&apos;entreprises : les mieux scorées (sans action déjà planifiée de ce type) sont
          réparties du lundi au dimanche de la semaine affichée, avec le nombre d&apos;actions par jour indiqué.
        </p>
        <form action={planWeek} className="flex flex-col gap-4 mt-3">
          <input type="hidden" name="weekStart" value={format(weekStart, "yyyy-MM-dd")} />
          <div className="flex flex-wrap gap-3 items-end">
            <Field label="Type">
              <select name="type" className={input} defaultValue="CALL">
                {typeOptions.map(([value, l]) => (
                  <option key={value} value={value}>{l}</option>
                ))}
              </select>
            </Field>
            <Field label="Actions par jour">
              <input type="number" name="perDay" min={1} defaultValue={5} className={`${input} w-24`} />
            </Field>
            <Field label="Début (call de démo)">
              <input type="time" name="startTime" defaultValue="09:00" className={input} />
            </Field>
            <Field label="Durée (min, démo)">
              <input type="number" name="slotMinutes" min={5} step={5} defaultValue={30} className={`${input} w-24`} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-3 items-end">
            <Field label="Entreprises au statut">
              <select name="status" className={input} defaultValue="TO_CONTACT">
                <option value="TO_CONTACT">À contacter (prospects avec un email)</option>
                <option value="TO_CALL">À appeler (prospects avec un numéro)</option>
                {STAGE_STATUSES.map((st) => (
                  <option key={st} value={st}>{pipelineStatusLabels[st]}</option>
                ))}
              </select>
            </Field>
            <Field label="Nombre d'entreprises">
              <input type="number" name="count" min={1} max={500} defaultValue={25} className={`${input} w-28`} />
            </Field>
          </div>
          <button className={`${primaryBtn} self-start`}>Planifier</button>
        </form>
      </details>
      )}
        </div>
      </details>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex max-w-full flex-col gap-1 text-xs">
      <span className="font-medium text-slate-700">{label}</span>
      {children}
    </label>
  );
}

function Flash({ tone, children }: { tone: "ok" | "warn" | "error"; children: React.ReactNode }) {
  const styles = {
    ok: "text-emerald-800 bg-emerald-50 border-emerald-200",
    warn: "text-amber-800 bg-amber-50 border-amber-200",
    error: "text-red-800 bg-red-50 border-red-200",
  }[tone];
  return <p className={`text-sm border rounded-md px-4 py-2 ${styles}`}>{children}</p>;
}

/** Petit calendrier du mois (colonne de droite) : un clic ouvre la journée ; la période affichée est surlignée. */
function MiniMonth({ anchor, rangeStart, rangeEnd, hrefOf }: { anchor: Date; rangeStart: Date; rangeEnd: Date; hrefOf: (d: Date) => string }) {
  const start = startOfWeek(startOfMonth(anchor), { weekStartsOn: 1 });
  const end = endOfWeek(endOfMonth(anchor), { weekStartsOn: 1 });
  const cells = eachDayOfInterval({ start, end });
  const todayKey = format(new Date(), "yyyy-MM-dd");
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="mb-2 text-sm font-semibold capitalize text-slate-900">{format(anchor, "MMMM yyyy", { locale: fr })}</p>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-[11px]">
        {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => (
          <span key={i} className="py-1 font-semibold text-slate-400">{d}</span>
        ))}
        {cells.map((d) => {
          const key = format(d, "yyyy-MM-dd");
          const inRange = d >= startOfDay(rangeStart) && d <= rangeEnd;
          const isToday = key === todayKey;
          const inMonth = d.getMonth() === anchor.getMonth();
          return (
            <Link
              key={key}
              href={hrefOf(d)}
              className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full tabular-nums transition-colors ${
                isToday ? "bg-brand font-bold text-on-brand" : inRange ? "bg-slate-200 font-semibold text-slate-900" : inMonth ? "text-slate-700 hover:bg-slate-100" : "text-slate-300 hover:bg-slate-50"
              }`}
            >
              {d.getDate()}
            </Link>
          );
        })}
      </div>
    </section>
  );
}

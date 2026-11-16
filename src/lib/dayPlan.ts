import { addDays, endOfDay, format, startOfDay } from "date-fns";
import { isOffDay } from "@/lib/dates";
import { leaveOn, nextWorkingDay, unavailableSlots } from "@/lib/leaves";
import { contactedChannels } from "@/lib/contactHistory";
import { rollOverdueDaily } from "@/lib/rollover";
import { priorityRank, skippedRecently } from "@/lib/priority";
import { companyRelevanceOrder } from "@/lib/labels";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { hasQueue } from "@/lib/session";
import { busySlots } from "@/lib/google";
import { freeSlots, MINUTES_PER_TASK, type Busy } from "@/lib/agendaPlan";
import { CHANNELS, channelMinutes, DEFAULT_MIX, LATEST_END, LUNCH, MAX_PROSPECT_HOURS, MIX_CHANNELS, normalizeMix, sessionCapacity, toAdd, type Mix } from "@/lib/dayRules";
import { enqueueCandidates } from "@/lib/queue";
import { fillRunningLanes } from "@/lib/cycleEngine";
import { CHANNEL_ENTRY_TYPES, isFixedTime, isReplyTask, type Channel } from "@/lib/outcomes";
import { ENTRY_IN_PIPELINE, ENTRY_RATED } from "@/lib/companyFilters";
import { ENTRY_PROSPECTING } from "@/lib/followUp";

/**
 * Journée de prospection préparée toute seule, une fois par jour travaillé et par personne, au premier passage sur le CRM (ou par la tâche du matin) :
 * 1. le temps de prospection du jour = le temps libre de la plage de travail, plafonné à 8 h (réglable plus bas dans Gestion › Ma journée) ;
 *    jamais pendant une démo ou un rendez-vous (CRM ou Google Agenda), une indisponibilité, la pause de 12 h à 13 h, ni après 19 h ;
 * 2. ce temps est réparti entre les canaux selon le mix (60 % cold call, 20 % mails, 20 % LinkedIn par défaut) ;
 * 3. ce qui est déjà dû passe d'abord (rappels promis, réponses, relances, appels à retenter), puis les nouveaux prospects (les plus pertinents
 *    d'abord) remplissent le temps qui reste.
 * Week-ends, jours fériés et journées non travaillées (congés, indisponibilités d'une journée) : rien.
 */

export { DEFAULT_MIX, LATEST_END, LUNCH, MAX_PROSPECT_HOURS, normalizeMix, tasksForMinutes, toAdd, type Mix } from "@/lib/dayRules";
export type Capacity = { hours: number; mix: Mix; auto: boolean; dayStart: string; dayEnd: string };
export const DEFAULT_CAPACITY: Capacity = { hours: MAX_PROSPECT_HOURS, mix: DEFAULT_MIX, auto: true, dayStart: "09:00", dayEnd: "18:00" };
const capKey = (userId: string) => `capacity:${userId}`;
const planId = (userId: string, day: string) => ({ userId_day: { userId, day } });
const HHMM = /^\d{2}:\d{2}$/;

export function normalizeCapacity(raw: (Partial<Omit<Capacity, "mix">> & { mix?: Partial<Record<Channel, unknown>> }) | null | undefined): Capacity {
  const r = raw ?? {};
  const hours = Number(String(r.hours ?? "").replace(",", "."));
  let dayStart = typeof r.dayStart === "string" && HHMM.test(r.dayStart) ? r.dayStart : DEFAULT_CAPACITY.dayStart;
  if (dayStart >= LATEST_END) dayStart = DEFAULT_CAPACITY.dayStart;
  const end = typeof r.dayEnd === "string" && HHMM.test(r.dayEnd) && r.dayEnd > dayStart ? r.dayEnd : DEFAULT_CAPACITY.dayEnd;
  return {
    hours: Number.isFinite(hours) && hours > 0 ? Math.max(0.5, Math.min(MAX_PROSPECT_HOURS, Math.round(hours * 2) / 2)) : DEFAULT_CAPACITY.hours,
    mix: r.mix ? normalizeMix(r.mix) : { ...DEFAULT_MIX },
    auto: r.auto !== false,
    dayStart,
    dayEnd: end > LATEST_END ? LATEST_END : end,
  };
}

export async function getCapacity(userId: string): Promise<Capacity> {
  const row = await prisma.setting.findUnique({ where: { key: capKey(userId) } });
  if (!row) return normalizeCapacity(null);
  try {
    return normalizeCapacity(JSON.parse(row.value));
  } catch {
    return normalizeCapacity(null);
  }
}

export async function saveCapacity(userId: string, c: Parameters<typeof normalizeCapacity>[0]) {
  const cap = normalizeCapacity(c);
  const value = JSON.stringify(cap);
  await prisma.setting.upsert({ where: { key: capKey(userId) }, create: { key: capKey(userId), value }, update: { value } });
  return cap;
}

export type DayPlan = {
  day: string;
  /** Tâches déjà dues au moment de la préparation (relances, rappels, retards), par canal. */
  due: Record<Channel, number>;
  /** Nouveaux prospects ajoutés, par canal. */
  added: Record<Channel, number>;
  /** Temps de prospection du jour en minutes (8 h au plus). Absent sur les journées préparées avant le plafond. */
  minutes?: number;
  /** Tâches dues au-delà du plafond, reportées aux jours suivants. */
  moved?: number;
  /** Plafond appliqué (journées préparées avant le plafond : appliqué une fois au passage suivant). */
  balanced?: boolean;
  /** Séquence par personne : les contacts sans séquence des fiches en cours ont démarré la leur (une fois par jour). */
  lanes?: boolean;
  /** Préparation automatique désactivée : seul le plafond a été appliqué. */
  manual?: boolean;
  /** Part du temps de prospection voulu qui est libre dans l'agenda (1 = journée vide). */
  freeRatio: number;
  busyMinutes: number;
  at: string;
  pending?: boolean;
};

export async function readDayPlan(userId: string, day = format(new Date(), "yyyy-MM-dd")): Promise<DayPlan | null> {
  const row = await prisma.dayPlan.findUnique({ where: planId(userId, day) });
  return row ? (row.data as unknown as DayPlan) : null;
}

export const atTime = (day: Date, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
};

/** Plage où la prospection est possible ce jour-là : début de journée → fin de journée (19 h au plus tard). */
export const prospectingWindow = (day: Date, cap: Capacity) => ({ from: atTime(day, cap.dayStart), to: atTime(day, cap.dayEnd < LATEST_END ? cap.dayEnd : LATEST_END) });

/** Rendez-vous où la personne est prise (responsable ou participante) : durée enregistrée, sinon démo 45 min, visite 1 h, le reste 30 min. */
const MEETING_MIN: Record<string, number> = { DEMO: 45, VISIT: 60, OTHER: 30 };

/**
 * Plages sans prospection ce jour-là : rendez-vous du CRM (démos, visites, autres, y compris ceux où la personne est seulement participante),
 * événements Google Agenda, indisponibilités à l'heure et pause déjeuner. `extra` : plages déjà connues de l'appelant (ex. l'agenda affiché).
 */
export async function blockedSlots(userId: string, day: Date, cap: Capacity, extra: Busy[] = []): Promise<Busy[]> {
  const { from, to } = prospectingWindow(day, cap);
  const [google, own, unavailable] = await Promise.all([
    busySlots(userId, from, to).catch(() => []),
    prisma.calendarEntry.findMany({
      where: {
        status: "PLANNED",
        type: { in: ["DEMO", "VISIT", "OTHER"] },
        date: { gte: startOfDay(day), lte: to },
        OR: [{ ownerId: userId }, { participants: { some: { id: userId } } }],
      },
      select: { date: true, type: true, durationMin: true },
    }),
    unavailableSlots(userId, day),
  ]);
  return [
    ...google,
    ...own.map((e) => ({ start: e.date, end: new Date(e.date.getTime() + (e.durationMin ?? MEETING_MIN[e.type] ?? 30) * 60_000) })),
    ...unavailable,
    { start: atTime(day, LUNCH.start), end: atTime(day, LUNCH.end) },
    ...extra,
  ];
}

/** Minutes libres pour prospecter ce jour-là (après rendez-vous, indisponibilités et pause), plafonnées au réglage (8 h au plus). */
export async function prospectingMinutes(userId: string, day: Date, cap: Capacity) {
  const { from, to } = prospectingWindow(day, cap);
  const free = freeSlots(from, to, await blockedSlots(userId, day, cap)).reduce((sum, s) => sum + (s.end.getTime() - s.start.getTime()) / 60_000, 0);
  const window = Math.max(0, (to.getTime() - from.getTime()) / 60_000);
  return { minutes: Math.min(Math.round(free), cap.hours * 60), busy: Math.round(window - free) };
}

/** Sessions de prospection posées dans l'agenda ce jour-là : minutes par canal et début de la première ; null s'il n'y en a aucune. */
export async function daySessions(userId: string, day: Date) {
  const rows = await prisma.calendarEntry.findMany({
    where: { ownerId: userId, status: "PLANNED", type: "OTHER", session: { in: CHANNELS }, date: { gte: startOfDay(day), lte: endOfDay(day) } },
    orderBy: { date: "asc" },
    select: { date: true, durationMin: true, session: true },
  });
  if (!rows.length) return null;
  const minutes: Mix = { CALL: 0, EMAIL: 0, LINKEDIN: 0, WHATSAPP: 0 };
  const start: Partial<Record<Channel, Date>> = {};
  for (const r of rows) {
    const c = r.session as Channel;
    minutes[c] += r.durationMin ?? 30;
    start[c] ??= r.date;
  }
  return { minutes, start };
}

/** Temps de chaque canal ce jour-là : la durée de ses sessions s'il en a, sinon sa part du mix dans le temps libre (hors sessions). */
const channelBudget = (minutes: number, mix: Mix, sessions: Mix | null): Mix => {
  const share = channelMinutes(minutes, mix);
  return sessions
    ? { CALL: sessions.CALL || share.CALL, EMAIL: sessions.EMAIL || share.EMAIL, LINKEDIN: sessions.LINKEDIN || share.LINKEDIN, WHATSAPP: sessions.WHATSAPP || share.WHATSAPP }
    : share;
};

/** Tâches de prospection d'un utilisateur, avec les règles de la file (pipe, prospection, entreprise classée). */
const prospectScope = (userId: string, date: Prisma.DateTimeFilter): Prisma.CalendarEntryWhereInput => ({
  status: "PLANNED",
  ownerId: userId,
  date,
  type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] },
  AND: [ENTRY_IN_PIPELINE, ENTRY_PROSPECTING, ENTRY_RATED],
});
const channelOfType = (t: string): Channel => (t === "CALL" ? "CALL" : t === "LINKEDIN" ? "LINKEDIN" : t === "WHATSAPP" ? "WHATSAPP" : "EMAIL");

async function countByChannel(where: Prisma.CalendarEntryWhereInput): Promise<Record<Channel, number>> {
  const counts = await Promise.all(CHANNELS.map((c) => prisma.calendarEntry.count({ where: { ...where, type: { in: [...CHANNEL_ENTRY_TYPES[c]] } } })));
  return { CALL: counts[0], EMAIL: counts[1], LINKEDIN: counts[2], WHATSAPP: counts[3] };
}

/** Tâches de prospection dues (aujourd'hui et en retard) d'un utilisateur, par canal, avec les règles de la file. */
export const dueByChannel = (userId: string, day = new Date()) => countByChannel(prospectScope(userId, { lte: endOfDay(day) }));

const relevanceRank = (r: string | null | undefined) => {
  const i = companyRelevanceOrder.indexOf(r as (typeof companyRelevanceOrder)[number]);
  return i === -1 ? companyRelevanceOrder.length : i;
};

/**
 * Plafond de la journée : les tâches dues (du jour et en retard) ne dépassent jamais le temps de prospection du jour (8 h au plus, hors démos,
 * indisponibilités et pause), et chaque canal garde sa part du mix. On garde les plus prioritaires (rappels promis, réponses, échanges en cours,
 * appels à retenter, relances, nouveaux ; à rang égal la plus pertinente) ; le reste passe aux jours travaillés suivants, sans dépasser leur
 * propre plafond. Les rappels promis à une heure d'aujourd'hui et les réponses de prospects restent toujours là.
 */
export async function balanceDay(userId: string, now = new Date(), capIn?: Capacity): Promise<{ moved: number; minutes: number }> {
  const cap = capIn ?? (await getCapacity(userId));
  const { minutes } = await prospectingMinutes(userId, now, cap);
  const entries = await prisma.calendarEntry.findMany({
    where: prospectScope(userId, { lte: endOfDay(now) }),
    select: { id: true, type: true, notes: true, followUpNumber: true, date: true, skippedAt: true, companyId: true, company: { select: { status: true, relevance: true, score: true } } },
  });
  const per = MINUTES_PER_TASK;
  // Un canal qui a ses sessions ce jour-là : leur durée fait son plafond (session de 2 h d'appels = 24 appels).
  const budget = channelBudget(minutes, cap.mix, (await daySessions(userId, now))?.minutes ?? null);
  const load = CHANNELS.reduce((sum, c) => sum + entries.filter((e) => channelOfType(e.type) === c).length * per[c], 0);
  if (load <= CHANNELS.reduce((sum, c) => sum + budget[c], 0) && CHANNELS.every((c) => entries.filter((e) => channelOfType(e.type) === c).length * per[c] <= budget[c])) return { moved: 0, minutes };

  const contacted = await contactedChannels([...new Set(entries.map((e) => e.companyId).filter((id): id is string => !!id))]);
  const dayStart = startOfDay(now);
  const nowMs = now.getTime();
  const rank = (e: (typeof entries)[number]) =>
    priorityRank({ ...e, contacted: e.companyId ? (contacted.get(e.companyId) ?? []) : [], companyStatus: e.company?.status ?? null }, nowMs);
  const sorted = [...entries].sort(
    (a, b) =>
      // Fiches passées récemment : les premières reportées quand la journée déborde (la place va à d'autres prospects : ça tourne).
      Number(skippedRecently(a.skippedAt, nowMs)) - Number(skippedRecently(b.skippedAt, nowMs)) ||
      rank(a) - rank(b) ||
      relevanceRank(a.company?.relevance) - relevanceRank(b.company?.relevance) ||
      Number(a.date < dayStart) - Number(b.date < dayStart) ||
      b.date.getTime() - a.date.getTime() ||
      (b.company?.score ?? 0) - (a.company?.score ?? 0)
  );
  const used: Record<Channel, number> = { CALL: 0, EMAIL: 0, LINKEDIN: 0, WHATSAPP: 0 };
  const overflow: Record<Channel, string[]> = { CALL: [], EMAIL: [], LINKEDIN: [], WHATSAPP: [] };
  for (const e of sorted) {
    const c = channelOfType(e.type);
    const pinned = isReplyTask(e.notes) || (isFixedTime(e) && e.date >= dayStart);
    // Un canal dont la part ne permet pas une seule tâche par jour (mix à 0 %) n'est pas reporté sans fin : ses tâches restent.
    const movable = channelMinutes(cap.hours * 60, cap.mix)[c] >= per[c];
    if (pinned || !movable || used[c] + per[c] <= budget[c] + 1e-9) used[c] += per[c];
    else overflow[c].push(e.id);
  }

  // Report : jour travaillé après jour travaillé, dans la place libre de chaque canal (plafond plein, moins ce qui y est déjà prévu).
  let moved = 0;
  let d = startOfDay(now);
  const fullDay = channelMinutes(cap.hours * 60, cap.mix);
  for (let i = 0; i < 60 && CHANNELS.some((c) => overflow[c].length); i++) {
    d = await nextWorkingDay(userId, addDays(d, 1));
    const planned = await countByChannel(prospectScope(userId, { gte: startOfDay(d), lte: endOfDay(d) }));
    const at = new Date(d);
    at.setHours(9, 0, 0, 0);
    for (const c of CHANNELS) {
      const room = i === 59 ? overflow[c].length : Math.max(0, Math.floor((fullDay[c] - planned[c] * per[c]) / per[c]));
      const ids = overflow[c].splice(0, room);
      if (ids.length) moved += (await prisma.calendarEntry.updateMany({ where: { id: { in: ids } }, data: { date: at } })).count;
    }
  }
  return { moved, minutes };
}

/**
 * Séquence par personne, une fois par jour : dans les fiches en cours de cette personne (ou de personne), chaque contact joignable qui n'a
 * pas encore sa séquence la démarre aujourd'hui ; le plafond du jour, appliqué juste après, reporte ce qui dépasse.
 */
const startMissingLanes = (userId: string) =>
  fillRunningLanes({ OR: [{ assignedToId: userId }, { assignedToId: null }] }, userId).catch((e) => {
    console.error("[lanes]", (e as Error).message);
    return 0;
  });

/**
 * Prépare la journée si ce n'est pas déjà fait (idempotent, sûr en cas de deux pages ouvertes en même temps : la première pose un verrou).
 * D'abord le plafond (balanceDay), puis les nouveaux prospects dans le temps qui reste.
 * Rien le week-end, rien pour un profil restreint ni pour un compte qui ne prospecte pas ; préparation automatique désactivée : le plafond s'applique quand même, sans nouveaux prospects.
 */
export async function ensureDayPlan(user: { uid: string; role?: "ADMIN" | "RESTRICTED"; prospects?: boolean } | null, now = new Date()): Promise<DayPlan | null> {
  // Tâches en retard ramenées à aujourd'hui avant de calculer la journée (une fois par jour, pour tout le monde).
  await rollOverdueDaily(now);
  if (!user || !hasQueue(user)) return null;
  if (isOffDay(now) || (await leaveOn(user.uid, now))) return null;
  const day = format(now, "yyyy-MM-dd");
  const existing = await readDayPlan(user.uid, day);
  if (existing && !(existing.pending && Date.now() - new Date(existing.at).getTime() > 120_000)) {
    // Journée préparée avant le plafond de 8 h, ou avant la séquence par personne : on les applique une fois.
    if (!existing.pending && (!existing.balanced || !existing.lanes)) {
      if (!existing.lanes) await startMissingLanes(user.uid);
      const { moved, minutes } = await balanceDay(user.uid, now);
      const plan: DayPlan = { ...existing, minutes, moved: (existing.moved ?? 0) + moved, balanced: true, lanes: true };
      await prisma.dayPlan.update({ where: planId(user.uid, day), data: { data: plan } });
      return existing.manual ? null : plan;
    }
    return existing.manual ? null : existing;
  }

  const cap = await getCapacity(user.uid);
  const none = { CALL: 0, EMAIL: 0, LINKEDIN: 0, WHATSAPP: 0 };
  const lock: DayPlan = { day, due: none, added: none, freeRatio: 1, busyMinutes: 0, at: new Date().toISOString(), pending: true };
  try {
    if (existing) await prisma.dayPlan.update({ where: planId(user.uid, day), data: { data: lock } });
    else await prisma.dayPlan.create({ data: { userId: user.uid, day, data: lock } });
  } catch {
    // Une autre page prépare déjà la journée.
    return readDayPlan(user.uid, day);
  }

  try {
    await startMissingLanes(user.uid);
    const { moved } = await balanceDay(user.uid, now, cap);
    const { minutes, busy } = await prospectingMinutes(user.uid, now, cap);
    const freeRatio = Math.round((minutes / (cap.hours * 60)) * 100) / 100;
    const due = await dueByChannel(user.uid, now);
    const date = startOfDay(now);
    date.setHours(9, 0, 0, 0);
    const want = cap.auto ? toAdd(minutes, cap.mix, due) : { ...none };
    // Sessions posées dans l'agenda : chacune est remplie à sa capacité (même sans préparation automatique), à son heure.
    // WhatsApp ne fait pas entrer de nouveaux prospects : c'est l'étape J+1 des fiches A, sa session traite les messages dus.
    const sessions = await daySessions(user.uid, now);
    for (const c of MIX_CHANNELS) if (sessions?.minutes[c]) want[c] = Math.max(0, sessionCapacity(c, sessions.minutes[c]) - due[c]);
    const added: Record<Channel, number> = { ...none };
    for (const c of MIX_CHANNELS) added[c] = want[c] ? await enqueueCandidates(c, user.uid, want[c], sessions?.start[c] ?? date) : 0;
    const plan: DayPlan = { day, due, added, minutes, moved, balanced: true, lanes: true, ...(cap.auto ? {} : { manual: true }), freeRatio, busyMinutes: busy, at: new Date().toISOString() };
    await prisma.dayPlan.update({ where: planId(user.uid, day), data: { data: plan } });
    return cap.auto ? plan : null;
  } catch (e) {
    console.error("[dayPlan]", (e as Error).message);
    await prisma.dayPlan.delete({ where: planId(user.uid, day) }).catch(() => {});
    return null;
  }
}

/**
 * Session posée, déplacée ou allongée pour aujourd'hui : la journée suit tout de suite (plafond des canaux, puis nouveaux prospects
 * jusqu'à remplir chaque session). Les sessions des jours suivants se remplissent le matin même (ensureDayPlan).
 */
export async function fillSessions(userId: string, at: Date | string = new Date()): Promise<number> {
  const now = new Date(at);
  if (isOffDay(now)) return 0;
  const sessions = await daySessions(userId, now);
  if (!sessions) return 0;
  await balanceDay(userId, now);
  const due = await dueByChannel(userId, now);
  let added = 0;
  for (const c of MIX_CHANNELS) {
    const want = sessions.minutes[c] ? sessionCapacity(c, sessions.minutes[c]) - due[c] : 0;
    if (want > 0) added += await enqueueCandidates(c, userId, want, sessions.start[c]!);
  }
  return added;
}

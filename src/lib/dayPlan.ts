import { endOfDay, format, startOfDay } from "date-fns";
import { isOffDay } from "@/lib/dates";
import { leaveOn, unavailableSlots } from "@/lib/leaves";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { busySlots } from "@/lib/google";
import { freeSlots, MINUTES_PER_TASK, type Busy } from "@/lib/agendaPlan";
import { enqueueCandidates } from "@/lib/queue";
import { CHANNEL_ENTRY_TYPES, type Channel } from "@/lib/outcomes";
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

export type Mix = Record<Channel, number>;
export type Capacity = { hours: number; mix: Mix; auto: boolean; dayStart: string; dayEnd: string };
/** Plafond de prospection par jour, pour tout le monde. */
export const MAX_PROSPECT_HOURS = 8;
/** Pas de prospection après cette heure. */
export const LATEST_END = "19:00";
/** Pause déjeuner : pas de prospection. */
export const LUNCH = { start: "12:00", end: "13:00" };
export const DEFAULT_MIX: Mix = { CALL: 60, EMAIL: 20, LINKEDIN: 20 };
export const DEFAULT_CAPACITY: Capacity = { hours: MAX_PROSPECT_HOURS, mix: DEFAULT_MIX, auto: true, dayStart: "09:00", dayEnd: "18:00" };
const CHANNELS: Channel[] = ["CALL", "EMAIL", "LINKEDIN"];
const capKey = (userId: string) => `capacity:${userId}`;
const planId = (userId: string, day: string) => ({ userId_day: { userId, day } });
const HHMM = /^\d{2}:\d{2}$/;

/** Parts du mix en entiers qui font 100 (mix par défaut si tout est à zéro). */
export function normalizeMix(raw: Partial<Record<Channel, unknown>> | null | undefined): Mix {
  const v = CHANNELS.map((c) => {
    const n = Math.round(Number(raw?.[c]));
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
  });
  const sum = v.reduce((a, b) => a + b, 0);
  if (!sum) return { ...DEFAULT_MIX };
  const scaled = v.map((n) => Math.round((n * 100) / sum));
  scaled[scaled.indexOf(Math.max(...scaled))] += 100 - scaled.reduce((a, b) => a + b, 0);
  return { CALL: scaled[0], EMAIL: scaled[1], LINKEDIN: scaled[2] };
}

export function normalizeCapacity(raw: (Partial<Omit<Capacity, "mix">> & { mix?: Partial<Record<Channel, unknown>> }) | null | undefined): Capacity {
  const r = raw ?? {};
  const hours = Number(r.hours);
  let dayStart = typeof r.dayStart === "string" && HHMM.test(r.dayStart) ? r.dayStart : DEFAULT_CAPACITY.dayStart;
  if (dayStart >= LATEST_END) dayStart = DEFAULT_CAPACITY.dayStart;
  const end = typeof r.dayEnd === "string" && HHMM.test(r.dayEnd) && r.dayEnd > dayStart ? r.dayEnd : DEFAULT_CAPACITY.dayEnd;
  return {
    hours: Number.isFinite(hours) && hours > 0 ? Math.min(MAX_PROSPECT_HOURS, Math.round(hours * 2) / 2) : DEFAULT_CAPACITY.hours,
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
  const value = JSON.stringify(normalizeCapacity(c));
  await prisma.setting.upsert({ where: { key: capKey(userId) }, create: { key: capKey(userId), value }, update: { value } });
}

/** Nombre de tâches par canal pour remplir `minutes` de prospection selon le mix (estimations de durée de lib/agendaPlan). */
export function tasksForMinutes(minutes: number, mix: Mix): Mix {
  return {
    CALL: Math.floor((minutes * mix.CALL) / 100 / MINUTES_PER_TASK.CALL),
    EMAIL: Math.floor((minutes * mix.EMAIL) / 100 / MINUTES_PER_TASK.EMAIL),
    LINKEDIN: Math.floor((minutes * mix.LINKEDIN) / 100 / MINUTES_PER_TASK.LINKEDIN),
  };
}

/**
 * Nouveaux prospects à ajouter : le temps déjà pris par les tâches dues est retiré du budget, le reste va aux canaux selon le mix
 * (un canal déjà rempli par ses relances ne prend pas plus ; si le reste ne suffit pas, chaque canal est réduit d'autant).
 */
export function toAdd(budgetMinutes: number, mix: Mix, due: Record<Channel, number>): Record<Channel, number> {
  const per = MINUTES_PER_TASK;
  const remaining = budgetMinutes - CHANNELS.reduce((sum, c) => sum + due[c] * per[c], 0);
  const out: Record<Channel, number> = { CALL: 0, EMAIL: 0, LINKEDIN: 0 };
  if (remaining <= 0) return out;
  const desired = CHANNELS.map((c) => Math.max(0, (budgetMinutes * mix[c]) / 100 - due[c] * per[c]));
  const total = desired.reduce((a, b) => a + b, 0);
  const scale = total > remaining ? remaining / total : 1;
  CHANNELS.forEach((c, i) => (out[c] = Math.floor((desired[i] * scale) / per[c])));
  return out;
}

export type DayPlan = {
  day: string;
  /** Tâches déjà dues au moment de la préparation (relances, rappels, retards), par canal. */
  due: Record<Channel, number>;
  /** Nouveaux prospects ajoutés, par canal. */
  added: Record<Channel, number>;
  /** Temps de prospection du jour en minutes (8 h au plus). Absent sur les journées préparées avant le plafond. */
  minutes?: number;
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

/** Tâches de prospection dues (aujourd'hui et en retard) d'un utilisateur, par canal, avec les règles de la file. */
export async function dueByChannel(userId: string, day = new Date()): Promise<Record<Channel, number>> {
  const scope: Prisma.CalendarEntryWhereInput = {
    status: "PLANNED",
    ownerId: userId,
    date: { lte: endOfDay(day) },
    AND: [ENTRY_IN_PIPELINE, ENTRY_PROSPECTING, ENTRY_RATED],
  };
  const counts = await Promise.all(CHANNELS.map((c) => prisma.calendarEntry.count({ where: { ...scope, type: { in: [...CHANNEL_ENTRY_TYPES[c]] } } })));
  return { CALL: counts[0], EMAIL: counts[1], LINKEDIN: counts[2] };
}

/**
 * Prépare la journée si ce n'est pas déjà fait (idempotent, sûr en cas de deux pages ouvertes en même temps : la première pose un verrou).
 * Rien le week-end, rien pour un profil restreint, rien si la préparation automatique est désactivée.
 */
export async function ensureDayPlan(user: { uid: string; role?: string } | null, now = new Date()): Promise<DayPlan | null> {
  if (!user || user.role === "RESTRICTED") return null;
  if (isOffDay(now) || (await leaveOn(user.uid, now))) return null;
  const day = format(now, "yyyy-MM-dd");
  const existing = await readDayPlan(user.uid, day);
  if (existing && !(existing.pending && Date.now() - new Date(existing.at).getTime() > 120_000)) return existing;

  const cap = await getCapacity(user.uid);
  if (!cap.auto) return null;

  const lock: DayPlan = { day, due: { CALL: 0, EMAIL: 0, LINKEDIN: 0 }, added: { CALL: 0, EMAIL: 0, LINKEDIN: 0 }, freeRatio: 1, busyMinutes: 0, at: new Date().toISOString(), pending: true };
  try {
    if (existing) await prisma.dayPlan.update({ where: planId(user.uid, day), data: { data: lock } });
    else await prisma.dayPlan.create({ data: { userId: user.uid, day, data: lock } });
  } catch {
    // Une autre page prépare déjà la journée.
    return readDayPlan(user.uid, day);
  }

  try {
    const { minutes, busy } = await prospectingMinutes(user.uid, now, cap);
    const freeRatio = Math.round((minutes / (cap.hours * 60)) * 100) / 100;
    const due = await dueByChannel(user.uid, now);
    const date = startOfDay(now);
    date.setHours(9, 0, 0, 0);
    const want = toAdd(minutes, cap.mix, due);
    const added: Record<Channel, number> = { CALL: 0, EMAIL: 0, LINKEDIN: 0 };
    for (const c of CHANNELS) added[c] = want[c] ? await enqueueCandidates(c, user.uid, want[c], date) : 0;
    const plan: DayPlan = { day, due, added, minutes, freeRatio, busyMinutes: busy, at: new Date().toISOString() };
    await prisma.dayPlan.update({ where: planId(user.uid, day), data: { data: plan } });
    return plan;
  } catch (e) {
    console.error("[dayPlan]", (e as Error).message);
    await prisma.dayPlan.delete({ where: planId(user.uid, day) }).catch(() => {});
    return null;
  }
}

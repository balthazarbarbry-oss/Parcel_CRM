import { endOfDay, format, startOfDay } from "date-fns";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { busySlots } from "@/lib/google";
import { enqueueCandidates } from "@/lib/queue";
import { CHANNEL_ENTRY_TYPES, type Channel } from "@/lib/outcomes";
import { ENTRY_IN_PIPELINE, ENTRY_RATED } from "@/lib/companyFilters";
import { ENTRY_PROSPECTING } from "@/lib/followUp";

/**
 * Journée de prospection préparée toute seule, une fois par jour ouvré et par personne, au premier passage sur le CRM :
 * 1. ce qui est déjà dû passe d'abord (rappels promis, réponses, relances, appels à retenter) ;
 * 2. la capacité du jour (réglée dans Gestion › Ma journée) est ajustée au temps libre de l'agenda (démos, rendez-vous Google) ;
 * 3. les nouveaux prospects (les plus pertinents d'abord) remplissent ce qui reste.
 * Plus de bouton « Générer ma journée » : on arrive, c'est prêt.
 */

export type Capacity = { CALL: number; EMAIL: number; LINKEDIN: number; auto: boolean; dayStart: string; dayEnd: string };
export const DEFAULT_CAPACITY: Capacity = { CALL: 15, EMAIL: 20, LINKEDIN: 20, auto: true, dayStart: "09:00", dayEnd: "18:00" };
const CHANNELS: Channel[] = ["CALL", "EMAIL", "LINKEDIN"];
const capKey = (userId: string) => `capacity:${userId}`;
const planKey = (userId: string, day: string) => `dayPlan:${userId}:${day}`;
const HHMM = /^\d{2}:\d{2}$/;

const clampCount = (v: unknown, fallback: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(200, n)) : fallback;
};

export function normalizeCapacity(raw: Partial<Capacity> | null | undefined): Capacity {
  const r = raw ?? {};
  const dayStart = typeof r.dayStart === "string" && HHMM.test(r.dayStart) ? r.dayStart : DEFAULT_CAPACITY.dayStart;
  const dayEnd = typeof r.dayEnd === "string" && HHMM.test(r.dayEnd) && r.dayEnd > dayStart ? r.dayEnd : DEFAULT_CAPACITY.dayEnd;
  return {
    CALL: clampCount(r.CALL, DEFAULT_CAPACITY.CALL),
    EMAIL: clampCount(r.EMAIL, DEFAULT_CAPACITY.EMAIL),
    LINKEDIN: clampCount(r.LINKEDIN, DEFAULT_CAPACITY.LINKEDIN),
    auto: r.auto !== false,
    dayStart,
    dayEnd,
  };
}

export async function getCapacity(userId: string): Promise<Capacity> {
  const row = await prisma.setting.findUnique({ where: { key: capKey(userId) } });
  if (!row) return DEFAULT_CAPACITY;
  try {
    return normalizeCapacity(JSON.parse(row.value) as Partial<Capacity>);
  } catch {
    return DEFAULT_CAPACITY;
  }
}

export async function saveCapacity(userId: string, c: Partial<Capacity>) {
  const value = JSON.stringify(normalizeCapacity(c));
  await prisma.setting.upsert({ where: { key: capKey(userId) }, create: { key: capKey(userId), value }, update: { value } });
}

export type DayPlan = {
  day: string;
  /** Tâches déjà dues au moment de la préparation (relances, rappels, retards), par canal. */
  due: Record<Channel, number>;
  /** Nouveaux prospects ajoutés, par canal. */
  added: Record<Channel, number>;
  /** Part de la journée libre dans l'agenda (1 = journée vide). */
  freeRatio: number;
  busyMinutes: number;
  at: string;
  pending?: boolean;
};

export async function readDayPlan(userId: string, day = format(new Date(), "yyyy-MM-dd")): Promise<DayPlan | null> {
  const row = await prisma.setting.findUnique({ where: { key: planKey(userId, day) } });
  if (!row) return null;
  try {
    return JSON.parse(row.value) as DayPlan;
  } catch {
    return null;
  }
}

const atTime = (day: Date, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
};

/** Minutes occupées dans la plage de travail : l'agenda Google s'il est connecté (les démos du CRM y sont), sinon les rendez-vous du CRM. */
async function busyMinutes(userId: string, day: Date, cap: Capacity): Promise<number> {
  const from = atTime(day, cap.dayStart);
  const to = atTime(day, cap.dayEnd);
  let slots = await busySlots(userId, from, to);
  if (!slots.length) {
    const own = await prisma.calendarEntry.findMany({
      where: { ownerId: userId, status: "PLANNED", type: { in: ["DEMO", "VISIT", "OTHER"] }, date: { gte: from, lte: to } },
      select: { date: true, type: true },
    });
    slots = own.map((e) => ({ start: e.date, end: new Date(e.date.getTime() + (e.type === "DEMO" ? 45 : 30) * 60_000) }));
  }
  // Fusion des créneaux qui se chevauchent, limités à la plage de travail.
  const clipped = slots
    .map((s) => ({ start: Math.max(s.start.getTime(), from.getTime()), end: Math.min(s.end.getTime(), to.getTime()) }))
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  let total = 0;
  let curStart = -1;
  let curEnd = -1;
  for (const s of clipped) {
    if (s.start > curEnd) {
      if (curEnd > curStart) total += curEnd - curStart;
      curStart = s.start;
      curEnd = s.end;
    } else curEnd = Math.max(curEnd, s.end);
  }
  if (curEnd > curStart) total += curEnd - curStart;
  return Math.round(total / 60_000);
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
  const dow = now.getDay();
  if (dow === 0 || dow === 6) return null;
  const day = format(now, "yyyy-MM-dd");
  const existing = await readDayPlan(user.uid, day);
  if (existing && !(existing.pending && Date.now() - new Date(existing.at).getTime() > 120_000)) return existing;

  const cap = await getCapacity(user.uid);
  if (!cap.auto) return null;

  const lock: DayPlan = { day, due: { CALL: 0, EMAIL: 0, LINKEDIN: 0 }, added: { CALL: 0, EMAIL: 0, LINKEDIN: 0 }, freeRatio: 1, busyMinutes: 0, at: new Date().toISOString(), pending: true };
  try {
    if (existing) await prisma.setting.update({ where: { key: planKey(user.uid, day) }, data: { value: JSON.stringify(lock) } });
    else await prisma.setting.create({ data: { key: planKey(user.uid, day), value: JSON.stringify(lock) } });
  } catch {
    // Une autre page prépare déjà la journée.
    return readDayPlan(user.uid, day);
  }

  try {
    const workMinutes = Math.max(60, (atTime(now, cap.dayEnd).getTime() - atTime(now, cap.dayStart).getTime()) / 60_000);
    const busy = await busyMinutes(user.uid, now, cap);
    const ratio = Math.max(0, Math.min(1, (workMinutes - busy) / workMinutes));
    const freeRatio = ratio < 0.15 ? 0 : Math.round(ratio * 100) / 100;
    const due = await dueByChannel(user.uid, now);
    const date = startOfDay(now);
    date.setHours(9, 0, 0, 0);
    const added: Record<Channel, number> = { CALL: 0, EMAIL: 0, LINKEDIN: 0 };
    for (const c of CHANNELS) {
      const want = Math.max(0, Math.round(cap[c] * freeRatio) - due[c]);
      added[c] = want ? await enqueueCandidates(c, user.uid, want, date) : 0;
    }
    const plan: DayPlan = { day, due, added, freeRatio, busyMinutes: busy, at: new Date().toISOString() };
    await prisma.setting.update({ where: { key: planKey(user.uid, day) }, data: { value: JSON.stringify(plan) } });
    return plan;
  } catch (e) {
    console.error("[dayPlan]", (e as Error).message);
    await prisma.setting.delete({ where: { key: planKey(user.uid, day) } }).catch(() => {});
    return null;
  }
}

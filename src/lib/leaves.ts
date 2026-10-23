import { addDays, format } from "date-fns";
import { prisma } from "@/lib/prisma";
import { isOffDay, workday } from "@/lib/dates";

/**
 * Congés et indisponibilités (table Leave) :
 * - journée entière (sans heures) : jour non travaillé, ni journée préparée ni prospection ; les tâches de prospection passent au jour travaillé suivant ;
 * - plage horaire (fromTime–toTime) : le jour reste travaillé, seule la plage est retirée du temps de prospection (comme une démo) ;
 * - « chaque semaine » : se répète le même jour de la semaine que « start », jusqu'à « end ».
 */
export type LeaveLike = { start: string; end: string; fromTime: string | null; toTime: string | null; weekly: boolean };

const PROSPECTING = ["CALL", "EMAIL", "LINKEDIN", "FOLLOW_UP", "WHATSAPP"] as const;
const key = (d: Date) => format(d, "yyyy-MM-dd");
/** Date de fin d'une indisponibilité hebdomadaire sans fin choisie. */
export const NO_END = "9999-12-31";

/** Cette indisponibilité tombe-t-elle ce jour-là ? */
export function leaveMatches(l: LeaveLike, day: Date) {
  const k = key(day);
  if (l.start > k || l.end < k) return false;
  return !l.weekly || new Date(`${l.start}T12:00`).getDay() === day.getDay();
}
export const isFullDay = (l: LeaveLike) => !l.fromTime || !l.toTime;

async function leavesOn(userId: string, day: Date) {
  const rows = await prisma.leave.findMany({ where: { userId, start: { lte: key(day) }, end: { gte: key(day) } }, orderBy: { start: "asc" } });
  return rows.filter((l) => leaveMatches(l, day));
}

/** Journée non travaillée de cette personne ce jour-là (congé ou indisponibilité d'une journée entière), ou null. */
export const leaveOn = async (userId: string, day: Date) => (await leavesOn(userId, day)).find(isFullDay) ?? null;

/** Plages horaires indisponibles de cette personne ce jour-là (à retirer du temps de prospection). */
export async function unavailableSlots(userId: string, day: Date): Promise<{ start: Date; end: Date; note: string | null }[]> {
  const at = (hm: string) => new Date(`${key(day)}T${hm}:00`);
  return (await leavesOn(userId, day)).filter((l) => !isFullDay(l)).map((l) => ({ start: at(l.fromTime!), end: at(l.toTime!), note: l.note }));
}

/** Premier jour travaillé de cette personne à partir de `from` (inclus) : ni week-end, ni férié, ni journée non travaillée. */
export async function nextWorkingDay(userId: string, from: Date) {
  const leaves = (await prisma.leave.findMany({ where: { userId, end: { gte: key(from) } } })).filter(isFullDay);
  let d = workday(from);
  for (let i = 0; i < 370 && leaves.some((l) => leaveMatches(l, d)); i++) d = workday(addDays(d, 1));
  return d;
}

/** Premier jour ouvré après un congé (9 h). */
export const backFrom = (end: string) => workday(addDays(new Date(`${end}T09:00`), 1));

/**
 * Les tâches de prospection prévues pendant une journée non travaillée passent au jour travaillé suivant (90 jours à l'avance au plus pour
 * une indisponibilité hebdomadaire ; le rattrapage du matin fait le reste). Les rendez-vous (démo, visite) ne bougent pas : ils engagent
 * quelqu'un d'autre, à décaler à la main. Une plage horaire ne déplace rien.
 */
export async function rescheduleForLeave(leave: { userId: string } & LeaveLike, now = new Date()) {
  if (!isFullDay(leave)) return 0;
  const first = leave.start > key(now) ? new Date(`${leave.start}T00:00`) : new Date(`${key(now)}T00:00`);
  const last = addDays(new Date(`${key(now)}T00:00`), 90);
  let moved = 0;
  for (let d = first; key(d) <= leave.end && d <= last; d = addDays(d, 1)) {
    if (!leaveMatches(leave, d) || isOffDay(d)) continue;
    const back = await nextWorkingDay(leave.userId, addDays(d, 1));
    back.setHours(9, 0, 0, 0);
    const { count } = await prisma.calendarEntry.updateMany({
      where: { ownerId: leave.userId, status: "PLANNED", type: { in: [...PROSPECTING] }, date: { gte: d, lt: addDays(d, 1) } },
      data: { date: back },
    });
    moved += count;
  }
  return moved;
}

/**
 * Chaque matin : pour les personnes qui ne travaillent pas aujourd'hui, ce qui a été planifié depuis pour ce jour passe à leur retour.
 * ponytail: rattrapage quotidien plutôt qu'un contrôle à chaque création de tâche ; suffit tant que personne ne travaille pendant ses congés.
 */
export async function sweepLeaves(now = new Date()) {
  const current = (await prisma.leave.findMany({ where: { start: { lte: key(now) }, end: { gte: key(now) } } })).filter((l) => isFullDay(l) && leaveMatches(l, now));
  let moved = 0;
  const today = { start: key(now), end: key(now), fromTime: null, toTime: null, weekly: false };
  for (const l of current) moved += await rescheduleForLeave({ userId: l.userId, ...today }, now);
  return { onLeave: new Set(current.map((l) => l.userId)).size, moved };
}

import { addDays, format } from "date-fns";
import { prisma } from "@/lib/prisma";
import { workday } from "@/lib/dates";

const PROSPECTING = ["CALL", "EMAIL", "LINKEDIN", "FOLLOW_UP"] as const;
const key = (d: Date) => format(d, "yyyy-MM-dd");

/** Congé en cours pour cette personne ce jour-là (ou null). */
export const leaveOn = (userId: string, day: Date) =>
  prisma.leave.findFirst({ where: { userId, start: { lte: key(day) }, end: { gte: key(day) } } });

/** Premier jour ouvré après un congé (9 h). */
export const backFrom = (end: string) => workday(addDays(new Date(`${end}T09:00`), 1));

/**
 * Les tâches de prospection d'une personne prévues pendant son congé passent à son retour.
 * Les rendez-vous (démo, visite) ne bougent pas : ils engagent quelqu'un d'autre, à décaler à la main.
 */
export async function rescheduleForLeave(leave: { userId: string; start: string; end: string }) {
  const back = backFrom(leave.end);
  const { count } = await prisma.calendarEntry.updateMany({
    where: { ownerId: leave.userId, status: "PLANNED", type: { in: [...PROSPECTING] }, date: { gte: new Date(`${leave.start}T00:00`), lt: back } },
    data: { date: back },
  });
  return count;
}

/**
 * Chaque matin : pour les personnes en congé aujourd'hui, ce qui a été planifié depuis pendant leur absence passe aussi à leur retour.
 * ponytail: rattrapage quotidien plutôt qu'un contrôle à chaque création de tâche ; suffit tant que personne ne travaille pendant ses congés.
 */
export async function sweepLeaves(now = new Date()) {
  const current = await prisma.leave.findMany({ where: { start: { lte: key(now) }, end: { gte: key(now) } } });
  let moved = 0;
  for (const l of current) moved += await rescheduleForLeave({ ...l, start: key(now) });
  return { onLeave: current.length, moved };
}

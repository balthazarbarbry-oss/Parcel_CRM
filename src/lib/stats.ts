import { format, startOfDay, subDays } from "date-fns";
import { isOffDay } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

/**
 * Le côté « jeu » de la journée : actions faites, points, série de jours d'affilée.
 * Points : appel 3, mail ou message 1, démo décrochée 10. La série compte les jours ouvrés consécutifs avec au moins une action
 * (le week-end ne la casse pas ; aujourd'hui compte dès la première action).
 */
export const POINTS = { CALL: 3, EMAIL: 1, FOLLOW_UP: 1, LINKEDIN: 1, DEMO: 10 } as const;

export type DayStats = { actions: number; calls: number; messages: number; demos: number; points: number; streak: number };

export async function dayStats(userId: string, now = new Date()): Promise<DayStats> {
  const today = startOfDay(now);
  const since = subDays(today, 60);
  const [doneToday, demosToday, history] = await Promise.all([
    prisma.calendarEntry.groupBy({
      by: ["type"],
      _count: true,
      where: { ownerId: userId, status: "DONE", completedAt: { gte: today }, type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] } },
    }),
    prisma.calendarEntry.count({ where: { ownerId: userId, type: "DEMO", createdAt: { gte: today }, status: { not: "CANCELLED" } } }),
    prisma.calendarEntry.findMany({
      where: { ownerId: userId, status: "DONE", completedAt: { gte: since, lt: today }, type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] } },
      select: { completedAt: true },
    }),
  ]);
  const n = (t: string) => doneToday.find((g) => g.type === t)?._count ?? 0;
  const calls = n("CALL");
  const messages = n("EMAIL") + n("FOLLOW_UP") + n("LINKEDIN");
  const points = calls * POINTS.CALL + messages * POINTS.EMAIL + demosToday * POINTS.DEMO;

  const active = new Set(history.map((h) => (h.completedAt ? format(h.completedAt, "yyyy-MM-dd") : "")));
  let streak = calls + messages > 0 ? 1 : 0;
  for (let d = subDays(today, 1); d >= since; d = subDays(d, 1)) {
    if (isOffDay(d)) continue;
    if (!active.has(format(d, "yyyy-MM-dd"))) break;
    streak++;
  }
  return { actions: calls + messages, calls, messages, demos: demosToday, points, streak };
}

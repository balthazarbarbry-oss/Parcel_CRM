import { endOfMonth, endOfWeek, startOfMonth, startOfWeek } from "date-fns";
import { prisma } from "@/lib/prisma";
import { pipelineStatusLabels, pipelineStatusOrder } from "@/lib/labels";
import type { GoalPeriod, PipelineStatus, Volet } from "@/generated/prisma";

export const baseMetrics: Record<string, string> = {
  CALLS_DONE: "Appels réalisés",
  EMAILS_SENT: "Emails envoyés",
  COMPANIES_ADDED: "Entreprises ajoutées",
  ACTIONS_DONE: "Actions de prospection faites",
};

export function metricOptions() {
  const statuses = pipelineStatusOrder.map((s) => ({
    value: `STATUS:${s}`,
    label: `Passages en « ${pipelineStatusLabels[s]} »`,
  }));
  return [
    ...Object.entries(baseMetrics).map(([value, label]) => ({ value, label })),
    ...statuses,
  ];
}

export function metricLabel(metric: string) {
  if (metric in baseMetrics) return baseMetrics[metric];
  if (metric.startsWith("STATUS:")) {
    const s = metric.slice(7) as PipelineStatus;
    return `Passages en « ${pipelineStatusLabels[s] ?? s} »`;
  }
  return metric;
}

export function periodRange(period: GoalPeriod, anchor: Date) {
  return period === "WEEK"
    ? { start: startOfWeek(anchor, { weekStartsOn: 1 }), end: endOfWeek(anchor, { weekStartsOn: 1 }) }
    : { start: startOfMonth(anchor), end: endOfMonth(anchor) };
}

export async function metricValue(metric: string, start: Date, end: Date): Promise<number> {
  const range = { gte: start, lte: end };
  switch (metric) {
    case "CALLS_DONE":
      return prisma.calendarEntry.count({ where: { type: { in: ["CALL", "DEMO"] }, status: "DONE", date: range } });
    case "ACTIONS_DONE":
      return prisma.calendarEntry.count({ where: { status: "DONE", date: range } });
    case "EMAILS_SENT":
      return prisma.interaction.count({ where: { type: "EMAIL", date: range } });
    case "COMPANIES_ADDED":
      return prisma.company.count({ where: { createdAt: range } });
    default:
      if (metric.startsWith("STATUS:")) {
        return prisma.statusChange.count({
          where: { status: metric.slice(7) as PipelineStatus, createdAt: range },
        });
      }
      return 0;
  }
}

export async function goalsWithProgress(period: GoalPeriod, anchor: Date, volet?: Volet) {
  const { start, end } = periodRange(period, anchor);
  const goals = await prisma.goal.findMany({
    where: { period, ...(volet ? { volet } : {}) },
    orderBy: { createdAt: "asc" },
  });
  const withValue = await Promise.all(
    goals.map(async (g) => ({ ...g, value: await metricValue(g.metric, start, end) }))
  );
  return { start, end, goals: withValue };
}

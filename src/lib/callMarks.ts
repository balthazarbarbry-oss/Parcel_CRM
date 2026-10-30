import { startOfDay, subDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { UNREACHED_CALL_OUTCOMES } from "@/lib/outcomes";

export type CallTone = "red" | "orange" | "green";
type Call = { companyId: string | null; completedAt: Date | null; outcome: string | null };

/** Appels terminés de ces entreprises depuis 3 jours. */
export async function recentCalls(companyIds: string[], now = new Date()): Promise<Call[]> {
  if (!companyIds.length) return [];
  return prisma.calendarEntry.findMany({
    where: { companyId: { in: companyIds }, type: "CALL", status: "DONE", completedAt: { gte: subDays(startOfDay(now), 3) } },
    select: { companyId: true, completedAt: true, outcome: true },
  });
}

/**
 * Faut-il rappeler cette entreprise ? Rouge : appelée aujourd'hui (avec ou sans réponse) ou eue au téléphone ces 3 derniers jours ;
 * orange : appel sans réponse hier ou avant-hier ; vert : sinon.
 */
export function callTone(calls: Call[], companyId: string, now = new Date()): CallTone {
  const today = startOfDay(now);
  const mine = calls.filter((c) => c.companyId === companyId);
  if (mine.some((c) => c.completedAt! >= today || !UNREACHED_CALL_OUTCOMES.includes(c.outcome ?? ""))) return "red";
  return mine.some((c) => c.completedAt! >= subDays(today, 2)) ? "orange" : "green";
}

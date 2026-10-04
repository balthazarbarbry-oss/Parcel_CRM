import { subBusinessDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { IN_PIPELINE } from "@/lib/companyFilters";

/** Un deal stagne quand rien ne s'est passé depuis ce nombre de jours ouvrés et qu'aucune tâche n'est prévue. */
export const STALE_DAYS = 7;
const DEAL_STAGES = ["DEMO_SCHEDULED", "PROPOSAL_TO_SEND", "NEGOTIATION_CALL"] as const;

/** Deals (démo et après, avant signature) d'une personne sans échange, sans changement d'étape et sans tâche prévue depuis STALE_DAYS. */
export async function staleDeals(ownerId: string) {
  const since = subBusinessDays(new Date(), STALE_DAYS);
  return prisma.company.findMany({
    where: {
      AND: [IN_PIPELINE],
      assignedToId: ownerId,
      status: { in: [...DEAL_STAGES] },
      calendarEntries: { none: { status: "PLANNED" } },
      interactions: { none: { date: { gte: since } } },
      statusChanges: { none: { createdAt: { gte: since } } },
    },
    orderBy: { updatedAt: "asc" },
    take: 20,
    select: { id: true, name: true, status: true },
  });
}

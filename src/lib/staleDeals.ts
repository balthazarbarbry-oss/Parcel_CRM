import { subBusinessDays, subDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { IN_PIPELINE } from "@/lib/companyFilters";

/** Un deal stagne quand rien ne s'est passé depuis ce nombre de jours ouvrés et qu'aucune tâche n'est prévue. */
export const STALE_DAYS = 7;
/** « En test » est une étape flottante (plusieurs appels et mails à la demande) : on laisse plus de temps avant de parler de stagnation. */
export const TRIAL_STALE_DAYS = 14;
/** En test depuis ce nombre de jours : il faut trancher (attente de pilote, relance ou perdu). */
export const TRIAL_DECIDE_DAYS = 21;
const DEAL_STAGES = ["DEMO_SCHEDULED", "AWAITING_TEST", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION"] as const;

/** Jours ouvrés sans nouvelle avant l'alerte de stagnation, selon l'étape. */
export const staleDaysOf = (status: string) => (status === "TESTING" ? TRIAL_STALE_DAYS : STALE_DAYS);

/** Deals (démo et après, avant signature) d'une personne sans échange, sans changement d'étape et sans tâche prévue depuis le délai de leur étape. */
export async function staleDeals(ownerId: string) {
  const quiet = (days: number) => {
    const since = subBusinessDays(new Date(), days);
    return {
      calendarEntries: { none: { status: "PLANNED" as const } },
      interactions: { none: { date: { gte: since } } },
      statusChanges: { none: { createdAt: { gte: since } } },
    };
  };
  return prisma.company.findMany({
    where: {
      AND: [IN_PIPELINE],
      assignedToId: ownerId,
      OR: [{ status: { in: [...DEAL_STAGES] }, ...quiet(STALE_DAYS) }, { status: "TESTING", ...quiet(TRIAL_STALE_DAYS) }],
    },
    orderBy: { updatedAt: "asc" },
    take: 20,
    select: { id: true, name: true, status: true },
  });
}

/** Essais qui durent : en test depuis plus de TRIAL_DECIDE_DAYS jours (sans être repassés en test depuis). Avec la date d'entrée en test. */
export async function trialsToDecide(ownerId: string) {
  const since = subDays(new Date(), TRIAL_DECIDE_DAYS);
  const rows = await prisma.company.findMany({
    where: {
      AND: [IN_PIPELINE],
      assignedToId: ownerId,
      status: "TESTING",
      statusChanges: { some: { status: "TESTING", createdAt: { lt: since } }, none: { status: "TESTING", createdAt: { gte: since } } },
    },
    orderBy: { updatedAt: "asc" },
    take: 20,
    select: { id: true, name: true, status: true, statusChanges: { where: { status: "TESTING" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.name, status: r.status, since: r.statusChanges[0].createdAt }));
}

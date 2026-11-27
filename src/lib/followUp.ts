import type { PipelineStatus, Prisma } from "@/generated/prisma";

/**
 * Clients à SUIVRE : de « Call de démo planifié » jusqu'au déploiement. Ils ne sont plus des prospects : leurs tâches quittent
 * « Prospecter » et vivent dans la page « Suivre ».
 */
export const FOLLOW_STATUSES: PipelineStatus[] = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT", "STANDBY", "DORMANT"];

export const isFollowStatus = (status: PipelineStatus) => FOLLOW_STATUSES.includes(status);

/** Tâches de prospection : celles d'entreprises pas encore en suivi (et les tâches sans entreprise, qui n'en font jamais partie). */
export const ENTRY_PROSPECTING: Prisma.CalendarEntryWhereInput = {
  OR: [{ companyId: null }, { company: { is: { status: { notIn: FOLLOW_STATUSES } } } }],
};

/** Tâches des clients en suivi. */
export const ENTRY_FOLLOW: Prisma.CalendarEntryWhereInput = { company: { is: { status: { in: FOLLOW_STATUSES } } } };

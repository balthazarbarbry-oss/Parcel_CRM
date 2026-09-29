import { endOfDay } from "date-fns";
import { Prisma } from "@/generated/prisma";
import type { PipelineStatus } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

/** Statuts d'une entreprise en cours de prospection : c'est là que le statut se calcule automatiquement. */
export const PROSPECTING_STATUSES: PipelineStatus[] = ["TO_CONTACT", "TO_CALL"];

/** Ce qui compte comme une action de prospection (les démos, visites… n'en font pas partie). */
const PROSPECTING_TYPES = Prisma.sql`('CALL', 'EMAIL', 'LINKEDIN', 'FOLLOW_UP')`;

let lastGlobalRun = 0;

/**
 * Tient à jour les statuts de la phase de prospection, sans jamais toucher aux autres statuts ni à la date de mise à jour :
 * - une entreprise « À contacter » qui a un numéro de téléphone passe en « À appeler » ;
 * - une entreprise déjà contactée, sans réponse et sans action à faire aujourd'hui (les prochaines relances sont dans le futur)
 *   passe en « En attente » ;
 * - dès qu'une relance est due (aujourd'hui ou en retard), « En attente » redevient « À appeler » (« À contacter » sans téléphone).
 * Le calcul est idempotent : on peut le relancer autant de fois que nécessaire. Les changements automatiques ne créent pas
 * d'historique de statut (ils n'entrent donc pas dans les objectifs « Passages en… »).
 */
export async function syncProspectingStatuses(opts: { companyId?: string; force?: boolean } = {}) {
  const now = Date.now();
  if (!opts.companyId && !opts.force && now - lastGlobalRun < 20_000) return;
  if (!opts.companyId) lastGlobalRun = now;

  // Les dates du calendrier sont stockées en UTC sans fuseau : on compare avec la même représentation.
  const endToday = Prisma.sql`${endOfDay(new Date()).toISOString()}::timestamp`;
  const scope = opts.companyId ? Prisma.sql`AND c."id" = ${opts.companyId}` : Prisma.empty;

  const hasPhone = Prisma.sql`EXISTS (
    SELECT 1 FROM "Contact" k
    WHERE k."companyId" = c."id" AND (COALESCE(BTRIM(k."phone"), '') <> '' OR COALESCE(BTRIM(k."phone2"), '') <> '')
  )`;
  const plannedDue = Prisma.sql`EXISTS (
    SELECT 1 FROM "CalendarEntry" e
    WHERE e."companyId" = c."id" AND e."status" = 'PLANNED' AND e."type" IN ${PROSPECTING_TYPES} AND e."date" <= ${endToday}
  )`;
  const plannedLater = Prisma.sql`EXISTS (
    SELECT 1 FROM "CalendarEntry" e
    WHERE e."companyId" = c."id" AND e."status" = 'PLANNED' AND e."type" IN ${PROSPECTING_TYPES} AND e."date" > ${endToday}
  )`;
  const alreadyContacted = Prisma.sql`EXISTS (
    SELECT 1 FROM "CalendarEntry" e
    WHERE e."companyId" = c."id" AND e."status" = 'DONE' AND e."type" IN ${PROSPECTING_TYPES}
  )`;

  try {
    await prisma.$executeRaw`UPDATE "Company" c SET "status" = 'TO_CALL' WHERE c."status" = 'TO_CONTACT' AND ${hasPhone} ${scope}`;
    await prisma.$executeRaw`UPDATE "Company" c SET "status" = 'TO_CALL' WHERE c."status" = 'ON_HOLD' AND ${plannedDue} AND ${hasPhone} ${scope}`;
    await prisma.$executeRaw`UPDATE "Company" c SET "status" = 'TO_CONTACT' WHERE c."status" = 'ON_HOLD' AND ${plannedDue} ${scope}`;
    await prisma.$executeRaw`UPDATE "Company" c SET "status" = 'ON_HOLD'
      WHERE c."status" IN ('TO_CONTACT', 'TO_CALL') AND ${plannedLater} AND NOT ${plannedDue} AND ${alreadyContacted} ${scope}`;
  } catch (error) {
    // Ne jamais casser une page à cause de cette mise à jour automatique : elle sera retentée au prochain chargement.
    console.error("Synchronisation des statuts de prospection impossible", error);
  }
}

import { endOfDay } from "date-fns";
import type { PipelineStatus } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

/** Statuts d'une entreprise en cours de prospection : c'est là que le statut se calcule automatiquement. */
export const PROSPECTING_STATUSES: PipelineStatus[] = ["TO_CONTACT", "TO_CALL"];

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

  // Requêtes SQL fixes, paramétrées (aucune valeur n'est collée dans le texte) : $1 = fin de journée, $2 = entreprise visée (ou NULL pour toutes).
  // Les dates du calendrier sont stockées en UTC sans fuseau : on compare avec la même représentation.
  const end = endOfDay(new Date()).toISOString();
  const scope = `AND ($2::text IS NULL OR c."id" = $2)`;
  const types = `('CALL', 'EMAIL', 'LINKEDIN', 'FOLLOW_UP')`;
  const planned = (cmp: "<=" | ">") =>
    `EXISTS (SELECT 1 FROM "CalendarEntry" e WHERE e."companyId" = c."id" AND e."status" = 'PLANNED' AND e."type" IN ${types} AND e."date" ${cmp} $1::timestamp)`;
  const hasPhone = `EXISTS (
    SELECT 1 FROM "Contact" k
    WHERE k."companyId" = c."id" AND (COALESCE(BTRIM(k."phone"), '') <> '' OR COALESCE(BTRIM(k."phone2"), '') <> '')
  )`;
  const alreadyContacted = `EXISTS (SELECT 1 FROM "CalendarEntry" e WHERE e."companyId" = c."id" AND e."status" = 'DONE' AND e."type" IN ${types})`;
  const run = (sql: string) => prisma.$executeRawUnsafe(sql, end, opts.companyId ?? null);

  try {
    await run(`UPDATE "Company" c SET "status" = 'TO_CALL' WHERE c."status" = 'TO_CONTACT' AND $1::timestamp IS NOT NULL AND ${hasPhone} ${scope}`);
    await run(`UPDATE "Company" c SET "status" = 'TO_CALL' WHERE c."status" = 'ON_HOLD' AND ${planned("<=")} AND ${hasPhone} ${scope}`);
    await run(`UPDATE "Company" c SET "status" = 'TO_CONTACT' WHERE c."status" = 'ON_HOLD' AND ${planned("<=")} ${scope}`);
    await run(
      `UPDATE "Company" c SET "status" = 'ON_HOLD' WHERE c."status" IN ('TO_CONTACT', 'TO_CALL') AND ${planned(">")} AND NOT ${planned("<=")} AND ${alreadyContacted} ${scope}`
    );
  } catch (error) {
    // Ne jamais casser une page à cause de cette mise à jour automatique : elle sera retentée au prochain chargement.
    console.error("Synchronisation des statuts de prospection impossible", error);
  }
}

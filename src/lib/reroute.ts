import { endOfDay } from "date-fns";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { HAS_EMAIL, HAS_PHONE } from "@/lib/companyFilters";
import { ENTRY_PROSPECTING } from "@/lib/followUp";
import { REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import { tierFor } from "@/lib/tierRules";
import { isSnoozed } from "@/lib/salesCycle";
import { PROSPECTING_TYPES, SEQUENCE_STATUSES, resumeLanes, settleSchema } from "@/lib/cycleEngine";

/**
 * Jamais une fiche dans « Appels » sans numéro, ni dans « Mails » sans adresse : une étape devenue impossible sur son canal (numéro invalide,
 * contact retiré, tâche posée à la main ou avant le schéma) est annulée. S'il ne reste rien de prévu, les autres canaux joignables prennent
 * le relais (reprise du schéma), sinon c'est la fin du schéma (pause puis nouveau J0). Les réponses de prospects ne bougent jamais.
 * `scope` : limite le passage (la file affichée) ; sans scope, toutes les tâches prévues.
 */
export async function rerouteUnreachable(scope: Prisma.CalendarEntryWhereInput = {}) {
  const entries = await prisma.calendarEntry.findMany({
    where: {
      ...scope,
      status: "PLANNED",
      companyId: { not: null },
      AND: [
        ENTRY_PROSPECTING,
        // Une note vide n'est pas une réponse (en SQL, NOT LIKE écarterait aussi les notes vides).
        { OR: [{ notes: null }, { NOT: { notes: { startsWith: REPLY_NOTE_PREFIX } } }] },
        { OR: [{ type: "CALL", company: { is: { NOT: HAS_PHONE } } }, { type: { in: ["EMAIL", "FOLLOW_UP"] }, company: { is: { NOT: HAS_EMAIL } } }] },
      ],
    },
    select: { id: true, companyId: true, ownerId: true, volet: true },
  });
  if (!entries.length) return 0;
  // Chaque changement est noté dans l'historique des modifications (journal automatique des tâches).
  await prisma.calendarEntry.updateMany({ where: { id: { in: entries.map((e) => e.id) } }, data: { status: "CANCELLED" } });
  const byCompany = new Map(entries.map((e) => [e.companyId!, e]));
  for (const [companyId, e] of byCompany) {
    if (await prisma.calendarEntry.count({ where: { companyId, status: "PLANNED", type: { in: PROSPECTING_TYPES } } })) continue;
    const company = await prisma.company.findUnique({ where: { id: companyId }, include: { contacts: true } });
    if (!company || company.relevance === null || company.relevance === "LOW" || tierFor(company) === "C" || !SEQUENCE_STATUSES.includes(company.status) || isSnoozed(company.snoozedUntil)) continue;
    const base = { companyId, ownerId: e.ownerId, volet: e.volet };
    if (!(await resumeLanes(company, base)).length) await settleSchema(companyId, { ownerId: e.ownerId, volet: e.volet });
  }
  return entries.length;
}

/** Même règle, pour la file d'aujourd'hui d'une personne (à l'ouverture du cockpit et des Listes). */
export const rerouteDueFor = (where: Prisma.CalendarEntryWhereInput, upTo = new Date()) => rerouteUnreachable({ ...where, date: { lte: endOfDay(upTo) } });

import { endOfDay } from "date-fns";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { HAS_EMAIL, HAS_PHONE } from "@/lib/companyFilters";
import { ENTRY_PROSPECTING } from "@/lib/followUp";
import { eligibleFor, pickForChannel } from "@/lib/contactPlan";
import { REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import { mailFollowUp, reachableFrom, stageDef, stageIndex, stageOfEntry } from "@/lib/salesCycle";

/**
 * Jamais une fiche dans « Appels » sans numéro, ni dans « Mails » sans adresse : une tâche de prospection devenue impossible sur son canal
 * (numéro invalide, contact retiré, tâche posée à la main ou avant le cycle) passe à l'étape faisable suivante du cycle sur l'autre canal
 * (Cold call sans numéro → Mail 1, Mail 2 sans adresse → Cold call… ) ; une entreprise joignable nulle part sort de la file.
 * Les réponses de prospects ne bougent jamais. `scope` : limite le passage (la file affichée) ; sans scope, toutes les tâches prévues.
 * ponytail: joignabilité d'après les contacts seulement (pas les niveaux A/B/C, que refreshTiers applique déjà).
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
    select: { id: true, type: true, followUpNumber: true, cycleStage: true, companyId: true, company: { select: { contacts: true } } },
  });
  let moved = 0;
  for (const e of entries) {
    const contacts = e.company?.contacts ?? [];
    const can = { CALL: contacts.some((c) => eligibleFor(c, "CALL")), EMAIL: contacts.some((c) => eligibleFor(c, "EMAIL")) };
    const stage = stageOfEntry(e);
    const target = stage ? reachableFrom(stageIndex(stage), can) : null;
    // Chaque changement est noté dans l'historique des modifications (journal automatique des tâches).
    if (!target) await prisma.calendarEntry.update({ where: { id: e.id }, data: { status: "CANCELLED" } });
    else {
      const channel = stageDef(target).channel;
      await prisma.calendarEntry.update({
        where: { id: e.id },
        data: { type: channel, cycleStage: target, followUpNumber: channel === "EMAIL" ? mailFollowUp(target) : 0, contactId: pickForChannel(contacts, channel)?.id ?? null },
      });
    }
    moved++;
  }
  return moved;
}

/** Même règle, pour la file d'aujourd'hui d'une personne (à l'ouverture du cockpit et des Listes). */
export const rerouteDueFor = (where: Prisma.CalendarEntryWhereInput, upTo = new Date()) => rerouteUnreachable({ ...where, date: { lte: endOfDay(upTo) } });

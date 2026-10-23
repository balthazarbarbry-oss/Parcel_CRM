import { endOfDay } from "date-fns";
import { addWorkdays, workday } from "@/lib/dates";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { HAS_EMAIL, HAS_PHONE } from "@/lib/companyFilters";
import { ENTRY_PROSPECTING } from "@/lib/followUp";
import { DOCS_NOTE, REPLY_NOTE_PREFIX, WANTS_MAIL_NOTE } from "@/lib/outcomes";
import { isMobileNumber } from "@/lib/contactPlan";
import { tierFor } from "@/lib/tierRules";
import { isSnoozed } from "@/lib/salesCycle";
import { PROSPECTING_TYPES, SEQUENCE_STATUSES, messagedToday, resumeLanes, settleSchema } from "@/lib/cycleEngine";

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
        { OR: [{ type: "CALL", company: { is: { NOT: HAS_PHONE } } }, { type: { in: ["EMAIL", "FOLLOW_UP"] }, company: { is: { NOT: HAS_EMAIL } } }, { type: "WHATSAPP" }] },
      ],
    },
    select: { id: true, companyId: true, ownerId: true, volet: true, type: true, company: { select: { tier: true, contacts: { select: { phone: true, phone2: true } } } } },
  });
  // WhatsApp : seulement vers un portable (06 / 07), et pour une fiche A ; sinon l'étape tombe.
  const unreachable = entries.filter(
    (e) => e.type !== "WHATSAPP" || e.company?.tier !== "A" || !e.company.contacts.some((c) => isMobileNumber(c.phone) || isMobileNumber(c.phone2))
  );
  entries.splice(0, entries.length, ...unreachable);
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

/** Tâches de message que le cycle propose (pas une réponse au prospect ni un mail qu'il a demandé, qui partent quand même). */
const MESSAGE_TYPES = { EMAIL: "EMAIL", FOLLOW_UP: "EMAIL", LINKEDIN: "LINKEDIN", WHATSAPP: "WHATSAPP" } as const;
const NOT_REQUESTED: Prisma.CalendarEntryWhereInput = {
  OR: [
    { notes: null },
    { AND: [{ NOT: { notes: { startsWith: REPLY_NOTE_PREFIX } } }, { NOT: { notes: { startsWith: WANTS_MAIL_NOTE } } }, { NOT: { notes: DOCS_NOTE } }] },
  ],
};

/**
 * Jamais deux messages le même jour à la même personne sur un canal : un mail (ou un message LinkedIn, WhatsApp) prévu aujourd'hui pour
 * un contact qui en a déjà reçu un aujourd'hui passe au prochain jour ouvré (le cycle n'est jamais avancé, seulement reporté).
 */
export async function deferSameDay(scope: Prisma.CalendarEntryWhereInput = {}, now = new Date()) {
  const due = await prisma.calendarEntry.findMany({
    where: { ...scope, status: "PLANNED", companyId: { not: null }, date: { lte: endOfDay(now) }, type: { in: Object.keys(MESSAGE_TYPES) as (keyof typeof MESSAGE_TYPES)[] }, AND: [ENTRY_PROSPECTING, NOT_REQUESTED] },
    select: { id: true, companyId: true, contactId: true, type: true },
  });
  if (!due.length) return 0;
  const sent = await messagedToday([...new Set(due.map((e) => e.companyId!))], now);
  const ids = due.filter((e) => sent.has(`${e.contactId ?? ""}:${MESSAGE_TYPES[e.type as keyof typeof MESSAGE_TYPES]}`)).map((e) => e.id);
  if (!ids.length) return 0;
  const next = workday(addWorkdays(now, 1));
  next.setHours(9, 0, 0, 0);
  return (await prisma.calendarEntry.updateMany({ where: { id: { in: ids } }, data: { date: next } })).count;
}

/**
 * Même règle, pour la file d'aujourd'hui d'une personne (à l'ouverture du cockpit et des Listes) : étapes impossibles retirées, puis messages
 * déjà envoyés aujourd'hui à la même personne reportés à demain.
 */
export async function rerouteDueFor(where: Prisma.CalendarEntryWhereInput, upTo = new Date()) {
  const n = await rerouteUnreachable({ ...where, date: { lte: endOfDay(upTo) } });
  await deferSameDay(where);
  return n;
}

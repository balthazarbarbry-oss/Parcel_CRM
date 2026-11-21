import { endOfDay } from "date-fns";
import { addWorkdays, workday } from "@/lib/dates";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { HAS_EMAIL, HAS_PHONE } from "@/lib/companyFilters";
import { ENTRY_PROSPECTING } from "@/lib/followUp";
import { DOCS_NOTE, LINKEDIN_REQUEST_NOTE, REPLY_NOTE_PREFIX, WANTS_MAIL_NOTE } from "@/lib/outcomes";
import { isMobileNumber } from "@/lib/contactPlan";
import { isCycleStage, isSnoozed, stageDay } from "@/lib/salesCycle";
import { loadCycleDays } from "@/lib/cycleDays";
import { tierFor } from "@/lib/tierRules";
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
    select: { id: true, companyId: true, ownerId: true, volet: true, type: true, company: { select: { contacts: { select: { phone: true, phone2: true } } } } },
  });
  // WhatsApp : seulement vers un portable (06 / 07) ; sinon l'étape tombe.
  const unreachable = entries.filter((e) => e.type !== "WHATSAPP" || !e.company?.contacts.some((c) => isMobileNumber(c.phone) || isMobileNumber(c.phone2)));
  entries.splice(0, entries.length, ...unreachable);
  if (!entries.length) return 0;
  // Chaque changement est noté dans l'historique des modifications (journal automatique des tâches).
  await prisma.calendarEntry.updateMany({ where: { id: { in: entries.map((e) => e.id) } }, data: { status: "CANCELLED" } });
  const byCompany = new Map(entries.map((e) => [e.companyId!, e]));
  for (const [companyId, e] of byCompany) {
    if (await prisma.calendarEntry.count({ where: { companyId, status: "PLANNED", type: { in: PROSPECTING_TYPES } } })) continue;
    const company = await prisma.company.findUnique({ where: { id: companyId }, include: { contacts: true } });
    if (!company || company.relevance === null || company.relevance === "LOW" || !SEQUENCE_STATUSES.includes(company.status) || isSnoozed(company.snoozedUntil)) continue;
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
 * Cohérence entre les canaux, pour une même personne (le cycle n'est jamais avancé, seulement reporté au prochain jour ouvré) :
 * - jamais deux messages écrits le même jour (mail, message LinkedIn, WhatsApp, tous canaux confondus) : celui qui reste attend le
 *   lendemain. La demande de connexion LinkedIn ne compte pas (elle part avec le premier mail) ; un message LinkedIn attend tout de même
 *   le lendemain d'une demande ;
 * - le mail ouvre toujours : tant que son premier mail (Mail 1) n'est pas parti, rien ne lui arrive sur les autres canaux (appel,
 *   LinkedIn, WhatsApp) dont l'étape vient après le mail dans la cadence réglée (Gestion › Cycle de vente). Un appel suit donc un mail.
 */
export async function deferSameDay(scope: Prisma.CalendarEntryWhereInput = {}, now = new Date()) {
  const [due, others] = await Promise.all([
    prisma.calendarEntry.findMany({
      where: { ...scope, status: "PLANNED", companyId: { not: null }, date: { lte: endOfDay(now) }, type: { in: Object.keys(MESSAGE_TYPES) as (keyof typeof MESSAGE_TYPES)[] }, AND: [ENTRY_PROSPECTING, NOT_REQUESTED] },
      select: { id: true, companyId: true, contactId: true, type: true, cycleStage: true, notes: true },
    }),
    prisma.calendarEntry.findMany({
      where: { ...scope, status: "PLANNED", contactId: { not: null }, date: { lte: endOfDay(now) }, type: { in: ["CALL", "LINKEDIN", "WHATSAPP"] }, cycleStage: { not: null } },
      select: { id: true, contactId: true, cycleStage: true, company: { select: { tier: true, revenue: true } } },
    }),
  ]);
  const ids: string[] = [];
  if (due.length) {
    const sent = await messagedToday([...new Set(due.map((e) => e.companyId!))], now);
    const written = new Set([...sent].filter((k) => !k.endsWith(":LINKEDIN_REQUEST")).map((k) => k.split(":")[0]));
    const request = (e: (typeof due)[number]) => e.cycleStage === "LINKEDIN_1" || e.notes === LINKEDIN_REQUEST_NOTE;
    ids.push(
      ...due
        .filter((e) => !request(e) && (written.has(e.contactId ?? "") || (e.type === "LINKEDIN" && sent.has(`${e.contactId ?? ""}:LINKEDIN_REQUEST`))))
        .map((e) => e.id)
    );
  }
  if (others.length) {
    await loadCycleDays();
    const waiting = new Set(
      (
        await prisma.calendarEntry.findMany({
          where: { status: "PLANNED", cycleStage: "MAIL_1", contactId: { in: [...new Set(others.map((e) => e.contactId!))] } },
          select: { contactId: true },
        })
      ).map((e) => e.contactId)
    );
    const afterMail = (e: (typeof others)[number]) => {
      const tier = e.company ? tierFor(e.company) : null;
      return isCycleStage(e.cycleStage) && stageDay("MAIL_1", tier) < stageDay(e.cycleStage, tier);
    };
    ids.push(...others.filter((e) => waiting.has(e.contactId) && afterMail(e)).map((e) => e.id));
  }
  if (!ids.length) return 0;
  const next = workday(addWorkdays(now, 1));
  next.setHours(9, 0, 0, 0);
  return (await prisma.calendarEntry.updateMany({ where: { id: { in: [...new Set(ids)] } }, data: { date: next } })).count;
}

/**
 * File d'aujourd'hui d'une personne (à l'ouverture du cockpit et des Listes) : étapes impossibles retirées, puis cohérence entre les canaux
 * (un seul message écrit par jour et par personne, le premier mail avant tout le reste).
 */
export async function rerouteDueFor(where: Prisma.CalendarEntryWhereInput, upTo = new Date()) {
  const n = await rerouteUnreachable({ ...where, date: { lte: endOfDay(upTo) } });
  await deferSameDay(where);
  return n;
}

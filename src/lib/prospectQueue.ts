import { endOfDay, startOfDay } from "date-fns";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE, ENTRY_RATED } from "@/lib/companyFilters";
import { ENTRY_FOLLOW, ENTRY_PROSPECTING } from "@/lib/followUp";
import { CHANNEL_ENTRY_TYPES, LINKEDIN_REQUEST_NOTE, type Channel } from "@/lib/outcomes";
import { cockpitEntryWhere, type CockpitFilters } from "@/lib/cockpitFilters";
import { refreshTiers } from "@/lib/tier";
import { rerouteDueFor } from "@/lib/reroute";

/**
 * La file de Prospecter, définie une seule fois : la liste du cockpit, les compteurs de ses onglets et les barres « Avancement du jour »
 * de Ma journée en dérivent tous (même responsable, canal, Tier, plateforme, pertinence, échéance, statut, contact arrêté…).
 */

export const QUEUE_CHANNELS = ["CALL", "EMAIL", "LINKEDIN", "WHATSAPP"] as const;
export const NO_FILTERS: CockpitFilters = { cms: null, rel: [], tier: null };

/** File LinkedIn : jamais un contact arrêté sur LinkedIn (profil introuvable, pas intéressé, demande non acceptée en 2 semaines). */
export const notStopped = (channel: Channel): Prisma.CalendarEntryWhereInput =>
  channel === "LINKEDIN" ? { NOT: { contact: { is: { stoppedChannels: { has: "LINKEDIN" } } } } } : {};

/** Ma file : mes tâches et celles sans responsable ; un profil restreint, les siennes seulement. */
export const myQueueOwner = (userId: string, restricted: boolean): Prisma.CalendarEntryWhereInput =>
  restricted ? { ownerId: userId } : { OR: [{ ownerId: userId }, { ownerId: null }] };

/** Périmètre de la file, sans statut ni date : pipeline (pas « Peu »), page Prospecter ou Clients, fiches classées (sauf la tâche ouverte exprès), filtres choisis. */
export function queueScope(mode: "prospect" | "follow", filters: CockpitFilters, opts: { focus?: string; cms?: boolean } = {}): Prisma.CalendarEntryWhereInput[] {
  return [
    ENTRY_IN_PIPELINE,
    mode === "follow" ? ENTRY_FOLLOW : ENTRY_PROSPECTING,
    ...(mode === "prospect" ? [{ OR: [ENTRY_RATED, ...(opts.focus ? [{ id: opts.focus }] : [])] }] : []),
    ...cockpitEntryWhere(filters, opts.cms === false ? { cms: false } : undefined),
  ];
}

/** Tâches à traiter de la file (tous canaux) : prévues jusqu'au jour `upTo` (retards compris), dans le périmètre et chez le responsable donnés. */
export const queueDue = (p: { mode: "prospect" | "follow"; filters: CockpitFilters; owner: Prisma.CalendarEntryWhereInput; upTo: Date; focus?: string; companyIds?: string[]; cms?: boolean }): Prisma.CalendarEntryWhereInput => ({
  status: "PLANNED",
  date: { lte: endOfDay(p.upTo) },
  AND: queueScope(p.mode, p.filters, { focus: p.focus, cms: p.cms }),
  ...p.owner,
  ...(p.companyIds ? { companyId: { in: p.companyIds } } : {}),
});

/** Les tâches d'un canal dans la file. */
export const inChannel = (due: Prisma.CalendarEntryWhereInput, c: Channel): Prisma.CalendarEntryWhereInput => ({ ...due, type: { in: [...CHANNEL_ENTRY_TYPES[c]] }, ...notStopped(c) });

/** Avant de compter ou d'afficher la file : Tiers à jour, et étapes impossibles retirées (mail sans adresse, appel sans numéro…). */
export async function prepareQueue(owner: Prisma.CalendarEntryWhereInput, upTo = new Date()) {
  await refreshTiers();
  await rerouteDueFor(owner, upTo);
}

/** Nombre de tâches de chaque canal dans la file. */
export async function queueCounts(due: Prisma.CalendarEntryWhereInput): Promise<Record<Channel, number>> {
  const n = await Promise.all(QUEUE_CHANNELS.map((c) => prisma.calendarEntry.count({ where: inChannel(due, c) })));
  return { CALL: n[0], EMAIL: n[1], LINKEDIN: n[2], WHATSAPP: n[3] };
}

/**
 * Envois enregistrés (une tâche terminée avec ce résultat, donc jamais compté deux fois) : appel passé, mail envoyé ou réponse écrite,
 * message WhatsApp envoyé ; LinkedIn : invitation (première demande, pas la revérification d'une demande en attente) ou message.
 * Une tâche terminée sans envoi (adresse invalide, répondu, profil introuvable…), passée, reportée ou retirée n'en est pas un.
 */
const LINKEDIN_INVITE: Prisma.CalendarEntryWhereInput = { OR: [{ outcome: "INVITE_SENT" }, { outcome: "PENDING_ACCEPT", notes: LINKEDIN_REQUEST_NOTE }] };
const SENT = {
  CALL: { outcome: { not: null } },
  EMAIL: { outcome: { in: ["SENT", "REPLIED"] } },
  LINKEDIN_MESSAGE: { outcome: "SENT" },
  WHATSAPP: { outcome: "SENT" },
} satisfies Record<string, Prisma.CalendarEntryWhereInput>;

export type ChannelProgress = { done: number; todo: number; invites?: number; messages?: number };

/**
 * Avancement du jour de ma file, par canal : `done` = envois enregistrés aujourd'hui, `todo` = tâches restant dans la file (celle que montre
 * Prospecter, sans filtre). Même périmètre pour les deux ; une tâche sans responsable compte pour celui qui l'a traitée.
 */
/** Tâches faites par moi : les miennes, et celles sans responsable dont j'ai noté le résultat. */
const doneByMe = (userId: string, restricted: boolean): Prisma.CalendarEntryWhereInput =>
  restricted ? { ownerId: userId } : { OR: [{ ownerId: userId }, { ownerId: null, interactions: { some: { authorId: userId } } }] };

/**
 * Résultats d'appel qui sont une discussion (la personne a décroché et on a parlé) et ceux qui sont une réponse positive.
 * Prospects : discussion = intéressé, veut un mail, rappel demandé, décroché à suivre, pas intéressé, en cours ; positive = intéressé
 * (démo, ou en attente sans date). Clients (résultats d'étape « ST_… ») : tout sauf pas de réponse, no show, relance ou invitation ;
 * positifs : ceux qui font avancer (démo séduit, essai lancé, pilote, production, déployé, on reprend…).
 */
const PROSPECT_TALKS = new Set(["INTERESTED", "WANTS_MAIL", "CALLBACK", "TALKED", "NOT_INTERESTED", "IN_TALKS", "CLIENT", "PAUSED"]);
const STAGE_NOT_TALKED = new Set(["ST_NO_ANSWER", "ST_NO_SHOW", "ST_RELANCE", "ST_INVITE_SENT"]);
const STAGE_POSITIVE = new Set(["ST_DEMO_DONE", "ST_TEST_STARTED", "ST_PILOT_1", "ST_PILOT_2", "ST_AWAITING_PRODUCTION", "ST_DEPLOYED", "ST_WAKE_DEMO", "ST_WAKE_TEST", "ST_REVIVED", "ST_CONFIRMED"]);
export const isTalk = (outcome: string) => (outcome.startsWith("ST_") ? !STAGE_NOT_TALKED.has(outcome) : PROSPECT_TALKS.has(outcome));
export const isPositive = (outcome: string) => outcome === "INTERESTED" || STAGE_POSITIVE.has(outcome);

export type CallStats = { calls: number; talks: number; positives: number };

/**
 * Appels notés aujourd'hui par moi (un résultat d'appel enregistré, d'où qu'il vienne : Prospecter, séance de cold call, fiche),
 * prospects et clients confondus, avec les discussions et les réponses positives : la barre de stats des sessions de prospection.
 */
export async function callStatsToday(userId: string, restricted: boolean, now = new Date()): Promise<CallStats> {
  const rows = await prisma.calendarEntry.findMany({
    where: { status: "DONE", type: "CALL", outcome: { not: null }, completedAt: { gte: startOfDay(now), lte: endOfDay(now) }, AND: [doneByMe(userId, restricted)] },
    select: { outcome: true },
  });
  return { calls: rows.length, talks: rows.filter((r) => isTalk(r.outcome!)).length, positives: rows.filter((r) => isPositive(r.outcome!)).length };
}

export async function myDayProgress(userId: string, restricted: boolean, now = new Date()): Promise<Record<Channel, ChannelProgress>> {
  const owner = myQueueOwner(userId, restricted);
  await prepareQueue(owner, now);
  const doneBy = doneByMe(userId, restricted);
  const sentToday = (c: Channel, extra: Prisma.CalendarEntryWhereInput) =>
    prisma.calendarEntry.count({
      where: { status: "DONE", completedAt: { gte: startOfDay(now), lte: endOfDay(now) }, type: { in: [...CHANNEL_ENTRY_TYPES[c]] }, AND: [...queueScope("prospect", NO_FILTERS), doneBy, extra] },
    });
  const [todo, call, email, invites, messages, whatsapp] = await Promise.all([
    queueCounts(queueDue({ mode: "prospect", filters: NO_FILTERS, owner, upTo: now })),
    sentToday("CALL", SENT.CALL),
    sentToday("EMAIL", SENT.EMAIL),
    sentToday("LINKEDIN", LINKEDIN_INVITE),
    sentToday("LINKEDIN", SENT.LINKEDIN_MESSAGE),
    sentToday("WHATSAPP", SENT.WHATSAPP),
  ]);
  return {
    CALL: { done: call, todo: todo.CALL },
    EMAIL: { done: email, todo: todo.EMAIL },
    LINKEDIN: { done: invites + messages, todo: todo.LINKEDIN, invites, messages },
    WHATSAPP: { done: whatsapp, todo: todo.WHATSAPP },
  };
}

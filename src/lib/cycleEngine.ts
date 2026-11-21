import { addDays, endOfDay, startOfDay } from "date-fns";
import type { CalendarEntryType, PipelineStatus, Prisma, Volet } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { addWorkdays, workday } from "@/lib/dates";
import { eligibleFor, intlNumber, isMobileNumber, nextForChannel, phonesOf, pickForChannel, sortContacts, type PlanContact } from "@/lib/contactPlan";
import { lastContactByContact } from "@/lib/contactHistory";
import { personalMail, tierFor, type Tier, type TierInput } from "@/lib/tierRules";
import { CHANNEL_ENTRY_TYPES, LINKEDIN_MESSAGE_NOTE, LINKEDIN_REQUEST_NOTE, type UndoToken } from "@/lib/outcomes";
import { LANES, SNOOZE_DAYS, isCycleStage, isSnoozed, laneStages, mailFollowUp, nextInLane, stageDay, stageDef, stageIndex, stageLabel, stageOfEntry, startStages, type CycleChannel, type CycleStage, type Reach } from "@/lib/salesCycle";
import { loadCycleDays } from "@/lib/cycleDays";
import { awaitsAddress } from "@/lib/deadContacts";

/**
 * Moteur du schéma de prospection (salesCycle.ts). Une séquence par personne : chaque contact joignable d'une fiche suit le schéma sur
 * chacun de ses canaux, avec ses propres relances ; les contacts démarrent l'un après l'autre (CONTACT_DAYS), sans attendre la relance
 * du précédent. Pause puis nouveau J0 quand plus rien n'est prévu pour la fiche. Partagé par le cockpit et les Listes (actions.ts), la
 * file des nouveaux prospects (queue.ts) et reroute.ts.
 */

/** Entreprise vue par le schéma : son Tier décide des étapes et de leurs dates, son nom aide à reconnaître une boîte générique. */
export type CycleCompany = TierInput & { id: string; name: string; tier: string | null; cycleStartedAt?: Date | null };
export type CycleBase = { companyId: string; ownerId: string | null; volet: Volet };

/** Tâches de prospection (tous canaux). */
export const PROSPECTING_TYPES: CalendarEntryType[] = ["CALL", "EMAIL", "LINKEDIN", "FOLLOW_UP", "WHATSAPP"];
/** Statuts où le schéma tourne (« En attente » compris : une entreprise réveillée reprend son schéma). */
export const SEQUENCE_STATUSES: PipelineStatus[] = ["TO_CONTACT", "TO_CALL", "ON_HOLD"];

const dayDate = (d: Date, hour = 9) => {
  const r = new Date(d);
  r.setHours(hour, 0, 0, 0);
  return r;
};
/** Jour ouvré à J+n à 9 h (J+0 : aujourd'hui, ou le prochain jour ouvré). */
export const dayAt = (offsetDays: number, hour = 9) => dayDate(workday(addWorkdays(new Date(), offsetDays)), hour);

/** Contacts que le schéma peut viser sur ce canal : un mail ne part qu'à une personne (jamais à contact@, info@…), sauf en Tier 3 où le fondateur lit la boîte générale. */
export const cyclePool = <T extends PlanContact>(company: CycleCompany, contacts: T[], channel: CycleChannel) =>
  channel === "EMAIL" && tierFor(company) !== "T3" ? contacts.filter((c) => personalMail(c, company.name)) : contacts;

/** Canaux joignables : au moins un contact avec la donnée, canal pas arrêté ; WhatsApp vers un 06 / 07. */
export const cycleReach = (company: CycleCompany, contacts: PlanContact[]): Reach => ({
  CALL: contacts.some((c) => eligibleFor(c, "CALL")),
  WHATSAPP: contacts.some((c) => eligibleFor(c, "WHATSAPP")),
  EMAIL: cyclePool(company, contacts, "EMAIL").some((c) => eligibleFor(c, "EMAIL")),
  LINKEDIN: contacts.some((c) => eligibleFor(c, "LINKEDIN")),
});

/**
 * Contact visé par une étape. `keep` : la personne à garder si elle est joignable sur ce canal (elle a demandé le mail).
 * Sinon celui à qui on a parlé le moins récemment sur ce canal (`justContacted` compte pour maintenant), en écartant ceux qui ont déjà
 * une tâche de ce canal prévue. Sert aux tâches hors séquence (mail demandé au téléphone, étape posée à la main, tâche sans contact).
 */
export async function cycleContact<T extends PlanContact>(company: CycleCompany, all: T[], channel: CycleChannel, opts: { keep?: string | null; justContacted?: string | null; exclude?: string[] } = {}) {
  const keep = opts.keep ? all.find((c) => c.id === opts.keep) : null;
  if (keep && eligibleFor(keep, channel)) return keep.id;
  const contacts = cyclePool(company, all, channel);
  const sorted = sortContacts(contacts.length ? contacts : all);
  const leadId = sorted[0]?.id ?? null;
  const fallback = pickForChannel(sorted, channel)?.id ?? opts.justContacted ?? leadId;
  if (sorted.length < 2) return fallback;
  const [last, planned] = await Promise.all([
    lastContactByContact(company.id, channel, leadId),
    prisma.calendarEntry.findMany({
      where: { companyId: company.id, status: "PLANNED", type: { in: [...CHANNEL_ENTRY_TYPES[channel]] }, ...(opts.exclude?.length ? { id: { notIn: opts.exclude } } : {}) },
      select: { contactId: true },
    }),
  ]);
  if (opts.justContacted) last.set(opts.justContacted, Date.now());
  const busy = new Set(planned.map((e) => e.contactId ?? leadId));
  return nextForChannel(sorted.filter((c) => !busy.has(c.id)), channel, last)?.id ?? fallback;
}

/**
 * Jour où chaque contact d'une fiche démarre sur un canal : le 1er à J0, le 2e à J+1, le 3e à J+3, le 4e à J+5, le 5e à J+7, puis tous les
 * deux jours (jamais tous le même jour). Compté canal par canal : chaque canal joignable démarre bien à J0, avec son premier contact.
 */
const CONTACT_DAYS = [0, 1, 3, 5, 7];
const contactStart = (i: number) => CONTACT_DAYS[i] ?? CONTACT_DAYS[CONTACT_DAYS.length - 1] + 2 * (i - CONTACT_DAYS.length + 1);

const channelOfType = (type: string): CycleChannel => (type === "CALL" ? "CALL" : type === "LINKEDIN" ? "LINKEDIN" : type === "WHATSAPP" ? "WHATSAPP" : "EMAIL");

/** Ce qu'un fil vise : deux contacts au même numéro (le standard) ou à la même adresse ne font qu'un fil, celui du premier dans l'ordre. */
const laneTarget = (c: PlanContact, channel: CycleChannel) => {
  if (channel === "LINKEDIN") return c.id;
  if (channel === "EMAIL") return (c.email || c.email2 || c.id).trim().toLowerCase();
  const n = channel === "WHATSAPP" ? phonesOf(c).find(isMobileNumber) : phonesOf(c)[0];
  return (n && intlNumber(n)) || n || c.id;
};

/** Tâche de prospection vue par le plan des séquences. */
export type LaneEntry = { type: string; status: string; date: Date; contactId: string | null; followUpNumber: number; cycleStage: string | null; notes: string | null };
const LANE_SELECT = { type: true, status: true, date: true, contactId: true, followUpNumber: true, cycleStage: true, notes: true } as const;
export type LaneTask = { stage: CycleStage; date: Date; contactId: string };

/**
 * Étapes à poser pour que chaque personne ait sa séquence. Pour chaque contact joignable et chaque canal où il n'a rien de prévu :
 * l'étape qui suit la dernière faite avec lui depuis J0, à sa date (jamais avant demain) ; s'il n'a encore rien reçu sur ce canal, la
 * première. Sur un canal, les contacts qui démarrent le font à tour de rôle : le premier à `at`, les suivants les jours d'après (CONTACT_DAYS).
 * Ordre : décideur d'abord, ceux déjà prospectés lors d'un schéma précédent en dernier. `entries` : les tâches de prospection prévues et
 * faites de la fiche ; `fresh` : nouveau J0, ce qui a été fait avant ne compte pas. Fonction pure (rien n'est écrit).
 */
export function planLanes(company: CycleCompany & { contacts: PlanContact[] }, entries: LaneEntry[], at: Date, fresh = false): LaneTask[] {
  const tier = tierFor(company);
  const since = company.cycleStartedAt ? startOfDay(company.cycleStartedAt).getTime() : 0;
  const done = entries.filter((e) => e.status === "DONE");
  const before = new Set(done.filter((e) => e.date.getTime() < since).map((e) => e.contactId));
  const order = sortContacts(company.contacts.filter((c) => LANES.some((ch) => eligibleFor(c, ch)))).sort((a, b) => Number(before.has(a.id)) - Number(before.has(b.id)));
  // Une tâche sans contact précis compte pour le contact de tête.
  const lead = order[0]?.id ?? null;
  const planned = entries.filter((e) => e.status === "PLANNED");
  const busy = new Set(planned.map((e) => `${e.contactId ?? lead}:${channelOfType(e.type)}`));
  // Dernière étape faite de chaque fil depuis J0 (une tâche sans étape ne compte que si elle est d'avant le schéma, sans consigne).
  const last = new Map<string, { stage: CycleStage; date: Date }>();
  const recent = fresh ? [] : done.filter((e) => e.date.getTime() >= since);
  for (const e of recent) {
    const stage = isCycleStage(e.cycleStage) ? e.cycleStage : e.notes ? null : stageOfEntry(e);
    if (!stage) continue;
    const key = `${e.contactId ?? lead}:${stageDef(stage).channel}`;
    const prev = last.get(key);
    if (!prev || stageIndex(stage) > stageIndex(prev.stage)) last.set(key, { stage, date: e.date });
  }
  const taken: Record<CycleChannel, Set<string>> = { CALL: new Set(), WHATSAPP: new Set(), LINKEDIN: new Set(), EMAIL: new Set() };
  const starting: Record<CycleChannel, number> = { CALL: 0, WHATSAPP: 0, LINKEDIN: 0, EMAIL: 0 };
  const out: LaneTask[] = [];
  for (const c of order) {
    for (const channel of LANES) {
      if (!eligibleFor(c, channel) || !cyclePool(company, [c], channel).length) continue;
      const target = laneTarget(c, channel);
      if (taken[channel].has(target)) continue;
      taken[channel].add(target);
      const key = `${c.id}:${channel}`;
      if (busy.has(key)) continue;
      const prev = last.get(key);
      const stage = prev ? nextInLane(prev.stage, tier) : (laneStages(channel, tier)[0]?.key ?? null);
      if (!stage) continue;
      const day = prev ? 0 : contactStart(starting[channel]++) + stageDay(stage, tier);
      const date = prev ? laneDate(j0For(prev.date, prev.stage, tier), stage, tier) : day ? dayDate(workday(addWorkdays(at, day)), at.getHours()) : at;
      out.push({ stage, date, contactId: c.id });
    }
  }
  return out;
}

/** Consigne d'une étape LinkedIn : la demande de connexion (avec le message 1), puis les messages une fois acceptée. */
const LINKEDIN_NOTES: Partial<Record<CycleStage, string>> = { LINKEDIN_1: LINKEDIN_REQUEST_NOTE, LINKEDIN_2: LINKEDIN_MESSAGE_NOTE };

/** Tâche d'une étape : son type suit le canal ; un mail porte son numéro de relance (modèles), un appel son numéro d'essai. */
const cycleTaskData = (base: CycleBase, stage: CycleStage, date: Date, contactId: string | null, notes?: string | null) => {
  const def = stageDef(stage);
  return {
    ...base,
    contactId,
    type: def.channel,
    date,
    cycleStage: stage,
    followUpNumber: def.channel === "EMAIL" ? mailFollowUp(stage) : def.channel === "CALL" ? ["COLD_CALL", "COLD_CALL_2", "COLD_CALL_3"].indexOf(stage) : 0,
    notes: notes ?? LINKEDIN_NOTES[stage] ?? null,
  };
};
export async function addCycleTask(base: CycleBase, stage: CycleStage, date: Date, opts: { contactId: string | null; notes?: string | null; undo?: UndoToken }) {
  const created = await prisma.calendarEntry.create({ data: cycleTaskData(base, stage, date, opts.contactId, opts.notes) });
  opts.undo?.createdEntryIds.push(created.id);
  return created;
}

/**
 * Pose les étapes qui manquent pour que chaque personne de la fiche ait sa séquence (voir planLanes). `at` : jour où démarre un contact
 * qui n'a encore rien (demain par défaut). Renvoie les étapes posées.
 */
export async function fillLanes(
  company: CycleCompany & { contacts: PlanContact[] },
  base: CycleBase,
  opts: { at?: Date; fresh?: boolean; notes?: string | null; undo?: UndoToken } = {}
): Promise<LaneTask[]> {
  await loadCycleDays();
  const entries = await prisma.calendarEntry.findMany({ where: { companyId: company.id, type: { in: PROSPECTING_TYPES }, status: { in: ["PLANNED", "DONE"] } }, select: LANE_SELECT });
  const tasks = planLanes(company, entries, opts.at ?? dayAt(1), opts.fresh);
  for (const t of tasks) await addCycleTask(base, t.stage, t.date, { contactId: t.contactId, notes: opts.notes ?? undefined, undo: opts.undo });
  return tasks;
}

/**
 * Fiches dont le schéma tourne (au moins une étape du schéma prévue) : chaque contact joignable qui n'a pas encore sa séquence la démarre
 * aujourd'hui (contact ajouté après le départ, adresse ou numéro trouvé depuis, fiches lancées avant la séquence par personne). Une fiche
 * dont les étapes ont été arrêtées (rappel promis, échange en cours, pause) n'est pas touchée. Renvoie le nombre d'étapes posées.
 */
export async function fillRunningLanes(where: Prisma.CompanyWhereInput, ownerId: string | null): Promise<number> {
  await loadCycleDays();
  const companies = await prisma.company.findMany({
    where: {
      AND: [
        where,
        { status: { in: SEQUENCE_STATUSES }, relevance: { in: ["EXTREMELY", "VERY", "MEDIUM"] }, cycleStartedAt: { not: null } },
        { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: new Date() } }] },
        { calendarEntries: { some: { status: "PLANNED", type: { in: PROSPECTING_TYPES }, cycleStage: { not: null } } } },
      ],
    },
    include: { contacts: true, calendarEntries: { where: { type: { in: PROSPECTING_TYPES }, status: { in: ["PLANNED", "DONE"] } }, select: { ...LANE_SELECT, ownerId: true } } },
  });
  const at = dayAt(0);
  const data = companies.flatMap((c) => {
    const owner = c.assignedToId ?? c.calendarEntries.find((e) => e.status === "PLANNED" && e.ownerId)?.ownerId ?? ownerId;
    return planLanes(c, c.calendarEntries, at).map((t) => cycleTaskData({ companyId: c.id, ownerId: owner, volet: "SALES" }, t.stage, t.date, t.contactId));
  });
  if (data.length) await prisma.calendarEntry.createMany({ data });
  return data.length;
}

/** Date d'une étape : J0 + son jour (jours ouvrés), à 9 h ; jamais aujourd'hui ni avant (une étape faite en retard ne colle pas la suivante). */
export function laneDate(j0: Date, stage: CycleStage, tier?: Tier | null, now = new Date()) {
  const due = dayDate(workday(addWorkdays(j0, stageDay(stage, tier))));
  const tomorrow = dayDate(workday(addWorkdays(now, 1)));
  return due < tomorrow ? tomorrow : due;
}

/**
 * Départ du schéma (J0 = `at`) : chaque contact joignable démarre sa séquence à son tour (le 1er à J0, le 2e à J+1, le 3e à J+3…), avec la
 * première étape de chacun de ses canaux à son jour (appel 1, LinkedIn 1, mail 1 le jour de son départ ; WhatsApp le lendemain).
 * Renvoie les étapes posées (chacune une fois).
 */
export async function startSchema(
  company: CycleCompany & { contacts: PlanContact[] },
  base: CycleBase,
  at: Date,
  opts: { notes?: string | null; undo?: UndoToken } = {}
): Promise<CycleStage[]> {
  await loadCycleDays();
  if (!startStages(cycleReach(company, company.contacts)).length) return [];
  if (opts.undo && opts.undo.cycleStartedAtBefore === undefined) opts.undo.cycleStartedAtBefore = company.cycleStartedAt?.toISOString() ?? null;
  await prisma.company.update({ where: { id: company.id }, data: { cycleStartedAt: at } });
  company.cycleStartedAt = at;
  const tasks = await fillLanes(company, base, { at, fresh: true, notes: opts.notes, undo: opts.undo });
  return [...new Set(tasks.map((t) => t.stage))];
}

/**
 * Étape suivante d'un canal pour le même contact, après une étape sans réponse (appel sans réponse, mail ou message envoyé).
 * null : ce canal est fini pour lui (ou il n'y est plus joignable) ; ses autres canaux et les autres contacts continuent de leur côté.
 */
export async function advanceLane(
  company: CycleCompany & { contacts: PlanContact[] },
  base: CycleBase,
  stage: CycleStage,
  opts: { taskDate: Date; justContacted?: string | null; exclude?: string[]; undo?: UndoToken }
): Promise<{ stage: CycleStage; date: Date } | null> {
  await loadCycleDays();
  const tier = tierFor(company);
  const next = nextInLane(stage, tier);
  const channel = stageDef(stage).channel;
  if (!next) return null;
  // Une séquence par personne : la suite va au même contact, s'il est toujours joignable sur ce canal (sinon son fil s'arrête là).
  // Tâche sans contact (d'avant le schéma) : le contact de tête du canal.
  const same = company.contacts.find((c) => c.id === opts.justContacted);
  const contactId = same
    ? eligibleFor(same, channel) && cyclePool(company, [same], channel).length
      ? same.id
      : null
    : cycleReach(company, company.contacts)[channel]
      ? await cycleContact(company, company.contacts, channel, { exclude: opts.exclude })
      : null;
  if (!contactId) return null;
  // Sa date se compte depuis le J0 de ce contact, celui qui place l'étape faite à sa date (les contacts ne démarrent pas le même jour).
  const j0 = j0For(opts.taskDate, stage, tier);
  if (!company.cycleStartedAt) {
    await prisma.company.update({ where: { id: company.id }, data: { cycleStartedAt: j0 } });
    company.cycleStartedAt = j0;
  }
  const date = laneDate(j0, next, tier);
  await addCycleTask(base, next, date, { contactId, undo: opts.undo });
  return { stage: next, date };
}

/** J0 qui place `stage` à la date `date` (une étape faite ou prévue sans J0 connu : tâches d'avant le schéma, étape choisie à la main). */
export function j0For(date: Date, stage: CycleStage, tier?: Tier | null) {
  const j0 = new Date(date);
  for (let left = stageDay(stage, tier); left > 0; ) {
    j0.setDate(j0.getDate() - 1);
    if (workday(j0).getTime() === j0.getTime()) left--;
  }
  return j0;
}

/**
 * Reprise des séquences là où elles se sont arrêtées (après un échange resté sans suite, un contact arrêté…) : pour chaque contact et
 * chaque canal joignable, l'étape qui suit la dernière faite avec lui (jamais avant demain). Renvoie les étapes posées.
 */
export async function resumeLanes(company: CycleCompany & { contacts: PlanContact[] }, base: CycleBase, undo?: UndoToken): Promise<{ stage: CycleStage; date: Date }[]> {
  if (!company.cycleStartedAt) {
    const j0 = new Date();
    await prisma.company.update({ where: { id: company.id }, data: { cycleStartedAt: j0 } });
    company.cycleStartedAt = j0;
  }
  return fillLanes(company, base, { undo });
}

/**
 * Pause (fin du schéma sans réponse) : l'entreprise est cachée des listes SNOOZE_DAYS jours, puis le schéma repart (nouveau J0) avec les
 * contacts suivants. Les tâches de prospection prévues sont annulées.
 */
export async function pauseCycle(
  company: CycleCompany & { snoozedUntil: Date | null; contacts: PlanContact[] },
  base: CycleBase,
  why: string,
  undo?: UndoToken,
  days: number = SNOOZE_DAYS
): Promise<string> {
  const open = await prisma.calendarEntry.findMany({ where: { companyId: company.id, status: "PLANNED", type: { in: PROSPECTING_TYPES } }, select: { id: true } });
  if (open.length) {
    await prisma.calendarEntry.updateMany({ where: { id: { in: open.map((o) => o.id) } }, data: { status: "CANCELLED" } });
    undo?.cancelledIds.push(...open.map((o) => o.id));
  }
  const until = dayDate(workday(addDays(new Date(), days)));
  if (undo && undo.snoozedUntilBefore === undefined) undo.snoozedUntilBefore = company.snoozedUntil?.toISOString() ?? null;
  await prisma.company.update({ where: { id: company.id }, data: { snoozedUntil: until } });
  const back = await startSchema(company, base, until, { notes: null, undo });
  return `${why} : cachée jusqu'au ${until.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}${back.length ? `, puis le schéma repart (${back.map(stageLabel).join(", ")})` : ""}`;
}

/**
 * Plus rien de prévu pour une entreprise déjà prospectée (canaux finis, contact arrêté, adresse retirée…) : fin du schéma, pause puis nouveau J0.
 * Jamais prospectée : rien à faire (la file des nouveaux prospects la lancera). Hors schéma (non classée, « Peu », en pause) : rien.
 */
export async function settleSchema(companyId: string, base: Omit<CycleBase, "companyId">, undo?: UndoToken): Promise<string[]> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, include: { contacts: true } });
  if (!company || company.relevance === null || company.relevance === "LOW" || !SEQUENCE_STATUSES.includes(company.status) || isSnoozed(company.snoozedUntil)) return [];
  const [planned, done] = await Promise.all([
    prisma.calendarEntry.count({ where: { companyId, status: "PLANNED", type: { in: PROSPECTING_TYPES } } }),
    prisma.calendarEntry.count({ where: { companyId, status: "DONE", type: { in: PROSPECTING_TYPES } } }),
  ]);
  if (planned || !done) return [];
  const can = cycleReach(company, company.contacts);
  if (!can.CALL && !can.EMAIL && !can.LINKEDIN) {
    return [(await awaitsAddress(companyId)) ? "plus d'adresse mail valable : fiche à compléter dans Tri › Contacts" : "plus aucun numéro, adresse ni profil : fiche à compléter dans Tri › Contacts"];
  }
  // Des canaux ont encore des étapes (ils s'étaient arrêtés pour un échange resté sans suite) : ils reprennent ; sinon fin du schéma.
  const resumed = await resumeLanes(company, { companyId, ...base }, undo);
  if (resumed.length) {
    // Une ligne par étape (la date la plus proche), même si plusieurs contacts la reprennent.
    const soonest = new Map<CycleStage, Date>();
    for (const r of [...resumed].sort((a, b) => a.date.getTime() - b.date.getTime())) if (!soonest.has(r.stage)) soonest.set(r.stage, r.date);
    return [`le schéma reprend : ${[...soonest].map(([stage, date]) => `${stageLabel(stage)} le ${date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}`).join(", ")}`];
  }
  return [await pauseCycle(company, { companyId, ...base }, "fin du schéma sans réponse", undo)];
}

/**
 * Ce que l'historique compte comme envoyé (résultat noté dans le cockpit ou les Listes, action express, mail détecté dans Gmail, mail
 * envoyé depuis le CRM) : un mail, un message LinkedIn, la demande de connexion (elle porte le message 1).
 */
const SENT_MAIL_PREFIX = "Mail envoyé";
const SENT_LINKEDIN = /^Message (LinkedIn )?envoyé/;
const LINKEDIN_REQUEST = /^(Demande de connexion LinkedIn envoyée|En attente d'acceptation)/;
const SENT_WHATSAPP = /^Message (WhatsApp )?envoyé/;

/**
 * Contacts qui ont déjà reçu aujourd'hui un message sur un canal (mail envoyé ou réponse, message LinkedIn, WhatsApp) : clés
 * « contactId:canal » (contactId vide pour un échange sans contact). Une demande de connexion LinkedIn a sa clé à part
 * (« contactId:LINKEDIN_REQUEST ») : ce n'est pas un message, elle ne compte pas dans « un seul message écrit par jour ».
 */
export async function messagedToday(companyIds: string[], now = new Date()): Promise<Set<string>> {
  const out = new Set<string>();
  if (!companyIds.length) return out;
  const rows = await prisma.interaction.findMany({
    where: { companyId: { in: companyIds }, date: { gte: startOfDay(now), lte: endOfDay(now) }, OR: [{ type: "EMAIL" }, { subject: { in: ["LinkedIn", "WhatsApp"] } }] },
    select: { contactId: true, type: true, subject: true, content: true },
  });
  for (const r of rows) {
    const channel =
      r.subject === "LinkedIn"
        ? SENT_LINKEDIN.test(r.content)
          ? "LINKEDIN"
          : LINKEDIN_REQUEST.test(r.content)
            ? "LINKEDIN_REQUEST"
            : null
        : r.subject === "WhatsApp"
          ? SENT_WHATSAPP.test(r.content)
            ? "WHATSAPP"
            : null
          : r.type === "EMAIL" && (r.content.startsWith(SENT_MAIL_PREFIX) || r.content.startsWith("J'ai répondu"))
            ? "EMAIL"
            : null;
    if (channel) out.add(`${r.contactId ?? ""}:${channel}`);
  }
  return out;
}

/**
 * Étape réelle des tâches mail et LinkedIn du schéma, d'après la conversation avec leur contact depuis J0 (pas d'après la tâche, qui suit
 * le rythme de l'entreprise) : rien d'envoyé à ce contact → Mail 1 / LinkedIn 1, un mail envoyé → Mail 2 (relance 1)…, la dernière étape au
 * plus. La demande de connexion compte pour LinkedIn 1, une seule fois. Les appels et les tâches hors schéma ne sont pas dans la réponse.
 */
export async function conversationStages(tasks: { id: string; companyId: string; contactId: string | null; stage: CycleStage | null }[]): Promise<Map<string, CycleStage>> {
  const out = new Map<string, CycleStage>();
  const lanes = tasks.filter((t) => t.stage && stageDef(t.stage).channel !== "CALL");
  if (!lanes.length) return out;
  const companyIds = [...new Set(lanes.map((t) => t.companyId))];
  const [companies, rows] = await Promise.all([
    prisma.company.findMany({ where: { id: { in: companyIds } }, select: { id: true, cycleStartedAt: true } }),
    prisma.interaction.findMany({
      where: { companyId: { in: companyIds }, OR: [{ type: "EMAIL", content: { startsWith: SENT_MAIL_PREFIX } }, { type: "NOTE", subject: "LinkedIn" }] },
      select: { companyId: true, contactId: true, type: true, content: true, date: true },
    }),
  ]);
  const j0 = new Map(companies.map((c) => [c.id, c.cycleStartedAt ? startOfDay(c.cycleStartedAt).getTime() : 0]));
  for (const t of lanes) {
    const channel = stageDef(t.stage!).channel;
    const mine = rows.filter((r) => r.companyId === t.companyId && r.contactId === t.contactId && r.date.getTime() >= (j0.get(t.companyId) ?? 0));
    const sent =
      channel === "EMAIL"
        ? mine.filter((r) => r.type === "EMAIL").length
        : mine.filter((r) => SENT_LINKEDIN.test(r.content)).length + Number(mine.some((r) => LINKEDIN_REQUEST.test(r.content)));
    const lane = laneStages(channel);
    out.set(t.id, lane[Math.min(sent, lane.length - 1)].key);
  }
  return out;
}

/**
 * Mails déjà envoyés à chaque contact de la fiche depuis J0 (même règle que conversationStages) : 0 → le prochain est le Mail 1,
 * 1 → la Relance 1… Clé : l'identifiant du contact (null : mail envoyé sans contact précis).
 */
export async function sentMailCounts(companyId: string): Promise<Map<string | null, number>> {
  const [company, rows] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { cycleStartedAt: true } }),
    prisma.interaction.findMany({ where: { companyId, type: "EMAIL", content: { startsWith: SENT_MAIL_PREFIX } }, select: { contactId: true, date: true } }),
  ]);
  const j0 = company?.cycleStartedAt ? startOfDay(company.cycleStartedAt).getTime() : 0;
  const out = new Map<string | null, number>();
  for (const r of rows) if (r.date.getTime() >= j0) out.set(r.contactId, (out.get(r.contactId) ?? 0) + 1);
  return out;
}

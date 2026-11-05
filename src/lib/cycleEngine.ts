import { addDays, endOfDay, startOfDay } from "date-fns";
import type { CalendarEntryType, PipelineStatus, Volet } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { addWorkdays, workday } from "@/lib/dates";
import { eligibleFor, nextForChannel, pickForChannel, sortContacts, type PlanContact } from "@/lib/contactPlan";
import { lastContactByContact } from "@/lib/contactHistory";
import { personalMail, tierFor, type Tier, type TierInput } from "@/lib/tierRules";
import { CHANNEL_ENTRY_TYPES, LINKEDIN_MESSAGE_NOTE, LINKEDIN_REQUEST_NOTE, type UndoToken } from "@/lib/outcomes";
import { LANES, SNOOZE_DAYS, isCycleStage, isSnoozed, laneStages, mailFollowUp, nextInLane, stageDay, stageDef, stageIndex, stageLabel, stageOfEntry, startStages, type CycleChannel, type CycleStage, type Reach } from "@/lib/salesCycle";
import { loadCycleDays } from "@/lib/cycleDays";
import { awaitsAddress } from "@/lib/deadContacts";

/**
 * Moteur du schéma de prospection (salesCycle.ts) : départ des trois canaux à J0, avancée de chaque canal à sa date, pause puis nouveau J0
 * quand plus rien n'est prévu. Partagé par le cockpit et les Listes (actions.ts), la file des nouveaux prospects (queue.ts) et reroute.ts.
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
 * Sinon les contacts alternent : celui à qui on a parlé le moins récemment sur ce canal d'abord (`justContacted` compte pour maintenant),
 * en écartant ceux qui ont déjà une tâche de ce canal prévue.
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

/** Jours du schéma où la fiche passe au contact suivant : J0 le 1er, J+1 le 2e, J+3 le 3e, J+5 le 4e, J+7 le 5e (puis on reprend au 1er). */
const CONTACT_DAYS = [0, 1, 3, 5, 7];

/**
 * Contact visé par une étape du schéma (jour `day` depuis J0) : un seul contact par fiche et par jour, tous canaux confondus ; les contacts
 * se succèdent d'un jour à l'autre, jamais tous à la suite. Ordre : décideur d'abord, ceux déjà prospectés lors d'un schéma précédent en dernier.
 * Contact pas joignable sur ce canal, ou qui y a déjà une tâche prévue : le suivant dans cet ordre.
 */
async function dayContact(company: CycleCompany, all: PlanContact[], channel: CycleChannel, day: number, exclude: string[] = []): Promise<string | null> {
  const pool = new Set(cyclePool(company, all, channel).filter((c) => eligibleFor(c, channel)).map((c) => c.id));
  if (!pool.size) return null;
  // Un contact qui a déjà une tâche de ce canal prévue (suite promise…) n'en reçoit pas une deuxième.
  const busy = new Set(
    (
      await prisma.calendarEntry.findMany({
        where: { companyId: company.id, status: "PLANNED", type: { in: [...CHANNEL_ENTRY_TYPES[channel]] }, ...(exclude.length ? { id: { notIn: exclude } } : {}) },
        select: { contactId: true },
      })
    ).map((e) => e.contactId)
  );
  const before = company.cycleStartedAt
    ? new Set(
        (
          await prisma.calendarEntry.findMany({
            where: { companyId: company.id, status: "DONE", type: { in: PROSPECTING_TYPES }, date: { lt: startOfDay(company.cycleStartedAt) } },
            select: { contactId: true },
          })
        ).map((e) => e.contactId)
      )
    : new Set<string | null>();
  const order = sortContacts(all.filter((c) => LANES.some((ch) => eligibleFor(c, ch)))).sort((a, b) => Number(before.has(a.id)) - Number(before.has(b.id)));
  const slot = CONTACT_DAYS.filter((d) => d <= day).length - 1;
  const rotation = order.map((_, i) => order[(slot + i) % order.length]).filter((c) => pool.has(c.id));
  return (rotation.find((c) => !busy.has(c.id)) ?? rotation[0])?.id ?? [...pool][0];
}

/** Consigne d'une étape LinkedIn : la demande de connexion (avec le message 1), puis les messages une fois acceptée. */
const LINKEDIN_NOTES: Partial<Record<CycleStage, string>> = { LINKEDIN_1: LINKEDIN_REQUEST_NOTE, LINKEDIN_2: LINKEDIN_MESSAGE_NOTE };

/** Tâche d'une étape : son type suit le canal ; un mail porte son numéro de relance (modèles), un appel son numéro d'essai. */
export async function addCycleTask(base: CycleBase, stage: CycleStage, date: Date, opts: { contactId: string | null; notes?: string | null; undo?: UndoToken }) {
  const def = stageDef(stage);
  const created = await prisma.calendarEntry.create({
    data: {
      ...base,
      contactId: opts.contactId,
      type: def.channel,
      date,
      cycleStage: stage,
      followUpNumber: def.channel === "EMAIL" ? mailFollowUp(stage) : def.channel === "CALL" ? ["COLD_CALL", "COLD_CALL_2", "COLD_CALL_3"].indexOf(stage) : 0,
      notes: opts.notes ?? LINKEDIN_NOTES[stage] ?? null,
    },
  });
  opts.undo?.createdEntryIds.push(created.id);
  return created;
}

/** Date d'une étape : J0 + son jour (jours ouvrés), à 9 h ; jamais aujourd'hui ni avant (une étape faite en retard ne colle pas la suivante). */
export function laneDate(j0: Date, stage: CycleStage, tier?: Tier | null, now = new Date()) {
  const due = dayDate(workday(addWorkdays(j0, stageDay(stage, tier))));
  const tomorrow = dayDate(workday(addWorkdays(now, 1)));
  return due < tomorrow ? tomorrow : due;
}

/**
 * Départ du schéma (J0 = `at`) : la première étape de chaque canal joignable à son jour (appel 1, LinkedIn 1, mail 1 à J0 ; WhatsApp à J+1).
 * `channels` : seulement ceux-là (une file de nouveaux prospects d'un canal). Renvoie les étapes posées.
 */
export async function startSchema(
  company: CycleCompany & { contacts: PlanContact[] },
  base: CycleBase,
  at: Date,
  opts: { notes?: string | null; undo?: UndoToken } = {}
): Promise<CycleStage[]> {
  await loadCycleDays();
  const stages = startStages(cycleReach(company, company.contacts));
  if (!stages.length) return [];
  if (opts.undo && opts.undo.cycleStartedAtBefore === undefined) opts.undo.cycleStartedAtBefore = company.cycleStartedAt?.toISOString() ?? null;
  await prisma.company.update({ where: { id: company.id }, data: { cycleStartedAt: at } });
  company.cycleStartedAt = at;
  const tier = tierFor(company);
  for (const stage of stages) {
    const day = stageDay(stage, tier);
    const date = day ? dayDate(workday(addWorkdays(at, day)), at.getHours()) : at;
    await addCycleTask(base, stage, date, { contactId: await dayContact(company, company.contacts, stageDef(stage).channel, day), notes: opts.notes ?? undefined, undo: opts.undo });
  }
  return stages;
}

/**
 * Étape suivante d'un canal après une étape sans réponse (appel sans réponse, mail ou message envoyé), à sa date depuis J0.
 * null : le canal est fini (ou plus joignable) ; les autres canaux continuent de leur côté.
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
  if (!next || !cycleReach(company, company.contacts)[channel]) return null;
  // Tâche d'avant le schéma (sans J0) : J0 déduit de la date de l'étape qu'on vient de faire.
  let j0 = company.cycleStartedAt ?? null;
  if (!j0) {
    j0 = j0For(opts.taskDate, stage, tier);
    await prisma.company.update({ where: { id: company.id }, data: { cycleStartedAt: j0 } });
    company.cycleStartedAt = j0;
  }
  const date = laneDate(j0, next, tier);
  // LinkedIn : les messages suivent la demande de connexion (même personne) ; les autres canaux passent au contact du jour.
  const contactId =
    channel === "LINKEDIN"
      ? await cycleContact(company, company.contacts, channel, { keep: opts.justContacted, exclude: opts.exclude })
      : await dayContact(company, company.contacts, channel, stageDay(next, tier), opts.exclude);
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
 * Reprise des canaux là où ils se sont arrêtés (après un échange resté sans suite, un contact arrêté…) : pour chaque canal joignable,
 * l'étape qui suit la dernière faite, à sa date depuis J0 (jamais avant demain). Renvoie les étapes posées.
 */
export async function resumeLanes(company: CycleCompany & { contacts: PlanContact[] }, base: CycleBase, undo?: UndoToken): Promise<{ stage: CycleStage; date: Date }[]> {
  await loadCycleDays();
  const can = cycleReach(company, company.contacts);
  const tier = tierFor(company);
  const done = await prisma.calendarEntry.findMany({
    // Depuis le jour du J0 (une étape faite ce jour-là compte, même à une heure d'avant le départ).
    where: { companyId: company.id, status: "DONE", type: { in: PROSPECTING_TYPES }, ...(company.cycleStartedAt ? { date: { gte: startOfDay(company.cycleStartedAt) } } : {}) },
    select: { type: true, followUpNumber: true, cycleStage: true, notes: true },
  });
  const j0 = company.cycleStartedAt ?? new Date();
  if (!company.cycleStartedAt) await prisma.company.update({ where: { id: company.id }, data: { cycleStartedAt: j0 } });
  company.cycleStartedAt = j0;
  const out: { stage: CycleStage; date: Date }[] = [];
  for (const channel of LANES) {
    if (!can[channel]) continue;
    const lane = laneStages(channel, tier);
    // Dernière étape faite de ce canal (une tâche sans étape ne compte que si elle est d'avant le schéma, sans consigne).
    const reached = done
      .map((e) => (isCycleStage(e.cycleStage) ? e.cycleStage : e.notes ? null : stageOfEntry(e)))
      .filter((st): st is CycleStage => !!st && stageDef(st).channel === channel);
    const last = reached.sort((a, b) => stageIndex(a) - stageIndex(b)).at(-1);
    const next = last ? nextInLane(last, tier) : lane[0].key;
    if (!next) continue;
    const date = laneDate(j0, next, tier);
    await addCycleTask(base, next, date, { contactId: await dayContact(company, company.contacts, channel, stageDay(next, tier)), undo });
    out.push({ stage: next, date });
  }
  return out;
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
  if (resumed.length) return [`le schéma reprend : ${resumed.map((r) => `${stageLabel(r.stage)} le ${r.date.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}`).join(", ")}`];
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
 * Contacts qui ont déjà reçu aujourd'hui un message sur un canal (mail envoyé ou réponse, message ou demande LinkedIn, WhatsApp) :
 * clés « contactId:canal » (contactId vide pour un échange sans contact). Jamais deux messages le même jour à la même personne.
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
        ? SENT_LINKEDIN.test(r.content) || LINKEDIN_REQUEST.test(r.content)
          ? "LINKEDIN"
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

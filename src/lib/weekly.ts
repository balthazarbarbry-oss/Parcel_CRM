import { addDays, endOfWeek, isAfter, startOfDay, startOfWeek, subWeeks } from "date-fns";
import { prisma } from "@/lib/prisma";
import { isOffDay } from "@/lib/dates";
import { REFUSAL_REASONS } from "@/lib/outcomes";

/**
 * Suivi hebdomadaire de la prospection : l'entonnoir de chaque commercial (appels → décrochés → démos, mails → réponses → démos),
 * ses taux réels sur les 4 semaines précédentes, et des objectifs « organiques » qui s'en déduisent :
 *   démos visées = moyenne des 4 dernières semaines + 10 % (au moins 1 ; modifiable par un administrateur),
 *   puis décrochés, appels, réponses et mails nécessaires d'après les taux réels (taux par défaut tant que l'historique est trop mince).
 */
export type Funnel = {
  calls: number;
  /** Appels où l'on a parlé à quelqu'un (intéressé, veut un mail, rappel, à suivre, pas intéressé). */
  reached: number;
  /** Démos décrochées au téléphone / par mail (résultat « Intéressé » d'une tâche de prospection). */
  callDemos: number;
  mails: number;
  replies: number;
  mailDemos: number;
  /** Démos planifiées (passage en « Call de démo planifié »), quel qu'en soit le chemin. */
  demos: number;
  refusals: Record<string, number>;
};
export type Rates = { reach: number; callDemo: number; reply: number; mailDemo: number; callShare: number };
export type Objectives = { demos: number; reached: number; calls: number; replies: number; mails: number; override: boolean };
export type PersonWeek = {
  userId: string;
  name: string;
  week: Funnel;
  previous: Funnel;
  history: Funnel;
  rates: Rates;
  /** Taux tirés de l'historique (sinon : valeurs par défaut, l'historique est trop mince). */
  realRates: Record<keyof Rates, boolean>;
  objectives: Objectives;
  /** Objectif du jour : ce qui restait à faire ce matin pour tenir la semaine, réparti sur les jours ouvrés restants ; et ce qui est fait aujourd'hui. */
  today: { calls: number; mails: number; callsDone: number; mailsDone: number };
  insights: string[];
};

/** Appel où la personne a été jointe (une conversation a eu lieu). */
export const REACHED = new Set(["INTERESTED", "WANTS_MAIL", "CALLBACK", "TALKED", "NOT_INTERESTED", "CLIENT", "PAUSED"]);
/** Taux par défaut tant que l'historique est trop mince ; servent aussi de repères dans le rapport du lundi. */
export const DEFAULTS: Rates = { reach: 0.2, callDemo: 0.1, reply: 0.04, mailDemo: 0.25, callShare: 0.6 };
/** Volume minimum pour faire confiance à un taux réel. */
const MIN = { reach: 20, callDemo: 10, reply: 50, mailDemo: 5, callShare: 3 };
export const PROGRESSION = 1.1;
export const demoTargetKey = (userId: string) => `objectif-demos:${userId}`;

const empty = (): Funnel => ({ calls: 0, reached: 0, callDemos: 0, mails: 0, replies: 0, mailDemos: 0, demos: 0, refusals: {} });

export const weekOf = (anchor: Date) => ({ start: startOfWeek(anchor, { weekStartsOn: 1 }), end: endOfWeek(anchor, { weekStartsOn: 1 }) });

/** Entonnoirs par personne et par semaine (lundi), sur une période. */
async function funnels(from: Date, to: Date): Promise<Map<string, Map<number, Funnel>>> {
  const [tasks, replies, demos] = await Promise.all([
    prisma.calendarEntry.findMany({
      where: { status: "DONE", completedAt: { gte: from, lte: to }, type: { in: ["CALL", "EMAIL", "FOLLOW_UP"] }, ownerId: { not: null } },
      select: { ownerId: true, type: true, outcome: true, reason: true, completedAt: true },
    }),
    prisma.interaction.findMany({ where: { subject: "Réponse reçue", date: { gte: from, lte: to } }, select: { date: true, company: { select: { assignedToId: true } } } }),
    prisma.statusChange.findMany({ where: { status: "DEMO_SCHEDULED", createdAt: { gte: from, lte: to }, userId: { not: null } }, select: { createdAt: true, userId: true } }),
  ]);
  const out = new Map<string, Map<number, Funnel>>();
  const at = (uid: string, d: Date) => {
    const k = startOfWeek(d, { weekStartsOn: 1 }).getTime();
    const person = out.get(uid) ?? new Map<number, Funnel>();
    out.set(uid, person);
    const f = person.get(k) ?? empty();
    person.set(k, f);
    return f;
  };
  for (const t of tasks) {
    const f = at(t.ownerId!, t.completedAt!);
    if (t.type === "CALL") {
      f.calls++;
      if (t.outcome && REACHED.has(t.outcome)) f.reached++;
      if (t.outcome === "INTERESTED") f.callDemos++;
    } else {
      if (t.outcome === "SENT") f.mails++;
      if (t.outcome === "INTERESTED") f.mailDemos++;
    }
    if (t.outcome === "NOT_INTERESTED") f.refusals[t.reason ?? "OTHER"] = (f.refusals[t.reason ?? "OTHER"] ?? 0) + 1;
  }
  for (const r of replies) if (r.company.assignedToId) at(r.company.assignedToId, r.date).replies++;
  for (const d of demos) at(d.userId!, d.createdAt).demos++;
  return out;
}

const sum = (list: Funnel[]): Funnel =>
  list.reduce((a, f) => {
    const refusals = { ...a.refusals };
    for (const [k, v] of Object.entries(f.refusals)) refusals[k] = (refusals[k] ?? 0) + v;
    return {
      calls: a.calls + f.calls,
      reached: a.reached + f.reached,
      callDemos: a.callDemos + f.callDemos,
      mails: a.mails + f.mails,
      replies: a.replies + f.replies,
      mailDemos: a.mailDemos + f.mailDemos,
      demos: a.demos + f.demos,
      refusals,
    };
  }, empty());

/** Taux réels d'un historique, ou valeurs par défaut quand le volume est trop faible pour s'y fier. */
export function ratesOf(h: Funnel): { rates: Rates; real: Record<keyof Rates, boolean> } {
  const demosBoth = h.callDemos + h.mailDemos;
  const real = { reach: h.calls >= MIN.reach, callDemo: h.reached >= MIN.callDemo, reply: h.mails >= MIN.reply, mailDemo: h.replies >= MIN.mailDemo, callShare: demosBoth >= MIN.callShare };
  // Un taux nul sur un vrai volume reste un signal, mais on calcule avec un plancher pour garder des objectifs finis.
  const r = (n: number, d: number, k: keyof Rates, floor: number) => (real[k] ? Math.max(n / d, floor) : DEFAULTS[k]);
  return {
    rates: {
      reach: r(h.reached, h.calls, "reach", 0.02),
      callDemo: r(h.callDemos, h.reached, "callDemo", 0.02),
      reply: r(h.replies, h.mails, "reply", 0.005),
      mailDemo: r(h.mailDemos, h.replies, "mailDemo", 0.05),
      callShare: real.callShare ? h.callDemos / demosBoth : DEFAULTS.callShare,
    },
    real,
  };
}

/** Objectifs de la semaine : démos d'après la progression (ou l'objectif fixé), le reste d'après les taux. */
export function objectivesFor(weeksDemos: number[], rates: Rates, override: number | null): Objectives {
  const base = weeksDemos.length ? weeksDemos.reduce((a, b) => a + b, 0) / weeksDemos.length : 0;
  const demos = override ?? Math.max(1, Math.ceil(base * PROGRESSION - 1e-9));
  const reached = Math.ceil((demos * rates.callShare) / rates.callDemo);
  const replies = Math.ceil((demos * (1 - rates.callShare)) / rates.mailDemo);
  return { demos, reached, calls: Math.ceil(reached / rates.reach), replies, mails: Math.ceil(replies / rates.reply), override: override !== null };
}

/** Jours ouvrés restants de la semaine, aujourd'hui compris (0 le week-end). */
function workdaysLeft(now: Date) {
  const { end } = weekOf(now);
  let n = 0;
  for (let d = startOfDay(now); !isAfter(d, end); d = addDays(d, 1)) if (!isOffDay(d)) n++;
  return n;
}

const pct = (n: number) => `${Math.round(n * 100)} %`;
export const REASON_TEMPLATE: Record<string, string> = {
  EQUIPPED: "« Objection · On a déjà un chatbot »",
  BUDGET: "« Objection · Pas le budget »",
  TIMING: "« Objection · Pas prioritaire »",
  WRONG_PERSON: "« Situation · Renvoi vers le bon interlocuteur »",
};

function insightsFor(p: Omit<PersonWeek, "insights">, isCurrent: boolean): string[] {
  const out: string[] = [];
  const h = p.history;
  if (p.realRates.reach && p.rates.reach < 0.15) out.push(`Peu de décrochés (${pct(p.rates.reach)} des appels) : appelle pendant les créneaux, mobiles et lignes directes d'abord.`);
  if (p.realRates.callDemo && p.rates.callDemo < 0.08) out.push(`Les conversations débouchent peu sur une démo (${pct(p.rates.callDemo)}) : travaille la demande de démo du script (accroche selon le poste).`);
  if (p.realRates.reply && p.rates.reply < 0.02) out.push(`Peu de réponses aux mails (${pct(p.rates.reply)}) : personnalise avec l'IA et écris à des personnes nommées.`);
  const refusals = Object.entries(h.refusals).sort((a, b) => b[1] - a[1]);
  const total = refusals.reduce((s, [, n]) => s + n, 0);
  if (total >= 5 && refusals[0][1] / total >= 0.3) {
    const label = REFUSAL_REASONS.find((r) => r.key === refusals[0][0])?.label ?? "Autre";
    out.push(`Objection n°1 : ${label} (${pct(refusals[0][1] / total)} des refus)${REASON_TEMPLATE[refusals[0][0]] ? ` : réponds avec le modèle ${REASON_TEMPLATE[refusals[0][0]]}` : ""}.`);
  }
  const left = isCurrent ? workdaysLeft(new Date()) : 0;
  if (left > 0 && left <= 2 && p.objectives.calls > 0 && p.week.calls < p.objectives.calls * 0.5)
    out.push(`En retard sur les appels : ${p.week.calls}/${p.objectives.calls}, plus que ${left} jour${left > 1 ? "s" : ""} ouvré${left > 1 ? "s" : ""} cette semaine.`);
  if (p.objectives.calls > 300) out.push(`Objectif d'appels très élevé (${p.objectives.calls}) : c'est le taux de décroché ou de démo qu'il faut améliorer, pas seulement le volume.`);
  return out;
}

/** Suivi de la semaine (`anchor`) pour ces personnes. */
export async function weeklyReview(people: { id: string; displayName: string }[], anchor = new Date()): Promise<PersonWeek[]> {
  const { start, end } = weekOf(anchor);
  const histStart = subWeeks(start, 4);
  const isCurrent = weekOf(new Date()).start.getTime() === start.getTime();
  const [all, overrides, doneToday] = await Promise.all([
    funnels(histStart, end),
    prisma.setting.findMany({ where: { key: { in: people.map((p) => demoTargetKey(p.id)) } } }),
    isCurrent
      ? prisma.calendarEntry.groupBy({
          by: ["ownerId", "type"],
          where: { ownerId: { in: people.map((p) => p.id) }, status: "DONE", completedAt: { gte: startOfDay(new Date()) }, OR: [{ type: "CALL" }, { type: { in: ["EMAIL", "FOLLOW_UP"] }, outcome: "SENT" }] },
          _count: true,
        })
      : Promise.resolve([]),
  ]);
  // Week-end ou semaine passée : pas d'objectif du jour.
  const left = isCurrent ? workdaysLeft(new Date()) : 0;
  return people.map((u) => {
    const weeks = all.get(u.id) ?? new Map<number, Funnel>();
    const past = [1, 2, 3, 4].map((i) => weeks.get(subWeeks(start, i).getTime()) ?? empty());
    const week = weeks.get(start.getTime()) ?? empty();
    const history = sum(past);
    const { rates, real } = ratesOf(history);
    const raw = overrides.find((o) => o.key === demoTargetKey(u.id))?.value;
    const override = raw && Number.isFinite(Number(raw)) && Number(raw) > 0 ? Math.round(Number(raw)) : null;
    const objectives = objectivesFor(past.map((f) => f.demos), rates, override);
    const n = (types: string[]) => doneToday.filter((d) => d.ownerId === u.id && types.includes(d.type)).reduce((a, d) => a + d._count, 0);
    const callsDone = n(["CALL"]);
    const mailsDone = n(["EMAIL", "FOLLOW_UP"]);
    const today = {
      calls: left ? Math.ceil(Math.max(0, objectives.calls - (week.calls - callsDone)) / left) : 0,
      mails: left ? Math.ceil(Math.max(0, objectives.mails - (week.mails - mailsDone)) / left) : 0,
      callsDone,
      mailsDone,
    };
    const base = { userId: u.id, name: u.displayName, week, previous: past[0], history, rates, realRates: real, objectives, today };
    return { ...base, insights: insightsFor(base, isCurrent) };
  });
}

/** Objectif du jour d'une personne (cockpit, créneau d'appels). */
export async function todayObjective(user: { uid: string; displayName: string }): Promise<PersonWeek["today"]> {
  const [me] = await weeklyReview([{ id: user.uid, displayName: user.displayName }]);
  return me.today;
}

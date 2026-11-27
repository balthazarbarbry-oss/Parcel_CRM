import { addDays, addMonths, differenceInCalendarDays, format, parseISO } from "date-fns";
import { fr } from "date-fns/locale";
import type { CalendarEntryType, PipelineStatus } from "@/generated/prisma";
import { calendarEntryTypeLabels, pipelineStatusLabels } from "@/lib/labels";
import type { Tier } from "@/lib/tierRules";

/**
 * Cycle de vente d'un client (page Clients) : une frise par Tier, de la démo au déploiement, et la position de chaque client dessus.
 *   Tier 1 et 2 (et fiches sans Tier) : Call de démo, Test, Attente de pilote, Pilote, Déploiement.
 *   Tier 3 : Call de démo, Test, Déploiement.
 * La position avance avec le temps à l'intérieur de l'étape en cours : 7 jours sur 14 de test, le client est au milieu du test.
 * Les dates viennent de ce qui s'est passé (changement de statut, démo de l'agenda), puis du cycle standard ; `clientPlan` garde celles modifiées à la main.
 * L'étape ne change jamais toute seule : un client qui dépasse sa date reste au bout de l'étape, en retard.
 */
export type StageKey = "DEMO" | "TESTING" | "PILOT_1" | "PILOT_2" | "DEPLOYMENT";
export type TimedStage = Extract<StageKey, "TESTING" | "PILOT_1" | "PILOT_2">;
/** Paramétrage d'un pilote ou d'un déploiement : part du trafic (%), catégorie ou périmètre, point d'entrée. */
export type StageSettings = { traffic?: number; scope?: string; entry?: string };
export type ClientPlan = { [K in TimedStage]?: { start?: string; end?: string } } & {
  note?: string;
  /** En attente de test depuis ce jour (le call de démo par défaut). */
  awaitingSince?: string;
  /** Notes du test (ce qu'il teste, qui l'utilise, ce qui reste à voir). */
  testNotes?: string;
  settings?: Partial<Record<"PILOT_2" | "DEPLOYMENT", StageSettings>>;
};

const TIMED: TimedStage[] = ["TESTING", "PILOT_1", "PILOT_2"];
export const TEST_DAYS = 7;
/** Attente de pilote (après le test) : 3 semaines par défaut. */
export const PILOT_1_DAYS = 21;
/** Tâche de l'agenda posée à la date de fin de test. */
export const TEST_END_NOTE = "Call de fin de test";

/** Nom d'une tâche chez un client : le call de fin de test, sinon son type (un appel n'y est plus un « cold call »). */
export const clientTaskLabel = (e: { type: CalendarEntryType; notes: string | null }) => (e.notes === TEST_END_NOTE ? TEST_END_NOTE : e.type === "CALL" ? "Appel" : calendarEntryTypeLabels[e.type]);

export const STAGE_INFO: Record<StageKey, { label: string; short: string; hint: string }> = {
  DEMO: { label: "Call de démo", short: "Démo", hint: "date du call" },
  TESTING: { label: "Test", short: "Test", hint: "1 semaine" },
  PILOT_1: { label: "Attente de pilote", short: "Attente", hint: "fin du test, décision" },
  PILOT_2: { label: "Pilote", short: "Pilote", hint: "1 mois" },
  DEPLOYMENT: { label: "Déploiement", short: "Déployé", hint: "" },
};

/** Les étapes de la frise et leur largeur (en %) : pas à l'échelle du temps, pour que chaque étape reste lisible, même sur téléphone. */
const FRISES: Record<"short" | "full", { key: StageKey; width: number }[]> = {
  short: [
    { key: "DEMO", width: 20 },
    { key: "TESTING", width: 60 },
    { key: "DEPLOYMENT", width: 20 },
  ],
  full: [
    { key: "DEMO", width: 12 },
    { key: "TESTING", width: 22 },
    { key: "PILOT_1", width: 26 },
    { key: "PILOT_2", width: 26 },
    { key: "DEPLOYMENT", width: 14 },
  ],
};
export const friseOf = (tier: Tier | null) => FRISES[tier === "T3" ? "short" : "full"];

const ORDER: PipelineStatus[] = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT"];
const rank = (s: PipelineStatus) => ORDER.indexOf(s);
const ymd = (d: Date) => format(d, "yyyy-MM-dd");
const later = (a: Date, b: Date) => (a > b ? a : b);
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export type CycleInput = {
  tier: Tier | null;
  status: PipelineStatus;
  plan: ClientPlan;
  /** Date du call de démo (agenda). */
  demoAt: Date | null;
  /** Call de fin de test prévu dans l'agenda : c'est lui qui fait foi (il peut y être déplacé). */
  testCallAt: Date | null;
  /** Dernière entrée dans chaque étape. */
  entered: Partial<Record<PipelineStatus, Date>>;
  now?: Date;
};

export function clientCycle({ tier, status, plan, demoAt, testCallAt, entered, now = new Date() }: CycleInput) {
  const frise = friseOf(tier);
  const dates = {} as Record<TimedStage, { start: Date; end: Date }>;
  let previous = demoAt ?? now;
  for (const key of TIMED) {
    const start = plan[key]?.start ? parseISO(plan[key].start) : rank(status) >= rank(key) ? (entered[key] ?? now) : later(previous, now);
    // Étape passée : sa vraie fin est l'entrée dans l'étape d'après.
    const finished = rank(status) > rank(key) ? ORDER.slice(rank(key) + 1, rank(status) + 1).map((s) => entered[s]).find(Boolean) : null;
    const fixedEnd = (key === "TESTING" ? testCallAt : null) ?? (plan[key]?.end ? parseISO(plan[key].end) : null) ?? finished;
    const end = fixedEnd ?? (key === "TESTING" ? addDays(start, TEST_DAYS) : key === "PILOT_1" ? addDays(start, PILOT_1_DAYS) : addMonths(start, 1));
    dates[key] = { start, end };
    previous = end;
  }
  /** Étape sautée (déployé sans pilote, par exemple) : pas de date à montrer. */
  const skipped = (key: TimedStage) => rank(status) > rank(key) && !entered[key] && !plan[key]?.start;

  const offsetOf = (key: StageKey) => {
    const i = frise.findIndex((s) => s.key === key);
    return frise.slice(0, i).reduce((n, s) => n + s.width, 0);
  };
  const place = (key: StageKey, progress: number) => offsetOf(key) + frise.find((s) => s.key === key)!.width * progress;
  const short = (d: Date) => format(d, "EEE d MMM", { locale: fr });

  let current: StageKey = "DEMO";
  let position = 0;
  let lateDays = 0;
  let label: string;
  if (status === "DEPLOYMENT") {
    current = "DEPLOYMENT";
    position = 100;
    label = entered.DEPLOYMENT ? `Déployé le ${short(entered.DEPLOYMENT)}` : "Déployé";
  } else if (status === "AWAITING_PRODUCTION") {
    // Pilote fini, mise en production à venir : au seuil du déploiement.
    current = "DEPLOYMENT";
    position = place("DEPLOYMENT", 0);
    label = entered.AWAITING_PRODUCTION ? `En attente de production depuis le ${short(entered.AWAITING_PRODUCTION)}` : "En attente de production";
  } else if (status === "STANDBY" || status === "DORMANT") {
    // Pauses : hors de la frise (la date de reprise de contact est la prochaine tâche).
    label = pipelineStatusLabels[status];
  } else if (status === "AWAITING_TEST") {
    position = place("DEMO", 1);
    label = plan.awaitingSince ? `En attente de test depuis le ${short(parseISO(plan.awaitingSince))}` : "Démo faite, test à lancer";
  } else if (status === "DEMO_SCHEDULED") {
    const from = entered.DEMO_SCHEDULED ?? now;
    position = place("DEMO", demoAt && demoAt > from ? clamp((now.getTime() - from.getTime()) / (demoAt.getTime() - from.getTime())) : demoAt ? 1 : 0);
    lateDays = demoAt ? Math.max(0, differenceInCalendarDays(now, demoAt)) : 0;
    label = demoAt ? `Call de démo le ${short(demoAt)} à ${format(demoAt, "HH'h'mm")}` : "Call de démo à dater";
  } else if (TIMED.includes(status as TimedStage) && frise.some((s) => s.key === status)) {
    const key = status as TimedStage;
    current = key;
    const { start, end } = dates[key];
    const total = Math.max(1, differenceInCalendarDays(end, start));
    const day = Math.max(0, differenceInCalendarDays(now, start));
    position = place(key, clamp(day / total));
    lateDays = Math.max(0, differenceInCalendarDays(now, end));
    label = `${STAGE_INFO[key].label} · jour ${Math.min(day, total)} sur ${total}`;
  } else {
    // Pilote d'un Tier 3 (fiche d'avant ce cycle) : l'étape n'est pas sur sa frise, il attend juste avant le déploiement.
    current = "TESTING";
    position = place("DEPLOYMENT", 0);
    label = `${pipelineStatusLabels[status]} (hors cycle Tier 3)`;
  }

  const stages = frise.map((s) => ({
    ...s,
    ...STAGE_INFO[s.key],
    offset: offsetOf(s.key),
    /** Date affichée sous l'étape : le call de démo, ou la fin prévue. */
    date: s.key === "DEMO" ? demoAt : s.key === "DEPLOYMENT" ? (entered.DEPLOYMENT ?? null) : skipped(s.key) ? null : dates[s.key].end,
    state: position >= offsetOf(s.key) + s.width ? ("done" as const) : s.key === current ? ("current" as const) : ("todo" as const),
  }));
  return { stages, current, position: Math.round(position), lateDays, label, dates, testCallConfirmed: !!(testCallAt ?? plan.TESTING?.end) };
}

export const planOf = (raw: unknown): ClientPlan => (raw && typeof raw === "object" ? (raw as ClientPlan) : {});
export const ymdOf = ymd;
export const TIMED_STAGES = TIMED;

export type PlanField = { name: string; label: string; type: "date" | "time"; value: string };

/** Les champs de l'éditeur de cycle d'un client (Clients) : le call de démo s'il est à venir, le test, les pilotes de son Tier. */
export function planFields(cycle: ReturnType<typeof clientCycle>, tier: Tier | null, demoEntryId: string | null, demoAt: Date | null): PlanField[] {
  const date = (name: string, label: string, value: Date): PlanField => ({ name, label, type: "date", value: ymd(value) });
  const fields: PlanField[] = [];
  if (demoEntryId && demoAt) fields.push(date("demo_date", "Call de démo", demoAt), { name: "demo_time", label: "Heure", type: "time", value: format(demoAt, "HH:mm") });
  fields.push(date("TESTING_start", "Début du test", cycle.dates.TESTING.start), date("TESTING_end", "Call de fin de test", cycle.dates.TESTING.end));
  if (tier !== "T3") {
    fields.push(
      date("PILOT_1_start", "Début du pilote 1", cycle.dates.PILOT_1.start),
      date("PILOT_1_end", "Fin du pilote 1", cycle.dates.PILOT_1.end),
      date("PILOT_2_start", "Début du pilote 2", cycle.dates.PILOT_2.start),
      date("PILOT_2_end", "Fin du pilote 2", cycle.dates.PILOT_2.end)
    );
  }
  return fields;
}

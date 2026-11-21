import type { Tier } from "@/lib/tierRules";

/**
 * Schéma de prospection : une seule histoire par personne, où chaque canal prend le relais du précédent (jours ouvrés depuis J0).
 * Le mail ouvre toujours ; 3 mails, 2 appels et 1 WhatsApp par semaine pendant 3 semaines (21 jours au plus), la même cadence pour
 * tous les Tiers. La demande de connexion LinkedIn part avec le premier mail et ne compte pas comme un contact :
 *   semaine 1 : J0 mail 1 + demande LinkedIn · J+1 mail 2 · J+2 appel 1 · J+3 WhatsApp 1 · J+4 mail 3 + appel 2
 *   semaine 2 : J+5 mail 4 · J+6 appel 3 + message LinkedIn · J+7 mail 5 · J+8 appel 4 + WhatsApp 2 · J+9 mail 6
 *   semaine 3 : J+10 mail 7 · J+11 appel 5 + message LinkedIn · J+12 mail 8 · J+13 appel 6 + WhatsApp 3 · J+14 mail 9 (clôture)
 * Garde-fous (reroute.ts) : rien sur les autres canaux tant que le premier mail n'est pas parti, jamais deux messages écrits le même
 * jour à la même personne. Les relances citent le contact précédent (variable [Fil rouge]).
 * Chaque Tier a le sien (TIER_DAYS : les jours par défaut, réglables dans Gestion › Cycle de vente) ; une fiche sans Tier suit le Tier 2.
 * Les canaux dépendent les uns des autres : une personne jointe ou une réponse arrête les autres canaux. Sans aucune réponse, à la fin
 * des canaux : pause de 3 semaines, puis un nouveau J0. Chaque tâche porte son étape (cycleStage). Les étapes se changent ici, leurs jours dans Gestion.
 */
export type CycleChannel = "CALL" | "LINKEDIN" | "EMAIL" | "WHATSAPP";
export type CycleStage =
  | "COLD_CALL" | "COLD_CALL_2" | "COLD_CALL_3" | "COLD_CALL_4" | "COLD_CALL_5" | "COLD_CALL_6"
  | "WHATSAPP_1" | "WHATSAPP_2" | "WHATSAPP_3" | "LINKEDIN_1" | "LINKEDIN_2" | "LINKEDIN_3"
  | "MAIL_1" | "MAIL_2" | "MAIL_3" | "MAIL_4" | "MAIL_5" | "MAIL_6" | "MAIL_7" | "MAIL_8" | "MAIL_9";

export const CYCLE: { key: CycleStage; label: string; channel: CycleChannel; day: number }[] = [
  { key: "COLD_CALL", label: "Cold call", channel: "CALL", day: 2 },
  { key: "COLD_CALL_2", label: "Cold call 2", channel: "CALL", day: 4 },
  { key: "COLD_CALL_3", label: "Cold call 3", channel: "CALL", day: 6 },
  { key: "COLD_CALL_4", label: "Cold call 4", channel: "CALL", day: 8 },
  { key: "COLD_CALL_5", label: "Cold call 5", channel: "CALL", day: 11 },
  { key: "COLD_CALL_6", label: "Cold call 6", channel: "CALL", day: 13 },
  { key: "WHATSAPP_1", label: "WhatsApp", channel: "WHATSAPP", day: 3 },
  { key: "WHATSAPP_2", label: "WhatsApp 2", channel: "WHATSAPP", day: 8 },
  { key: "WHATSAPP_3", label: "WhatsApp 3", channel: "WHATSAPP", day: 13 },
  { key: "LINKEDIN_1", label: "LinkedIn 1", channel: "LINKEDIN", day: 0 },
  { key: "LINKEDIN_2", label: "LinkedIn 2", channel: "LINKEDIN", day: 6 },
  { key: "LINKEDIN_3", label: "LinkedIn 3", channel: "LINKEDIN", day: 11 },
  { key: "MAIL_1", label: "Mail 1", channel: "EMAIL", day: 0 },
  { key: "MAIL_2", label: "Mail 2", channel: "EMAIL", day: 1 },
  { key: "MAIL_3", label: "Mail 3", channel: "EMAIL", day: 4 },
  { key: "MAIL_4", label: "Mail 4", channel: "EMAIL", day: 5 },
  { key: "MAIL_5", label: "Mail 5", channel: "EMAIL", day: 7 },
  { key: "MAIL_6", label: "Mail 6", channel: "EMAIL", day: 9 },
  { key: "MAIL_7", label: "Mail 7", channel: "EMAIL", day: 10 },
  { key: "MAIL_8", label: "Mail 8", channel: "EMAIL", day: 12 },
  { key: "MAIL_9", label: "Mail 9", channel: "EMAIL", day: 14 },
];
export type TierDays = Record<Tier, Partial<Record<CycleStage, number>>>;
/** Schéma par défaut de chaque Tier : le jour de chacune de ses étapes ; une étape absente n'existe pas pour ce Tier (son canal s'arrête avant). */
/** La même cadence pour tous les Tiers (les jours restent réglables par Tier dans Gestion › Cycle de vente). */
const DAYS = Object.fromEntries(CYCLE.map((s) => [s.key, s.day])) as Record<CycleStage, number>;
export const TIER_DAYS: TierDays = { T1: { ...DAYS }, T2: { ...DAYS }, T3: { ...DAYS } };
export const MEETING_LABEL = "Meeting booké";
/** Les trois canaux du schéma, dans l'ordre d'affichage. */
export const LANES: CycleChannel[] = ["CALL", "WHATSAPP", "LINKEDIN", "EMAIL"];
export const LANE_LABELS: Record<CycleChannel, string> = { CALL: "Cold call", WHATSAPP: "WhatsApp", LINKEDIN: "LinkedIn", EMAIL: "Mailing" };

/** Sans aucune réponse à la fin des trois canaux : l'entreprise est cachée ces jours-là, puis le schéma repart (nouveau J0). */
export const SNOOZE_DAYS = 21;
/** Intéressé sans date de démo : « En attente », relance au bout de ces jours ouvrés. */
export const STAND_BY_DAYS = 4;

const KEYS = new Set<string>(CYCLE.map((s) => s.key));
export const isCycleStage = (v: unknown): v is CycleStage => typeof v === "string" && KEYS.has(v);
export const stageDef = (stage: CycleStage) => CYCLE.find((s) => s.key === stage)!;
export const stageLabel = (stage: CycleStage | null | undefined) => (stage ? stageDef(stage).label : null);
export const stageIndex = (stage: CycleStage) => CYCLE.findIndex((s) => s.key === stage);
/** Jours en vigueur : ceux réglés dans Gestion (chargés côté serveur par cycleDays.ts), sinon ceux par défaut. */
let tierDays: TierDays = TIER_DAYS;
export const setTierDays = (days: TierDays) => {
  tierDays = days;
};
export const currentTierDays = () => tierDays;
/** Jour le plus lointain qu'on peut régler pour une étape. */
export const MAX_STAGE_DAY = 90;
/** Jour d'une étape pour ce Tier (une fiche sans Tier suit le Tier 2, le schéma complet). */
export const stageDay = (stage: CycleStage, tier?: Tier | null) => tierDays[tier ?? "T2"][stage] ?? stageDef(stage).day;
/** Étapes d'un canal pour ce Tier, à ses jours. */
export const laneStages = (channel: CycleChannel, tier?: Tier | null) =>
  CYCLE.filter((s) => s.channel === channel && (!tier || s.key in TIER_DAYS[tier])).map((s) => ({ ...s, day: stageDay(s.key, tier) }));
/** Étape suivante du même canal pour ce Tier (null : le canal est fini). Une fiche passée à un autre Tier reprend à l'étape d'après dans son nouveau schéma. */
export const nextInLane = (stage: CycleStage, tier?: Tier | null): CycleStage | null =>
  laneStages(stageDef(stage).channel, tier).find((s) => stageIndex(s.key) > stageIndex(stage))?.key ?? null;

/** Étape d'un modèle comme dans le cockpit : celle qu'il porte, sinon celle que donne son nom (« Mail 2 », « LinkedIn 1 »…). */
export const templateStage = (t: { stage: string | null; name: string }, channel: string): CycleStage | null =>
  isCycleStage(t.stage) ? t.stage : (CYCLE.find((s) => s.channel === channel && stageNamePattern(s.label).test(t.name))?.key ?? null);

/** Les mails du schéma comme on les envoie : le premier mail, puis les relances. */
export const MAIL_STEP_LABELS: Record<Extract<CycleStage, `MAIL_${number}`>, string> = {
  MAIL_1: "Mail 1",
  MAIL_2: "Relance 1",
  MAIL_3: "Relance 2",
  MAIL_4: "Relance 3",
  MAIL_5: "Relance 4",
  MAIL_6: "Relance 5",
  MAIL_7: "Relance 6",
  MAIL_8: "Relance 7",
  MAIL_9: "Relance 8",
};
export const MAIL_STEPS = Object.keys(MAIL_STEP_LABELS) as (keyof typeof MAIL_STEP_LABELS)[];

/** Numéro de relance d'un mail du schéma (Mail 1 = 0, Mail 2 = 1…) : modèles et libellés « Relance n° » s'en servent. */
export const mailFollowUp = (stage: CycleStage) => Math.max(0, laneStages("EMAIL").findIndex((s) => s.key === stage));

export type Reach = { CALL: boolean; EMAIL: boolean; LINKEDIN: boolean; WHATSAPP: boolean };
/** Premières étapes du schéma sur chaque canal joignable. */
export const startStages = (can: Reach) => LANES.filter((c) => can[c]).map((c) => laneStages(c)[0].key);
/** Étape montrée pour une fiche pas encore lancée : la première dans le temps (le mail, s'il peut partir). */
export const firstStage = (can: Reach) => [...startStages(can)].sort((a, b) => stageDay(a) - stageDay(b))[0] ?? null;

/**
 * Étape d'une tâche : celle qu'elle porte, sinon déduite (tâches d'avant le schéma) : appel = Cold call, mail = Mail 1 à 4 selon sa relance,
 * demande de connexion LinkedIn = LinkedIn 1. null : pas une étape du schéma (démo, autre tâche LinkedIn…).
 */
export function stageOfEntry(e: { type: string; followUpNumber: number; cycleStage?: string | null; notes?: string | null }): CycleStage | null {
  if (isCycleStage(e.cycleStage)) return e.cycleStage;
  if (e.type === "CALL") return "COLD_CALL";
  if (e.type === "WHATSAPP") return "WHATSAPP_1";
  if (e.type === "EMAIL" || e.type === "FOLLOW_UP") return MAIL_STEPS[Math.min(Math.max(e.followUpNumber, 0), MAIL_STEPS.length - 1)];
  if (e.type === "LINKEDIN" && e.notes === "Envoyer la demande de connexion LinkedIn") return "LINKEDIN_1";
  return null;
}

/** Une étape puis celles d'avant sur son canal, de la plus proche à la première (libellés) : sans modèle pour « Cold call 5 », on prend celui du « Cold call 4 »… */
export const stageLabelsBack = (label: string) => {
  const def = CYCLE.find((s) => s.label === label);
  return def ? CYCLE.filter((s) => s.channel === def.channel && stageIndex(s.key) <= stageIndex(def.key)).map((s) => s.label).reverse() : [label];
};

/** Un modèle porte le nom d'une étape (« Cold call » mais pas « Cold call 2 ») : c'est lui qui est proposé à cette étape. */
export const stageNamePattern = (label: string) => new RegExp(`(^|[^\\p{L}\\d])${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\s*\\d)`, "iu");

/** Entreprise en pause (« pas intéressé », fin de cycle) : cachée des listes et du tableau jusqu'à cette date. */
export const isSnoozed = (snoozedUntil: Date | null | undefined, now = Date.now()) => !!snoozedUntil && snoozedUntil.getTime() > now;

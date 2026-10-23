/**
 * Schéma de prospection : trois canaux en parallèle dès J0, chacun avec ses étapes datées depuis J0 (jours ouvrés) :
 *   Cold call : appel 1 (J0) → appel 2 (J+1) → appel 3 (J+3)
 *   LinkedIn  : message 1 (J0, demande de connexion) → message 2 (J+3) → message 3 (J+7)
 *   Mailing   : mail 1 (J0) → mail 2 (J+2) → mail 3 (J+5) → mail 4 (J+7)
 *   WhatsApp  : un message (J+1, niveau A, vers un 06/07), sans relance
 * Les canaux dépendent les uns des autres : une personne jointe ou une réponse arrête les autres canaux. Sans aucune réponse, à la fin
 * des trois canaux : pause de 3 semaines, puis un nouveau J0. Chaque tâche porte son étape (cycleStage). Le schéma se change ici.
 */
export type CycleChannel = "CALL" | "LINKEDIN" | "EMAIL" | "WHATSAPP";
export type CycleStage = "COLD_CALL" | "COLD_CALL_2" | "COLD_CALL_3" | "WHATSAPP_1" | "LINKEDIN_1" | "LINKEDIN_2" | "LINKEDIN_3" | "MAIL_1" | "MAIL_2" | "MAIL_3" | "MAIL_4";

export const CYCLE: { key: CycleStage; label: string; channel: CycleChannel; day: number }[] = [
  { key: "COLD_CALL", label: "Cold call", channel: "CALL", day: 0 },
  { key: "COLD_CALL_2", label: "Cold call 2", channel: "CALL", day: 1 },
  { key: "COLD_CALL_3", label: "Cold call 3", channel: "CALL", day: 3 },
  { key: "WHATSAPP_1", label: "WhatsApp", channel: "WHATSAPP", day: 1 },
  { key: "LINKEDIN_1", label: "LinkedIn 1", channel: "LINKEDIN", day: 0 },
  { key: "LINKEDIN_2", label: "LinkedIn 2", channel: "LINKEDIN", day: 3 },
  { key: "LINKEDIN_3", label: "LinkedIn 3", channel: "LINKEDIN", day: 7 },
  { key: "MAIL_1", label: "Mail 1", channel: "EMAIL", day: 0 },
  { key: "MAIL_2", label: "Mail 2", channel: "EMAIL", day: 2 },
  { key: "MAIL_3", label: "Mail 3", channel: "EMAIL", day: 5 },
  { key: "MAIL_4", label: "Mail 4", channel: "EMAIL", day: 7 },
];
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
export const laneStages = (channel: CycleChannel) => CYCLE.filter((s) => s.channel === channel);
/** Étape suivante du même canal (null : le canal est fini). */
export const nextInLane = (stage: CycleStage): CycleStage | null => {
  const lane = laneStages(stageDef(stage).channel);
  return lane[lane.findIndex((s) => s.key === stage) + 1]?.key ?? null;
};

/** Les mails du schéma comme on les envoie : le premier mail, puis les relances. */
export const MAIL_STEP_LABELS: Record<"MAIL_1" | "MAIL_2" | "MAIL_3" | "MAIL_4", string> = { MAIL_1: "Mail 1", MAIL_2: "Relance 1", MAIL_3: "Relance 2", MAIL_4: "Relance 3" };
export const MAIL_STEPS = Object.keys(MAIL_STEP_LABELS) as (keyof typeof MAIL_STEP_LABELS)[];

/** Numéro de relance d'un mail du schéma (Mail 1 = 0, Mail 2 = 1…) : modèles et libellés « Relance n° » s'en servent. */
export const mailFollowUp = (stage: CycleStage) => Math.max(0, laneStages("EMAIL").findIndex((s) => s.key === stage));

export type Reach = { CALL: boolean; EMAIL: boolean; LINKEDIN: boolean; WHATSAPP: boolean };
/** Premières étapes du schéma (J0) sur chaque canal joignable. */
export const startStages = (can: Reach) => LANES.filter((c) => can[c]).map((c) => laneStages(c)[0].key);
/** Étape montrée pour une fiche pas encore lancée : la première du premier canal joignable. */
export const firstStage = (can: Reach) => startStages(can)[0] ?? null;

/**
 * Étape d'une tâche : celle qu'elle porte, sinon déduite (tâches d'avant le schéma) : appel = Cold call, mail = Mail 1 à 4 selon sa relance,
 * demande de connexion LinkedIn = LinkedIn 1. null : pas une étape du schéma (démo, autre tâche LinkedIn…).
 */
export function stageOfEntry(e: { type: string; followUpNumber: number; cycleStage?: string | null; notes?: string | null }): CycleStage | null {
  if (isCycleStage(e.cycleStage)) return e.cycleStage;
  if (e.type === "CALL") return "COLD_CALL";
  if (e.type === "WHATSAPP") return "WHATSAPP_1";
  if (e.type === "EMAIL" || e.type === "FOLLOW_UP") return (["MAIL_1", "MAIL_2", "MAIL_3", "MAIL_4"] as const)[Math.min(Math.max(e.followUpNumber, 0), 3)];
  if (e.type === "LINKEDIN" && e.notes === "Envoyer la demande de connexion LinkedIn") return "LINKEDIN_1";
  return null;
}

/** Un modèle porte le nom d'une étape (« Cold call » mais pas « Cold call 2 ») : c'est lui qui est proposé à cette étape. */
export const stageNamePattern = (label: string) => new RegExp(`(^|[^\\p{L}\\d])${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\s*\\d)`, "iu");

/** Entreprise en pause (« pas intéressé », fin de cycle) : cachée des listes et du tableau jusqu'à cette date. */
export const isSnoozed = (snoozedUntil: Date | null | undefined, now = Date.now()) => !!snoozedUntil && snoozedUntil.getTime() > now;

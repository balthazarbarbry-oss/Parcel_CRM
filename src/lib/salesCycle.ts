/**
 * Cycle de vente des prospects : Cold call → Mail 1 → Cold call 2 → Mail 2 → Mail 3 → Mail 4 → Meeting booké (ou pause de 3 semaines et retour en Cold call).
 * Chaque tâche de prospection porte son étape (cycleStage) ; l'étape d'une entreprise est celle de sa prochaine tâche.
 * Le cycle se change ici (étapes, délais) : pages Listes et Cycle, cockpit et fiche suivent.
 */
export type CycleStage = "COLD_CALL" | "MAIL_1" | "COLD_CALL_2" | "MAIL_2" | "MAIL_3" | "MAIL_4";
export type CycleChannel = "CALL" | "EMAIL";

export const CYCLE: { key: CycleStage; label: string; channel: CycleChannel }[] = [
  { key: "COLD_CALL", label: "Cold call", channel: "CALL" },
  { key: "MAIL_1", label: "Mail 1", channel: "EMAIL" },
  { key: "COLD_CALL_2", label: "Cold call 2", channel: "CALL" },
  { key: "MAIL_2", label: "Mail 2", channel: "EMAIL" },
  { key: "MAIL_3", label: "Mail 3", channel: "EMAIL" },
  { key: "MAIL_4", label: "Mail 4", channel: "EMAIL" },
];
export const MEETING_LABEL = "Meeting booké";

/** Appels sans réponse dans une étape d'appel avant de passer au mail suivant. */
export const NO_ANSWER_TRIES = 3;
/** Jours ouvrés avant le nouvel essai d'appel, et entre deux étapes. */
export const RETRY_DAYS = 2;
export const STEP_DAYS = 2;
/** « Pas intéressé » ou fin du cycle sans meeting : l'entreprise est cachée ces jours-là, puis revient en Cold call. */
export const SNOOZE_DAYS = 21;

const KEYS = new Set<string>(CYCLE.map((s) => s.key));
export const isCycleStage = (v: unknown): v is CycleStage => typeof v === "string" && KEYS.has(v);
export const stageDef = (stage: CycleStage) => CYCLE.find((s) => s.key === stage)!;
export const stageLabel = (stage: CycleStage | null | undefined) => (stage ? stageDef(stage).label : null);
export const stageIndex = (stage: CycleStage) => CYCLE.findIndex((s) => s.key === stage);

/** Numéro de relance d'un mail du cycle (Mail 1 = 0, Mail 2 = 1, Mail 3 = 2) : modèles et libellés « Relance n° » s'en servent. */
export const mailFollowUp = (stage: CycleStage) => CYCLE.filter((s, i) => s.channel === "EMAIL" && i < stageIndex(stage)).length;

/**
 * Étape d'une tâche : celle qu'elle porte, sinon déduite (tâches créées avant le cycle) : appel = Cold call, mail = Mail 1, 2 ou 3 selon sa relance.
 * null : pas une étape du cycle (LinkedIn, démo…).
 */
export function stageOfEntry(e: { type: string; followUpNumber: number; cycleStage?: string | null }): CycleStage | null {
  if (isCycleStage(e.cycleStage)) return e.cycleStage;
  if (e.type === "CALL") return "COLD_CALL";
  if (e.type === "EMAIL" || e.type === "FOLLOW_UP") return (["MAIL_1", "MAIL_2", "MAIL_3", "MAIL_4"] as const)[Math.min(Math.max(e.followUpNumber, 0), 3)];
  return null;
}

export type Reach = { CALL: boolean; EMAIL: boolean };

/** Première étape faisable à partir de `from` (incluse) : un appel demande un numéro, un mail une adresse. null : plus rien de faisable. */
export function reachableFrom(from: number, can: Reach): CycleStage | null {
  return CYCLE.slice(Math.max(0, from)).find((s) => can[s.channel])?.key ?? null;
}
/** Étape de départ d'une entreprise jamais prospectée. */
export const firstStage = (can: Reach) => reachableFrom(0, can);
/** Étape qui suit (null : fin du cycle). */
export const nextStage = (stage: CycleStage, can: Reach) => reachableFrom(stageIndex(stage) + 1, can);
/** Prochaine étape de mail après une étape d'appel (« veut un mail », appels sans réponse). */
export const nextMailStage = (stage: CycleStage) => CYCLE.slice(stageIndex(stage) + 1).find((s) => s.channel === "EMAIL")?.key ?? null;

/** Un modèle porte le nom d'une étape (« Cold call » mais pas « Cold call 2 ») : c'est lui qui est proposé à cette étape. */
export const stageNamePattern = (label: string) => new RegExp(`(^|[^\\p{L}\\d])${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\s*\\d)`, "iu");

/** Entreprise en pause (« pas intéressé », fin de cycle) : cachée des listes et du tableau jusqu'à cette date. */
export const isSnoozed = (snoozedUntil: Date | null | undefined, now = Date.now()) => !!snoozedUntil && snoozedUntil.getTime() > now;

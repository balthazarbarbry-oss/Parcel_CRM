import type { CalendarEntryType } from "@/generated/prisma";

/**
 * Séquence de prospection par canal, en jours après le premier contact (J0) :
 * 4 mails (J0, J+2, J+5, J+7), 3 messages LinkedIn (J0, J+3, J+7), 5 appels (J0, J+2, J+4, J+7, J+10).
 * Sans réponse une fois toutes les séquences terminées, l'entreprise passe en « Perdu ».
 */
export const SEQUENCE_DAYS = {
  EMAIL: [0, 2, 5, 7],
  LINKEDIN: [0, 3, 7],
  CALL: [0, 2, 4, 7, 10],
} as const;

const gaps = (days: readonly number[]) => days.slice(1).map((d, i) => d - days[i]);

/** Délais (en jours) avant chaque relance, par canal. Index 0 = 1ère relance, etc. */
export const FOLLOW_UP_DELAYS: Partial<Record<CalendarEntryType, number[]>> = {
  EMAIL: gaps(SEQUENCE_DAYS.EMAIL),
  LINKEDIN: gaps(SEQUENCE_DAYS.LINKEDIN),
  CALL: gaps(SEQUENCE_DAYS.CALL),
};

export function canFollowUp(type: CalendarEntryType, followUpNumber: number) {
  const delays = FOLLOW_UP_DELAYS[type];
  return delays != null && followUpNumber < delays.length;
}

/** Couleur de la pastille de relance : 1ère = bleu, 2ème = jaune, 3ème = orange, 4ème et + = rouge. */
export const FOLLOW_UP_COLORS: Record<number, string> = {
  1: "bg-blue-500",
  2: "bg-yellow-400",
  3: "bg-orange-500",
};
export const FOLLOW_UP_COLOR_FALLBACK = "bg-red-500";

export function followUpColor(n: number) {
  return FOLLOW_UP_COLORS[n] ?? FOLLOW_UP_COLOR_FALLBACK;
}

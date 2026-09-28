import type { CalendarEntryType } from "@/generated/prisma";

/** Délais (en jours) avant chaque relance, par canal. Index 0 = 1ère relance, etc. */
export const FOLLOW_UP_DELAYS: Partial<Record<CalendarEntryType, number[]>> = {
  EMAIL: [3, 5, 7],
  LINKEDIN: [3, 5, 7],
  CALL: [2, 5],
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

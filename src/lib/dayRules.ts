import { MINUTES_PER_TASK } from "@/lib/agendaPlan";
import type { Channel } from "@/lib/outcomes";

/** Règles de la journée de prospection, sans accès à la base (utilisables aussi dans le navigateur). */
export type Mix = Record<Channel, number>;
/** Plafond de prospection par jour, pour tout le monde. */
export const MAX_PROSPECT_HOURS = 8;
/** Pas de prospection après cette heure. */
export const LATEST_END = "19:00";
/** Pause déjeuner : pas de prospection. */
export const LUNCH = { start: "12:00", end: "13:00" };
export const DEFAULT_MIX: Mix = { CALL: 60, EMAIL: 20, LINKEDIN: 20 };
export const CHANNELS: Channel[] = ["CALL", "EMAIL", "LINKEDIN"];

/** Parts du mix en entiers qui font 100 (mix par défaut si tout est à zéro). */
export function normalizeMix(raw: Partial<Record<Channel, unknown>> | null | undefined): Mix {
  const v = CHANNELS.map((c) => {
    const n = Math.round(Number(raw?.[c]));
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
  });
  const sum = v.reduce((a, b) => a + b, 0);
  if (!sum) return { ...DEFAULT_MIX };
  const scaled = v.map((n) => Math.round((n * 100) / sum));
  scaled[scaled.indexOf(Math.max(...scaled))] += 100 - scaled.reduce((a, b) => a + b, 0);
  return { CALL: scaled[0], EMAIL: scaled[1], LINKEDIN: scaled[2] };
}

/** Minutes de chaque canal dans un budget de `minutes`, selon le mix. */
export const channelMinutes = (minutes: number, mix: Mix): Mix => ({
  CALL: (minutes * mix.CALL) / 100,
  EMAIL: (minutes * mix.EMAIL) / 100,
  LINKEDIN: (minutes * mix.LINKEDIN) / 100,
});

/** Nombre de tâches par canal pour remplir `minutes` de prospection selon le mix (estimations de durée de lib/agendaPlan). */
export function tasksForMinutes(minutes: number, mix: Mix): Mix {
  const m = channelMinutes(minutes, mix);
  return {
    CALL: Math.floor(m.CALL / MINUTES_PER_TASK.CALL),
    EMAIL: Math.floor(m.EMAIL / MINUTES_PER_TASK.EMAIL),
    LINKEDIN: Math.floor(m.LINKEDIN / MINUTES_PER_TASK.LINKEDIN),
  };
}

/**
 * Nouveaux prospects à ajouter : le temps déjà pris par les tâches dues est retiré du budget, le reste va aux canaux selon le mix
 * (un canal déjà rempli par ses relances ne prend pas plus ; si le reste ne suffit pas, chaque canal est réduit d'autant).
 */
export function toAdd(budgetMinutes: number, mix: Mix, due: Record<Channel, number>): Record<Channel, number> {
  const per = MINUTES_PER_TASK;
  const remaining = budgetMinutes - CHANNELS.reduce((sum, c) => sum + due[c] * per[c], 0);
  const out: Record<Channel, number> = { CALL: 0, EMAIL: 0, LINKEDIN: 0 };
  if (remaining <= 0) return out;
  const share = channelMinutes(budgetMinutes, mix);
  const desired = CHANNELS.map((c) => Math.max(0, share[c] - due[c] * per[c]));
  const total = desired.reduce((a, b) => a + b, 0);
  const scale = total > remaining ? remaining / total : 1;
  CHANNELS.forEach((c, i) => (out[c] = Math.floor((desired[i] * scale) / per[c])));
  return out;
}

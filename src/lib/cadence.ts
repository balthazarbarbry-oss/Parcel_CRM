import { prisma } from "@/lib/prisma";
import { SEQUENCE_DAYS } from "@/lib/followUps";
import type { Channel } from "@/lib/outcomes";

/**
 * Cadence de prospection de l'équipe : l'ordre et le rythme des étapes d'une séquence, tous canaux confondus.
 * Exemple (cadence conseillée) : mail J0, LinkedIn J+2, appel J+4, relance mail J+7…
 *
 * - « cadence » : le premier contact d'une entreprise fixe J0 ; les autres canaux démarrent à leur jour à eux (décalés d'après le canal
 *   du premier contact), et chaque relance d'un canal tombe à l'écart prévu entre ses étapes. Une réponse arrête tout, comme avant.
 * - « parallel » : l'ancien fonctionnement (tous les canaux démarrent le lendemain, relances selon SEQUENCE_DAYS).
 *
 * Rangée dans Setting (clé « cadence ») : pas de migration.
 */
export type CadenceStep = { day: number; channel: Channel };
export type Cadence = { mode: "cadence" | "parallel"; steps: CadenceStep[] };

const KEY = "cadence";
const CHANNELS: Channel[] = ["EMAIL", "LINKEDIN", "CALL"];
export const MAX_DAY = 60;

export const RECOMMENDED_STEPS: CadenceStep[] = [
  { day: 0, channel: "EMAIL" },
  { day: 2, channel: "LINKEDIN" },
  { day: 4, channel: "CALL" },
  { day: 7, channel: "EMAIL" },
  { day: 9, channel: "CALL" },
  { day: 11, channel: "LINKEDIN" },
  { day: 14, channel: "EMAIL" },
  { day: 16, channel: "CALL" },
];

/** Les étapes de l'ancien fonctionnement, pour les afficher (tous les canaux à J0, relances selon SEQUENCE_DAYS). */
export const PARALLEL_STEPS: CadenceStep[] = CHANNELS.flatMap((channel) => SEQUENCE_DAYS[channel].map((day) => ({ day, channel })));

export const DEFAULT_CADENCE: Cadence = { mode: "cadence", steps: RECOMMENDED_STEPS };

export function normalizeSteps(raw: unknown): CadenceStep[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((s) => ({ day: Math.round(Number((s as CadenceStep)?.day)), channel: String((s as CadenceStep)?.channel) as Channel }))
    .filter((s) => Number.isFinite(s.day) && s.day >= 0 && s.day <= MAX_DAY && CHANNELS.includes(s.channel))
    .sort((a, b) => a.day - b.day || CHANNELS.indexOf(a.channel) - CHANNELS.indexOf(b.channel))
    .filter((s, i, arr) => i === 0 || s.day !== arr[i - 1].day || s.channel !== arr[i - 1].channel)
    .slice(0, 30);
}

export async function getCadence(): Promise<Cadence> {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  if (!row) return DEFAULT_CADENCE;
  try {
    const v = JSON.parse(row.value) as Partial<Cadence>;
    const steps = normalizeSteps(v.steps);
    return { mode: v.mode === "parallel" ? "parallel" : "cadence", steps: steps.length ? steps : RECOMMENDED_STEPS };
  } catch {
    return DEFAULT_CADENCE;
  }
}

export async function saveCadence(c: Cadence) {
  const steps = normalizeSteps(c.steps);
  if (c.mode === "cadence" && !steps.length) throw new Error("Ajoute au moins une étape");
  const value = JSON.stringify({ mode: c.mode === "parallel" ? "parallel" : "cadence", steps });
  await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/** Jours de la cadence pour un canal (vide : le canal n'est pas utilisé par la cadence). */
export const channelDays = (c: Cadence, channel: Channel) => c.steps.filter((s) => s.channel === channel).map((s) => s.day);

/** Délais avant chaque relance d'un canal (écarts entre ses étapes), comme FOLLOW_UP_DELAYS. */
export function relanceDelays(c: Cadence, channel: Channel): number[] {
  const days = channelDays(c, channel);
  return days.slice(1).map((d, i) => Math.max(1, d - days[i]));
}

/**
 * Dans combien de jours démarrer un canal, sachant que le premier contact a eu lieu par `firstChannel` il y a `elapsedDays` jours.
 * Les écarts de la cadence sont gardés, quel que soit le canal par lequel l'entreprise a été contactée en premier.
 * null : le canal ne fait pas partie de la cadence.
 */
export function startOffset(c: Cadence, channel: Channel, firstChannel: Channel | null, elapsedDays: number): number | null {
  const days = channelDays(c, channel);
  if (!days.length) return null;
  const firstDays = firstChannel ? channelDays(c, firstChannel) : [];
  const ref = firstDays.length ? firstDays[0] : 0;
  return Math.max(1, Math.abs(days[0] - ref) - Math.max(0, elapsedDays));
}

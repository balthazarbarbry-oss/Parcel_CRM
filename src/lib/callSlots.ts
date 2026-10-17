/**
 * Créneaux d'appels fixes de l'équipe (deux par jour par défaut) : les appels se font en bloc, aux heures où l'on décroche le plus.
 * Pendant un créneau, la barre du haut affiche « Créneau d'appels » et mène à la file d'appels (niveau A, mobiles d'abord).
 * Réglés dans Gestion › Cycle de vente. Fonctions pures, utilisables à l'écran.
 */
export type Slot = { start: string; end: string };
export const CALL_SLOTS_KEY = "call-slots";
export const DEFAULT_SLOTS: Slot[] = [
  { start: "10:00", end: "11:30" },
  { start: "14:00", end: "15:30" },
];

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** « 10:00-11:30,14:00-15:30 » → créneaux valides, dans l'ordre ; rien de valable : créneaux par défaut. */
export function parseSlots(raw: string | null | undefined): Slot[] {
  if (raw == null) return DEFAULT_SLOTS;
  const slots = raw
    .split(",")
    .map((part) => part.trim().split("-").map((x) => x.trim()))
    .filter(([a, b]) => HHMM.test(a ?? "") && HHMM.test(b ?? "") && minutes(a) < minutes(b))
    .map(([start, end]) => ({ start, end }))
    .sort((a, b) => minutes(a.start) - minutes(b.start));
  return raw.trim() === "" ? [] : slots.length ? slots : DEFAULT_SLOTS;
}
export const formatSlots = (slots: Slot[]) => slots.map((s) => `${s.start}-${s.end}`).join(",");

const nowMinutes = (d: Date) => d.getHours() * 60 + d.getMinutes();
/** Créneau en cours (ou null). */
export const slotAt = (slots: Slot[], d: Date) => slots.find((s) => minutes(s.start) <= nowMinutes(d) && nowMinutes(d) < minutes(s.end)) ?? null;
/** Prochain créneau de la journée (ou null). */
export const nextSlot = (slots: Slot[], d: Date) => slots.find((s) => minutes(s.start) > nowMinutes(d)) ?? null;
/** Minutes avant le début d'un créneau. */
export const minutesUntil = (s: Slot, d: Date) => minutes(s.start) - nowMinutes(d);

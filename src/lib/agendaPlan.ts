import type { Channel } from "@/lib/outcomes";

/**
 * Créneaux conseillés pour la prospection du jour, posés dans le temps libre de l'agenda (entre les démos, rendez-vous et événements Google).
 * Les appels d'abord (le matin, quand on décroche le plus), puis les mails et LinkedIn ; une session ne dépasse pas 90 min, le reste
 * passe dans le créneau libre suivant. Rien avant l'heure actuelle quand on regarde aujourd'hui, et pas plus de `maxMinutes` au total (8 h).
 */
export type Busy = { start: Date; end: Date };
export type Block = { channel: Channel; start: Date; end: Date; count: number };

/** Minutes par tâche (mêmes estimations que les sessions d'Aujourd'hui). */
export const MINUTES_PER_TASK: Record<Channel, number> = { CALL: 5, EMAIL: 1, LINKEDIN: 1, WHATSAPP: 1 };
const MAX_BLOCK_MIN = 90;
const MIN_BLOCK_MIN = 15;
const ORDER: Channel[] = ["CALL", "WHATSAPP", "EMAIL", "LINKEDIN"];

const roundUp = (d: Date, minutes = 5) => new Date(Math.ceil(d.getTime() / (minutes * 60_000)) * minutes * 60_000);

/** Créneaux libres entre `from` et `to`, en retirant les plages occupées (fusionnées). */
export function freeSlots(from: Date, to: Date, busy: Busy[]): Busy[] {
  const sorted = busy
    .map((b) => ({ start: Math.max(b.start.getTime(), from.getTime()), end: Math.min(b.end.getTime(), to.getTime()) }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);
  const out: Busy[] = [];
  let cursor = from.getTime();
  for (const b of sorted) {
    if (b.start > cursor) out.push({ start: new Date(cursor), end: new Date(b.start) });
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < to.getTime()) out.push({ start: new Date(cursor), end: to });
  return out;
}

export function suggestBlocks(opts: { from: Date; to: Date; busy: Busy[]; due: Record<Channel, number>; now?: Date; maxMinutes?: number }): Block[] {
  const start = opts.now && opts.now > opts.from ? roundUp(opts.now) : opts.from;
  const slots = freeSlots(start, opts.to, opts.busy).map((s) => ({ ...s }));
  const left: Record<Channel, number> = { ...opts.due };
  const blocks: Block[] = [];
  let budget = opts.maxMinutes ?? Infinity;
  for (const slot of slots) {
    let cursor = slot.start.getTime();
    for (const channel of ORDER) {
      while (left[channel] > 0) {
        const room = Math.min((slot.end.getTime() - cursor) / 60_000, budget);
        if (room < MIN_BLOCK_MIN) break;
        const per = MINUTES_PER_TASK[channel];
        const count = Math.min(left[channel], Math.floor(Math.min(room, MAX_BLOCK_MIN) / per));
        if (count <= 0) break;
        const minutes = Math.max(MIN_BLOCK_MIN, Math.ceil((count * per) / 5) * 5);
        const end = Math.min(cursor + minutes * 60_000, slot.end.getTime());
        blocks.push({ channel, start: new Date(cursor), end: new Date(end), count });
        budget -= (end - cursor) / 60_000;
        left[channel] -= count;
        cursor = end;
      }
    }
  }
  return blocks;
}

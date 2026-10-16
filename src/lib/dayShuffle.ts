/**
 * Nombre entre 0 et 1, stable pour un (jour, identifiant) : à pertinence égale, l'ordre de la file change d'un jour à l'autre
 * mais ne bouge pas pendant la journée (recharger la page ne mélange pas de nouveau).
 */
export function dayShuffle(id: string, day: string): number {
  let h = 2166136261;
  for (const ch of `${day}:${id}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

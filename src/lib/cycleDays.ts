import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { CYCLE, LANES, MAX_STAGE_DAY, TIER_DAYS, setTierDays, type CycleStage, type TierDays } from "@/lib/salesCycle";
import { TIERS } from "@/lib/tierRules";

/**
 * Jours des étapes du schéma de prospection réglés dans Gestion › Cycle de vente (table Setting, pas de migration). Seuls les jours
 * changent : les étapes de chaque Tier restent celles de TIER_DAYS. Relus en base à chaque requête (une fois par page affichée) :
 * un réglage enregistré vaut tout de suite, sur tous les serveurs.
 */
const KEY = "cycle:days";

/** Réglage enregistré complété des jours par défaut ; une valeur hors limites est ignorée. */
export function mergeDays(raw: unknown): TierDays {
  const saved = (raw && typeof raw === "object" ? raw : {}) as Record<string, Record<string, unknown>>;
  return Object.fromEntries(
    TIERS.map((t) => [
      t,
      Object.fromEntries(
        Object.entries(TIER_DAYS[t]).map(([stage, day]) => {
          const v = saved[t]?.[stage];
          return [stage, Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_STAGE_DAY ? v : day];
        })
      ),
    ])
  ) as TierDays;
}

const readDays = cache(async () => {
  const row = await prisma.setting.findUnique({ where: { key: KEY } });
  try {
    return mergeDays(row ? JSON.parse(row.value) : null);
  } catch {
    return mergeDays(null);
  }
});

/** Recharge les jours réglés (à appeler avant de calculer ou d'afficher une date d'étape). */
export async function loadCycleDays() {
  setTierDays(await readDays());
}

/** Problème d'un réglage (jours d'un même canal pas dans l'ordre), ou null s'il est valable. */
export function daysProblem(days: TierDays): string | null {
  for (const t of TIERS)
    for (const lane of LANES) {
      const steps = CYCLE.filter((s) => s.channel === lane && s.key in TIER_DAYS[t]).map((s) => ({ label: s.label, day: days[t][s.key as CycleStage]! }));
      for (let i = 1; i < steps.length; i++)
        if (steps[i].day <= steps[i - 1].day) return `${t.replace("T", "Tier ")} : ${steps[i].label} (J+${steps[i].day}) doit venir après ${steps[i - 1].label} (J+${steps[i - 1].day})`;
    }
  return null;
}

export async function saveCycleDays(days: TierDays | null) {
  if (days) await prisma.setting.upsert({ where: { key: KEY }, create: { key: KEY, value: JSON.stringify(days) }, update: { value: JSON.stringify(days) } });
  else await prisma.setting.deleteMany({ where: { key: KEY } });
  setTierDays(days ?? mergeDays(null));
}

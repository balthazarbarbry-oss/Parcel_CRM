import { prisma } from "@/lib/prisma";
import { tierOf, type Tier } from "@/lib/tierRules";

/**
 * Recalcule le Tier des fiches modifiées depuis le dernier calcul (ou jamais calculées), hors Tiers choisis à la main.
 * Rapide quand rien n'a changé : appelé à l'ouverture des Listes, du cockpit et de la fiche, et chaque nuit.
 * Les tâches déjà prévues ne bougent pas : la fiche suit le schéma de son nouveau Tier à partir de sa prochaine étape.
 */
export async function refreshTiers(): Promise<{ changed: number }> {
  const stale = await prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Company" WHERE NOT "tierLocked" AND ("tierAt" IS NULL OR "updatedAt" > "tierAt")`;
  let changed = 0;
  for (let i = 0; i < stale.length; i += 2000) {
    const ids = stale.slice(i, i + 2000).map((r) => r.id);
    const rows = await prisma.company.findMany({ where: { id: { in: ids } }, select: { id: true, revenue: true, tier: true } });
    const groups = new Map<Tier | null, string[]>();
    for (const r of rows) {
      const tier = tierOf(r);
      groups.set(tier, [...(groups.get(tier) ?? []), r.id]);
      if (tier !== r.tier) changed++;
    }
    for (const [tier, group] of groups) await applyTier(tier, group);
  }
  return { changed };
}

/** Tier enregistré sans toucher à la date de modification de la fiche (sinon elle serait sans cesse « à recalculer »). */
async function applyTier(tier: Tier | null, ids: string[], locked?: boolean) {
  if (locked === undefined) await prisma.$executeRaw`UPDATE "Company" SET "tier" = ${tier}, "tierAt" = now() WHERE "id" = ANY(${ids})`;
  else await prisma.$executeRaw`UPDATE "Company" SET "tier" = ${tier}, "tierAt" = now(), "tierLocked" = ${locked} WHERE "id" = ANY(${ids})`;
}

/** Tier choisi à la main sur la fiche (null : retour au calcul d'après le CA). */
export async function setTier(companyId: string, tier: Tier | null) {
  const c = await prisma.company.findUnique({ where: { id: companyId }, select: { revenue: true } });
  if (c) await applyTier(tier ?? tierOf(c), [companyId], tier !== null);
}


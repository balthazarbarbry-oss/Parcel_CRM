import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { TIERS, tierOf, type Tier } from "@/lib/tierRules";

const SCORE_SELECT = {
  id: true, name: true, sector: true, tags: true, website: true, productCount: true, avgPrice: true, monthlyVisits: true, cms: true,
  revenue: true, size: true, revenueYear: true, trafficRank: true, shopCategory: true, relevance: true, tier: true, status: true,
} satisfies Prisma.CompanySelect;

// Tâches que le niveau ne fait plus : étapes du cycle posées par le moteur (pas les rappels promis, réponses, mails demandés…).
const PROSPECT_STATUSES = ["TO_CONTACT", "TO_CALL", "ON_HOLD"] as const;
const pureCycleTasks = (ids: string[], types: ("CALL" | "EMAIL" | "FOLLOW_UP" | "WHATSAPP")[]): Prisma.CalendarEntryWhereInput => ({
  companyId: { in: ids },
  status: "PLANNED",
  type: { in: types },
  cycleStage: { not: null },
  OR: [{ notes: null }, { notes: { startsWith: "Retour en " } }],
  company: { status: { in: [...PROSPECT_STATUSES] } },
});

/**
 * Recalcule le niveau des fiches modifiées depuis le dernier calcul (ou jamais calculées), hors niveaux choisis à la main.
 * Rapide quand rien n'a changé : appelé à l'ouverture des Listes et du cockpit, et chaque nuit.
 * Passage en C : les étapes du cycle prévues sont annulées ; passage en B : les appels du cycle prévus sont annulés (la fiche repart en mail).
 */
export async function refreshTiers(): Promise<{ changed: number }> {
  const stale = await prisma.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Company" WHERE NOT "tierLocked" AND ("tierAt" IS NULL OR "updatedAt" > "tierAt")`;
  let changed = 0;
  for (let i = 0; i < stale.length; i += 2000) {
    const ids = stale.slice(i, i + 2000).map((r) => r.id);
    const rows = await prisma.company.findMany({ where: { id: { in: ids } }, select: SCORE_SELECT });
    const groups: Record<Tier, string[]> = { A: [], B: [], C: [] };
    const toB: string[] = [];
    const toC: string[] = [];
    for (const r of rows) {
      const { tier } = tierOf(r);
      groups[tier].push(r.id);
      if (tier === r.tier) continue;
      changed++;
      if (tier === "C") toC.push(r.id);
      else if (tier === "B" && r.tier !== "C") toB.push(r.id);
    }
    await applyTiers(groups);
    await dropTasksFor(toB, toC);
  }
  return { changed };
}

/** Niveau enregistré sans toucher à la date de modification de la fiche (sinon elle serait sans cesse « à recalculer »). */
async function applyTiers(groups: Partial<Record<Tier, string[]>>, locked?: boolean) {
  for (const t of TIERS) {
    const ids = groups[t] ?? [];
    if (!ids.length) continue;
    if (locked === undefined) await prisma.$executeRaw`UPDATE "Company" SET "tier" = ${t}, "tierAt" = now() WHERE "id" = ANY(${ids})`;
    else await prisma.$executeRaw`UPDATE "Company" SET "tier" = ${t}, "tierAt" = now(), "tierLocked" = ${locked} WHERE "id" = ANY(${ids})`;
  }
}

async function dropTasksFor(toB: string[], toC: string[]) {
  if (toC.length) await prisma.calendarEntry.updateMany({ where: pureCycleTasks(toC, ["CALL", "EMAIL", "FOLLOW_UP", "WHATSAPP"]), data: { status: "CANCELLED" } });
  // B : ni appels ni WhatsApp (réservés aux A).
  if (toB.length) await prisma.calendarEntry.updateMany({ where: pureCycleTasks(toB, ["CALL", "WHATSAPP"]), data: { status: "CANCELLED" } });
}

/** Niveau choisi à la main sur la fiche (null : retour au calcul automatique). */
export async function setTier(companyId: string, tier: Tier | null) {
  const c = await prisma.company.findUnique({ where: { id: companyId }, select: SCORE_SELECT });
  if (!c) return;
  const next = tier ?? tierOf(c).tier;
  await applyTiers({ [next]: [companyId] }, tier !== null);
  if (next !== c.tier) await dropTasksFor(next === "B" && c.tier !== "C" ? [companyId] : [], next === "C" ? [companyId] : []);
}

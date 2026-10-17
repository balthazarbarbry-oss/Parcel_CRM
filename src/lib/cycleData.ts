import { endOfDay } from "date-fns";
import { prisma } from "@/lib/prisma";
import type { CompanyCms, CompanyRelevance, Prisma } from "@/generated/prisma";
import { IN_PIPELINE, RATED } from "@/lib/companyFilters";
import { PRE_DEMO_STATUSES, companyRelevanceOrder } from "@/lib/labels";
import { categoryOf, GENERAL_CATEGORY } from "@/lib/shopCategory";
import { sectorNames } from "@/lib/sectors";
import { getSectorExtras } from "@/lib/sectorSettings";
import { eligibleFor, pickForChannel, sortContacts } from "@/lib/contactPlan";
import { firstStage, isSnoozed, stageDef, stageIndex, stageOfEntry, type CycleStage } from "@/lib/salesCycle";
import { hasNamedDecider, personalMail, tierRank, type Tier } from "@/lib/tierRules";

/** Une entreprise du cycle de vente, telle que l'affichent les Listes et le tableau Cycle. */
export type CycleRow = {
  id: string;
  name: string;
  website: string | null;
  city: string | null;
  category: string;
  relevance: CompanyRelevance | null;
  score: number | null;
  /** Niveau de prospection : A appels + mails, B mails, C hors prospection (null : pas encore calculé). */
  tier: Tier | null;
  cms: CompanyCms | null;
  /** Un décideur nommé est parmi les contacts (attendu pour un A). */
  namedDecider: boolean;
  /** Étape en cours : celle de la prochaine tâche d'appel ou de mail, sinon la première faisable (null : ni numéro ni adresse). */
  stage: CycleStage | null;
  /** Prochaine tâche d'appel ou de mail (absente : jamais prospectée, à démarrer). */
  task: { id: string; date: Date; type: string; notes: string | null; followUpNumber: number; ownerId: string | null } | null;
  /** À traiter aujourd'hui : tâche du jour ou en retard, ou entreprise à démarrer. */
  due: boolean;
  snoozedUntil: Date | null;
  contact: { name: string; role: string | null; phone: string | null; email: string | null } | null;
};

const CYCLE_TYPES = ["CALL", "EMAIL", "FOLLOW_UP"] as const;
const relevanceRank = (r: CompanyRelevance | null) => (r ? companyRelevanceOrder.indexOf(r) : companyRelevanceOrder.length);

/**
 * Prospects du cycle de vente (classés, hors « Peu », avant le call de démo) : les miens et ceux sans responsable, ou toute l'équipe.
 * La catégorie est celle du Tri (secteur, sinon catégorie de boutique, sinon « Généraliste & divers ») : chaque entreprise est dans une liste.
 */
export async function loadCycleRows(opts: { userId: string; scope: "mine" | "all" }): Promise<CycleRow[]> {
  const where: Prisma.CompanyWhereInput = {
    AND: [IN_PIPELINE, RATED, { status: { in: PRE_DEMO_STATUSES } }, ...(opts.scope === "mine" ? [{ OR: [{ assignedToId: opts.userId }, { assignedToId: null }] }] : [])],
  };
  const [companies, extras] = await Promise.all([
    prisma.company.findMany({
      where,
      select: {
        id: true, name: true, website: true, city: true, sector: true, shopCategory: true, tags: true, relevance: true, score: true, snoozedUntil: true, tier: true, cms: true,
        contacts: true,
        calendarEntries: {
          where: { status: "PLANNED", type: { in: [...CYCLE_TYPES] } },
          orderBy: [{ date: "asc" }, { createdAt: "asc" }],
          take: 1,
          select: { id: true, date: true, type: true, notes: true, followUpNumber: true, ownerId: true, contactId: true, cycleStage: true },
        },
      },
    }),
    getSectorExtras(),
  ]);
  const names = sectorNames(extras);
  const end = endOfDay(new Date()).getTime();
  return companies.map((c) => {
    const task = c.calendarEntries[0] ?? null;
    // Même règle que le cycle : B sans appels, C hors cycle, A en mail seulement vers une personne nommée.
    const can = {
      CALL: c.tier !== "B" && c.tier !== "C" && c.contacts.some((k) => eligibleFor(k, "CALL")),
      EMAIL: c.tier !== "C" && c.contacts.some((k) => eligibleFor(k, "EMAIL") && (c.tier !== "A" || personalMail(k, c.name))),
    };
    const stage = task ? stageOfEntry(task) : firstStage(can);
    const who = (task?.contactId && c.contacts.find((k) => k.id === task.contactId)) || (stage ? pickForChannel(c.contacts, stageDef(stage).channel) : null) || sortContacts(c.contacts)[0];
    return {
      id: c.id,
      name: c.name,
      website: c.website,
      city: c.city,
      category: categoryOf({ name: c.name, website: c.website, tags: c.tags, sector: c.sector, shopCategory: c.shopCategory }, names).category,
      relevance: c.relevance,
      score: c.score,
      tier: c.tier === "A" || c.tier === "B" || c.tier === "C" ? c.tier : null,
      cms: c.cms,
      namedDecider: hasNamedDecider(c.contacts),
      stage,
      task: task && { id: task.id, date: task.date, type: task.type, notes: task.notes, followUpNumber: task.followUpNumber, ownerId: task.ownerId },
      due: c.tier !== "C" && !isSnoozed(c.snoozedUntil) && stage !== null && (!task || task.date.getTime() <= end),
      snoozedUntil: isSnoozed(c.snoozedUntil) ? c.snoozedUntil : null,
      contact: who ? { name: who.name, role: who.role, phone: who.phone ?? who.phone2, email: who.email ?? who.email2 } : null,
    };
  });
}

/**
 * Ordre d'une liste : niveau A d'abord, étape du cycle (Cold call d'abord), tâches prévues avant les fiches à démarrer, puis pertinence,
 * Shopify (installation la plus rapide) et score.
 */
export const byCycleOrder = (a: CycleRow, b: CycleRow) =>
  tierRank(a.tier) - tierRank(b.tier) ||
  (a.stage ? stageIndex(a.stage) : 99) - (b.stage ? stageIndex(b.stage) : 99) ||
  Number(!a.task) - Number(!b.task) ||
  (a.task && b.task ? a.task.date.getTime() - b.task.date.getTime() : 0) ||
  relevanceRank(a.relevance) - relevanceRank(b.relevance) ||
  Number(b.namedDecider) - Number(a.namedDecider) ||
  Number(b.cms === "SHOPIFY") - Number(a.cms === "SHOPIFY") ||
  (b.score ?? 0) - (a.score ?? 0) ||
  a.name.localeCompare(b.name, "fr");

/** Effectif par catégorie, la plus fournie d'abord, « Généraliste & divers » en dernier. */
export function categoryCounts(rows: { category: string }[]): { category: string; n: number }[] {
  const tally = new Map<string, number>();
  for (const r of rows) tally.set(r.category, (tally.get(r.category) ?? 0) + 1);
  return [...tally]
    .map(([category, n]) => ({ category, n }))
    .sort((a, b) => Number(a.category === GENERAL_CATEGORY) - Number(b.category === GENERAL_CATEGORY) || b.n - a.n || a.category.localeCompare(b.category, "fr"));
}

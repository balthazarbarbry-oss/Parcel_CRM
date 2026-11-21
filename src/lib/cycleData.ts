import { endOfDay } from "date-fns";
import { prisma } from "@/lib/prisma";
import type { CompanyCms, CompanyRelevance, PipelineStatus, Prisma } from "@/generated/prisma";
import { IN_PIPELINE, RATED } from "@/lib/companyFilters";
import { PRE_DEMO_STATUSES, companyRelevanceOrder } from "@/lib/labels";
import { categoryOf, GENERAL_CATEGORY } from "@/lib/shopCategory";
import { sectorNames } from "@/lib/sectors";
import { getSectorExtras } from "@/lib/sectorSettings";
import { eligibleFor, pickForChannel, sortContacts } from "@/lib/contactPlan";
import { firstStage, isCycleStage, isSnoozed, stageDef, stageIndex, stageOfEntry, type CycleStage, type Reach } from "@/lib/salesCycle";
import { conversationStages } from "@/lib/cycleEngine";
import { loadCycleDays } from "@/lib/cycleDays";
import { hasNamedDecider, isTier, personalMail, tierRank, type Tier } from "@/lib/tierRules";

/** Une entreprise du cycle de vente, telle que l'affichent les Listes et le tableau Cycle. */
export type CycleRow = {
  id: string;
  name: string;
  website: string | null;
  city: string | null;
  category: string;
  relevance: CompanyRelevance | null;
  score: number | null;
  /** Tier d'après le CA (null : CA non indiqué). */
  tier: Tier | null;
  cms: CompanyCms | null;
  /** Statut du pipeline : hors prospection (démo, test, client…), la fiche n'a pas d'étape du cycle (liste Top Targets seulement). */
  status: PipelineStatus;
  /** Un décideur nommé est parmi les contacts (attendu pour un A). */
  namedDecider: boolean;
  /** Étape en cours : celle de la prochaine tâche du schéma, sinon la première faisable (null : ni numéro, ni adresse, ni profil). */
  stage: CycleStage | null;
  /** Mail ou message à envoyer au contact visé, d'après ce qu'il a déjà reçu (Mail 1 tant que rien n'est parti) ; sinon l'étape. */
  step: CycleStage | null;
  /** Canaux du schéma joignables pour cette fiche (selon son niveau et ses contacts). */
  reach: Reach;
  /** Prochaine tâche d'appel ou de mail (absente : jamais prospectée, à démarrer). */
  task: { id: string; date: Date; type: string; notes: string | null; followUpNumber: number; ownerId: string | null } | null;
  /** À traiter aujourd'hui : tâche du jour ou en retard, ou entreprise à démarrer. */
  due: boolean;
  snoozedUntil: Date | null;
  /** Sortie du Tri › À contacter (liste « Nouvelles »). */
  readyAt: Date | null;
  contact: { name: string; role: string | null; phone: string | null; email: string | null } | null;
};

const CYCLE_TYPES = ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] as const;
const relevanceRank = (r: CompanyRelevance | null) => (r ? companyRelevanceOrder.indexOf(r) : companyRelevanceOrder.length);

/**
 * Prospects du cycle de vente (classés, hors « Peu », avant le call de démo) : les miens et ceux sans responsable, ou toute l'équipe.
 * La catégorie est celle du Tri (secteur, sinon catégorie de boutique, sinon « Généraliste & divers ») : chaque entreprise est dans une liste.
 * `noTier` : à la place, toutes les fiches vivantes sans Tier (« CA non indiqué »), où qu'elles en soient : une fiche après la démo n'a alors ni étape ni canal.
 */
export async function loadCycleRows(opts: { userId: string; scope: "mine" | "all"; noTier?: boolean }): Promise<CycleRow[]> {
  // Jours réglés dans Gestion › Cycle de vente : la première étape d'une fiche pas encore lancée en dépend (le mail ouvre, par défaut).
  await loadCycleDays();
  const where: Prisma.CompanyWhereInput = {
    AND: [
      ...(opts.noTier ? [IN_PIPELINE, { tier: null }, { status: { not: "LOST" as const } }] : [IN_PIPELINE, RATED, { status: { in: PRE_DEMO_STATUSES } }]),
      ...(opts.scope === "mine" ? [{ OR: [{ assignedToId: opts.userId }, { assignedToId: null }] }] : []),
    ],
  };
  const [companies, extras] = await Promise.all([
    prisma.company.findMany({
      where,
      select: {
        id: true, name: true, website: true, city: true, sector: true, shopCategory: true, tags: true, relevance: true, score: true, snoozedUntil: true, tier: true, cms: true, readyAt: true, status: true,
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
  // Tâches mail et LinkedIn du schéma : le message à envoyer d'après la conversation avec le contact visé (voir conversationStages) ;
  // l'étape, elle, reste celle du schéma de l'entreprise (colonnes du tableau Cycle, ordre des listes).
  const convoTasks: Parameters<typeof conversationStages>[0] = [];
  const rows = companies.map((c): CycleRow => {
    const task = c.calendarEntries[0] ?? null;
    // Même règle que le schéma : un mail part vers une personne nommée, sauf en Tier 3.
    const prospect = PRE_DEMO_STATUSES.includes(c.status);
    const can = {
      CALL: prospect && c.contacts.some((k) => eligibleFor(k, "CALL")),
      EMAIL: prospect && c.contacts.some((k) => eligibleFor(k, "EMAIL") && (c.tier === "T3" || personalMail(k, c.name))),
      LINKEDIN: prospect && c.contacts.some((k) => eligibleFor(k, "LINKEDIN")),
      WHATSAPP: prospect && c.contacts.some((k) => eligibleFor(k, "WHATSAPP")),
    };
    const stage = !prospect ? null : task ? stageOfEntry(task) : firstStage(can);
    const who = (task?.contactId && c.contacts.find((k) => k.id === task.contactId)) || (stage ? pickForChannel(c.contacts, stageDef(stage).channel) : null) || sortContacts(c.contacts)[0];
    if (task && (isCycleStage(task.cycleStage) || !task.notes)) convoTasks.push({ id: task.id, companyId: c.id, contactId: who?.id ?? null, stage });
    return {
      id: c.id,
      name: c.name,
      website: c.website,
      city: c.city,
      category: categoryOf({ name: c.name, website: c.website, tags: c.tags, sector: c.sector, shopCategory: c.shopCategory }, names).category,
      relevance: c.relevance,
      score: c.score,
      tier: isTier(c.tier) ? c.tier : null,
      cms: c.cms,
      status: c.status,
      namedDecider: hasNamedDecider(c.contacts),
      stage,
      step: stage,
      reach: can,
      task: task && { id: task.id, date: task.date, type: task.type, notes: task.notes, followUpNumber: task.followUpNumber, ownerId: task.ownerId },
      due: !isSnoozed(c.snoozedUntil) && stage !== null && (!task || task.date.getTime() <= end),
      snoozedUntil: isSnoozed(c.snoozedUntil) ? c.snoozedUntil : null,
      readyAt: c.readyAt,
      contact: who ? { name: who.name, role: who.role, phone: who.phone ?? who.phone2, email: who.email ?? who.email2 } : null,
    };
  });
  const convo = await conversationStages(convoTasks);
  for (const r of rows) if (r.task && convo.has(r.task.id)) r.step = convo.get(r.task.id)!;
  return rows;
}

/**
 * Ordre d'une liste : les plus gros comptes d'abord (Tier), étape du cycle (Cold call d'abord), tâches prévues avant les fiches à démarrer, puis pertinence,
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

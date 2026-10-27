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
import { hasNamedDecider, personalMail, tierRank, type Tier } from "@/lib/tierRules";
import { visitsFromRank } from "@/lib/relevanceScore";
import { competitorsOf } from "@/lib/competitors";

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
  /** Statut du pipeline : hors prospection (démo, test, client…), la fiche n'a pas d'étape du cycle (liste Top Targets seulement). */
  status: PipelineStatus;
  /** Un décideur nommé est parmi les contacts (attendu pour un A). */
  namedDecider: boolean;
  /** Taille de la boutique (visites par mois, réelles ou estimées d'après la popularité ; produits) et concurrents en place : pour « Comme nos clients ». */
  visits: number | null;
  products: number | null;
  competitors: string[];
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
 * `targets` : les Top Targets à la place, où qu'elles en soient (une fiche après la démo n'a alors ni étape ni canal).
 */
export async function loadCycleRows(opts: { userId: string; scope: "mine" | "all"; targets?: boolean }): Promise<CycleRow[]> {
  const where: Prisma.CompanyWhereInput = {
    AND: [
      ...(opts.targets ? [{ topTarget: true }] : [IN_PIPELINE, RATED, { status: { in: PRE_DEMO_STATUSES } }]),
      ...(opts.scope === "mine" ? [{ OR: [{ assignedToId: opts.userId }, { assignedToId: null }] }] : []),
    ],
  };
  const [companies, extras] = await Promise.all([
    prisma.company.findMany({
      where,
      select: {
        id: true, name: true, website: true, city: true, sector: true, shopCategory: true, tags: true, relevance: true, score: true, snoozedUntil: true, tier: true, cms: true, readyAt: true, status: true,
        productCount: true, monthlyVisits: true, trafficRank: true,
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
    // Même règle que le schéma : B sans appels, C hors schéma, A en mail seulement vers une personne nommée.
    const prospect = PRE_DEMO_STATUSES.includes(c.status);
    const can = {
      CALL: prospect && c.tier !== "B" && c.tier !== "C" && c.contacts.some((k) => eligibleFor(k, "CALL")),
      EMAIL: prospect && c.tier !== "C" && c.contacts.some((k) => eligibleFor(k, "EMAIL") && (c.tier !== "A" || personalMail(k, c.name))),
      LINKEDIN: prospect && c.tier !== "C" && c.contacts.some((k) => eligibleFor(k, "LINKEDIN")),
      WHATSAPP: prospect && c.tier === "A" && c.contacts.some((k) => eligibleFor(k, "WHATSAPP")),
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
      tier: c.tier === "A" || c.tier === "B" || c.tier === "C" ? c.tier : null,
      cms: c.cms,
      status: c.status,
      namedDecider: hasNamedDecider(c.contacts),
      visits: c.monthlyVisits ?? (c.trafficRank != null ? visitsFromRank(c.trafficRank) : null),
      products: c.productCount,
      competitors: competitorsOf(c.tags),
      stage,
      step: stage,
      reach: can,
      task: task && { id: task.id, date: task.date, type: task.type, notes: task.notes, followUpNumber: task.followUpNumber, ownerId: task.ownerId },
      due: c.tier !== "C" && !isSnoozed(c.snoozedUntil) && stage !== null && (!task || task.date.getTime() <= end),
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

/** Clients dont on cherche des sosies : en test, en pilote ou déployés. */
const CLIENT_STATUSES = ["AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "DEPLOYMENT"] as const;
const near = (a: number | null, b: number | null, ratio: number) => a != null && b != null && a > 0 && b > 0 && Math.max(a, b) / Math.min(a, b) <= ratio;

/**
 * « Comme nos clients » : pour chaque prospect, le client qui lui ressemble le plus (même catégorie obligatoire, puis même plateforme,
 * taille de trafic et de catalogue comparables, même concurrent en place). Seuls les prospects assez proches (note ≥ 5) sont gardés.
 */
export async function lookalikes(rows: CycleRow[]): Promise<Map<string, { client: string; score: number }>> {
  const [clients, extras] = await Promise.all([
    prisma.company.findMany({
      where: { status: { in: [...CLIENT_STATUSES] } },
      select: { name: true, website: true, sector: true, shopCategory: true, tags: true, cms: true, productCount: true, monthlyVisits: true, trafficRank: true },
    }),
    getSectorExtras(),
  ]);
  const names = sectorNames(extras);
  const profiles = clients.map((c) => ({
    name: c.name,
    category: categoryOf({ name: c.name, website: c.website, tags: c.tags, sector: c.sector, shopCategory: c.shopCategory }, names).category,
    cms: c.cms,
    visits: c.monthlyVisits ?? (c.trafficRank != null ? visitsFromRank(c.trafficRank) : null),
    products: c.productCount,
    competitors: competitorsOf(c.tags),
  }));
  const out = new Map<string, { client: string; score: number }>();
  if (!profiles.length) return out;
  for (const r of rows) {
    if (r.tier === "C" || r.category === GENERAL_CATEGORY) continue;
    let best: { client: string; score: number } | null = null;
    for (const p of profiles) {
      if (p.category !== r.category) continue;
      const score =
        3 +
        (p.cms && p.cms === r.cms ? 2 : 0) +
        (near(p.visits, r.visits, 3) ? 2 : near(p.visits, r.visits, 10) ? 1 : 0) +
        (near(p.products, r.products, 3) ? 1 : 0) +
        (p.competitors.some((x) => r.competitors.includes(x)) ? 1 : 0);
      if (!best || score > best.score) best = { client: p.name, score };
    }
    if (best && best.score >= 5) out.set(r.id, best);
  }
  return out;
}

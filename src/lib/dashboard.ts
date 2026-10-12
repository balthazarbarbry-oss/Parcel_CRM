import { prisma } from "@/lib/prisma";
import { statusWhere } from "@/lib/companyFilters";
import { FILTER_STATUS_ORDER, companyRelevanceOrder } from "@/lib/labels";
import { triOverview, triTotals } from "@/lib/triQueue";
import { LEVEL_THRESHOLDS, type SuggestedLevel } from "@/lib/relevanceScore";
import { suggestionFor } from "@/lib/relevanceScoreRow";

const DAYS = 14;
const dayKey = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

/** Nombre d'événements par jour (heure de Paris) sur les 14 derniers jours : `sql` renvoie des lignes { d: 'AAAA-MM-JJ', n }. */
const perDay = (sql: string) => prisma.$queryRawUnsafe<{ d: string; n: number }[]>(sql).then((rows) => new Map(rows.map((r) => [r.d, r.n])));
const DAY = (col: string) => `to_char((${col} AT TIME ZONE 'Europe/Paris')::date, 'YYYY-MM-DD')`;
const SINCE = `now() - interval '${DAYS + 1} days'`;

const LEVELS = LEVEL_THRESHOLDS.map((t) => t.level);

/**
 * Le score de pertinence Parcel comparé à tes classements : pour chaque fiche classée à la main, le niveau que le score aurait proposé.
 * Sert à ajuster les points et les seuils si l'accord est trop bas.
 */
async function scoreAgreement() {
  const rows = await prisma.company.findMany({
    where: { relevance: { not: null } },
    select: { relevance: true, name: true, sector: true, tags: true, website: true, productCount: true, avgPrice: true, monthlyVisits: true, cms: true, revenue: true, size: true },
    take: 20_000,
  });
  const matrix: Record<SuggestedLevel, Record<SuggestedLevel, number>> = Object.fromEntries(LEVELS.map((a) => [a, Object.fromEntries(LEVELS.map((b) => [b, 0]))])) as never;
  let exact = 0;
  let within1 = 0;
  let lowConfidence = 0;
  for (const r of rows) {
    const s = suggestionFor(r);
    const mine = r.relevance as SuggestedLevel;
    matrix[mine][s.level]++;
    const gap = Math.abs(LEVELS.indexOf(mine) - LEVELS.indexOf(s.level));
    if (gap === 0) exact++;
    if (gap <= 1) within1++;
    if (s.confidence === "low") lowConfidence++;
  }
  // Si on appliquait le score aux fiches sans pertinence : la sévérité se lit ici d'un coup d'œil.
  const unrated = await prisma.company.findMany({
    where: { relevance: null },
    select: { relevance: true, name: true, sector: true, tags: true, website: true, productCount: true, avgPrice: true, monthlyVisits: true, cms: true, revenue: true, size: true },
    take: 20_000,
  });
  const split: Record<SuggestedLevel | "REVIEW", number> = { EXTREMELY: 0, VERY: 0, MEDIUM: 0, LOW: 0, REVIEW: 0 };
  for (const r of unrated) {
    const s = suggestionFor(r);
    split[s.reviewOnly ? "REVIEW" : s.level]++;
  }
  return { total: rows.length, exact, within1, lowConfidence, matrix, levels: LEVELS, unratedTotal: unrated.length, split };
}

/**
 * Tout le tableau de bord en une fois. Chaque chiffre vient de la même définition que l'écran où on le retrouve en cliquant dessus
 * (onglets du Tri, pastilles de statut et de pertinence de la liste des entreprises).
 */
export async function dashboardData() {
  const [total, tri, overview, statuses, relevanceGroups, added, sorted, changed, agreement] = await Promise.all([
    prisma.company.count(),
    triTotals(),
    triOverview(),
    Promise.all(FILTER_STATUS_ORDER.map(async (s) => [s, await prisma.company.count({ where: statusWhere(s) })] as const)),
    prisma.company.groupBy({ by: ["relevance"], _count: true }),
    perDay(`SELECT ${DAY(`"createdAt"`)} AS d, COUNT(*)::int AS n FROM "Company" WHERE "createdAt" >= ${SINCE} GROUP BY 1`),
    // Pertinence renseignée pour la première fois (le journal des modifications garde : champ « Pertinence », avant vide).
    perDay(
      `SELECT ${DAY(`"at"`)} AS d, COUNT(*)::int AS n FROM "Activity" WHERE "kind" = 'company' AND "action" = 'update' AND "at" >= ${SINCE}
       AND "changes" @> '[{"field": "Pertinence", "before": null}]'::jsonb GROUP BY 1`
    ),
    perDay(`SELECT ${DAY(`"createdAt"`)} AS d, COUNT(*)::int AS n FROM "StatusChange" WHERE "createdAt" >= ${SINCE} GROUP BY 1`),
    scoreAgreement(),
  ]);
  const days = Array.from({ length: DAYS }, (_, i) => dayKey(new Date(Date.now() - i * 86_400_000))).map((d) => ({
    day: d,
    added: added.get(d) ?? 0,
    sorted: sorted.get(d) ?? 0,
    changed: changed.get(d) ?? 0,
  }));
  const relevance = Object.fromEntries(relevanceGroups.map((g) => [g.relevance ?? "none", g._count])) as Record<string, number>;
  return { total, tri, overview, statuses, relevance, relevanceOrder: [...companyRelevanceOrder, "none"] as string[], days, agreement };
}

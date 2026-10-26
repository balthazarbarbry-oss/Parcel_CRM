import { startOfDay, subDays } from "date-fns";
import { prisma } from "@/lib/prisma";
import { statusWhere } from "@/lib/companyFilters";
import { FILTER_STATUS_ORDER, companyRelevanceOrder } from "@/lib/labels";
import { base, triOverview, triTotals } from "@/lib/triQueue";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { pendingCount } from "@/lib/enrich";
import { LEVEL_THRESHOLDS, type SuggestedLevel } from "@/lib/relevanceScore";
import { suggestionFor } from "@/lib/relevanceScoreRow";
import { CONTACTS_OK_PREFIX, LEGAL_ROLE } from "@/lib/triQueueShared";
import { isMobileNumber } from "@/lib/contactPlan";

const DAYS = 14;

// Les fiches en suivi client (démo planifiée et après) ne sont jamais supprimées avec les « Peu » : ce sont des affaires en cours.
const FOLLOW_SQL = `(${FOLLOW_STATUSES.map((s) => `'${s}'`).join(", ")})`;
const HAS_SITE = `COALESCE(BTRIM(c."website"), '') <> ''`;
const NO_SECTOR = `COALESCE(BTRIM(c."sector"), '') = ''`;

/**
 * Toutes les fiches en trois groupes qui se recoupent exactement (leur somme est le nombre total de fiches) :
 * - « Peu » : pertinence « Peu », hors pipeline ;
 * - « en cours de traitement » : pas « Peu » et il manque quelque chose : la pertinence, la plateforme (CMS), ou des contacts (mêmes règles que le Tri) ;
 * - « dans la pipeline » : le reste, des fiches complètes (pertinence, plateforme, contacts).
 */
async function preparation() {
  const rows = <T,>(sql: string) => prisma.$queryRawUnsafe<T[]>(sql);
  const contactsMissing = base("contacts", "any");
  const notLow = `c."relevance" IS DISTINCT FROM 'LOW'`;
  const READY = `${notLow} AND c."relevance" IS NOT NULL AND c."cms" IS NOT NULL AND NOT (${contactsMissing})`;
  const [[split], [missing], readyByRelevance, readyByCms, readyByStatus, lowByCms, [low], sample, pending] = await Promise.all([
    rows<{ total: number; low: number; progress: number; ready: number }>(
      `SELECT COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE c."relevance" = 'LOW')::int AS low,
         COUNT(*) FILTER (WHERE ${notLow} AND (c."relevance" IS NULL OR c."cms" IS NULL OR (${contactsMissing})))::int AS progress,
         COUNT(*) FILTER (WHERE ${READY})::int AS ready
       FROM "Company" c`
    ),
    // Ce qui manque (hors « Peu »), chaque manque compté à part : une fiche peut en cumuler plusieurs.
    rows<{ noRelevance: number; noCms: number; noCmsSite: number; noSector: number; noSite: number; noContacts: number }>(
      `SELECT COUNT(*) FILTER (WHERE c."relevance" IS NULL)::int AS "noRelevance",
         COUNT(*) FILTER (WHERE c."cms" IS NULL)::int AS "noCms",
         COUNT(*) FILTER (WHERE c."cms" IS NULL AND ${HAS_SITE})::int AS "noCmsSite",
         COUNT(*) FILTER (WHERE ${NO_SECTOR})::int AS "noSector",
         COUNT(*) FILTER (WHERE NOT (${HAS_SITE}))::int AS "noSite",
         COUNT(*) FILTER (WHERE ${contactsMissing})::int AS "noContacts"
       FROM "Company" c WHERE ${notLow}`
    ),
    rows<{ k: string; n: number }>(`SELECT c."relevance"::text AS k, COUNT(*)::int AS n FROM "Company" c WHERE ${READY} GROUP BY 1`),
    rows<{ k: string; n: number }>(`SELECT c."cms"::text AS k, COUNT(*)::int AS n FROM "Company" c WHERE ${READY} GROUP BY 1 ORDER BY n DESC`),
    rows<{ k: string; n: number }>(`SELECT c."status"::text AS k, COUNT(*)::int AS n FROM "Company" c WHERE ${READY} GROUP BY 1`),
    rows<{ k: string; n: number }>(`SELECT COALESCE(c."cms"::text, 'none') AS k, COUNT(*)::int AS n FROM "Company" c WHERE c."relevance" = 'LOW' GROUP BY 1 ORDER BY n DESC`),
    rows<{ deletable: number; kept: number }>(
      `SELECT COUNT(*) FILTER (WHERE c."status" NOT IN ${FOLLOW_SQL})::int AS deletable, COUNT(*) FILTER (WHERE c."status" IN ${FOLLOW_SQL})::int AS kept FROM "Company" c WHERE c."relevance" = 'LOW'`
    ),
    rows<{ id: string; name: string; website: string | null; cms: string | null }>(
      `SELECT c."id", c."name", c."website", c."cms"::text AS cms FROM "Company" c WHERE c."relevance" = 'LOW' AND c."status" NOT IN ${FOLLOW_SQL} ORDER BY c."updatedAt" DESC LIMIT 8`
    ),
    pendingCount(),
  ]);
  const toMap = (list: { k: string; n: number }[]) => Object.fromEntries(list.map((r) => [r.k, r.n])) as Record<string, number>;
  return {
    ...split,
    missing,
    readyByRelevance: toMap(readyByRelevance),
    readyByCms,
    readyByStatus: toMap(readyByStatus),
    lowByCms,
    lowDeletable: low.deletable,
    lowKept: low.kept,
    lowSample: sample,
    analysisPending: pending,
  };
}
const dayKey = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

/** Nombre d'événements par jour (heure de Paris) sur les 14 derniers jours : `sql` renvoie des lignes { d: 'AAAA-MM-JJ', n }. */
const perDay = (sql: string) => prisma.$queryRawUnsafe<{ d: string; n: number }[]>(sql).then((rows) => new Map(rows.map((r) => [r.d, r.n])));
const DAY = (col: string) => `to_char((${col} AT TIME ZONE 'Europe/Paris')::date, 'YYYY-MM-DD')`;
const SINCE = `now() - interval '${DAYS + 1} days'`;

const LEVELS = LEVEL_THRESHOLDS.map((t) => t.level);

/** Périodes du travail « À contacter » (aujourd'hui compris, heure de Paris). */
export const AC_PERIODS = [
  { key: "day", label: "Aujourd'hui", days: 1 },
  { key: "7d", label: "7 derniers jours", days: 7 },
  { key: "30d", label: "30 derniers jours", days: 30 },
] as const;

export type ToContactStats = Awaited<ReturnType<typeof toContactActivity>>[number];

/** Contact ajouté à la main : créé plus de 5 minutes après sa fiche (pas à l'import ni avec la fiche), et pas lu dans les mentions légales. */
const MANUAL_AFTER_MS = 5 * 60_000;
const filled = (v: unknown) => typeof v === "string" && v.trim() !== "";

/**
 * Travail fait dans Tri › À contacter, par période : fiches passées en prospection (dont poussées avec « Terminé »), fiches travaillées,
 * contacts ajoutés à la main et coordonnées trouvées (emails, mobiles 06/07, profils LinkedIn), sur un nouveau contact ou un contact existant
 * (journal des modifications : champ vide avant, rempli après).
 */
async function toContactActivity() {
  const starts = AC_PERIODS.map((p) => startOfDay(subDays(new Date(), p.days - 1)));
  const since = starts[starts.length - 1];
  const [contacts, updates, ready, pushed] = await Promise.all([
    prisma.contact.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true, companyId: true, role: true, email: true, email2: true, phone: true, phone2: true, linkedin: true, isDecisionMaker: true, company: { select: { createdAt: true } } },
    }),
    prisma.activity.findMany({ where: { kind: "contact", action: "update", at: { gte: since }, companyId: { not: null } }, select: { at: true, companyId: true, changes: true } }),
    prisma.company.findMany({ where: { readyAt: { gte: since } }, select: { id: true, readyAt: true } }),
    prisma.setting.findMany({ where: { key: { startsWith: CONTACTS_OK_PREFIX } }, select: { key: true } }),
  ]);
  const manual = contacts.filter((c) => c.role !== LEGAL_ROLE && c.createdAt.getTime() - c.company.createdAt.getTime() > MANUAL_AFTER_MS);
  const isEmail = (f: string) => f === "Email" || f === "2e email";
  const isPhone = (f: string) => f === "Téléphone" || f === "2e téléphone";
  type Change = { field: string; before: unknown; after: unknown };
  const found = updates.flatMap((a) =>
    ((a.changes as Change[] | null) ?? [])
      .filter((c) => (isEmail(c.field) || isPhone(c.field) || c.field === "LinkedIn") && !filled(c.before) && filled(c.after))
      .map((c) => ({ at: a.at, companyId: a.companyId, field: c.field, value: String(c.after) }))
  );
  // Coordonnées lues automatiquement dans les mentions légales (contact « Mentions légales ») : pas du travail fait à la main.
  const legal = await prisma.contact.findMany({
    where: { role: LEGAL_ROLE, companyId: { in: [...new Set(found.map((f) => f.companyId!))] } },
    select: { companyId: true, email: true, email2: true, phone: true, phone2: true },
  });
  // Fiches sorties avec « Terminé » (contacts incomplets) : leur date de sortie est celle du clic.
  const pushedIds = new Set(pushed.map((s) => s.key.slice(CONTACTS_OK_PREFIX.length)));
  // Une coordonnée ajoutée à un contact lui-même nouveau sur la période est déjà comptée avec lui (ses champs actuels) : pas deux fois.
  const key = (companyId: string | null, kind: string, v: unknown) => `${companyId}|${kind}|${String(v ?? "").toLowerCase().replace(/\s/g, "")}`;
  const newSince = new Map<string, Date>();
  for (const c of manual) {
    const keys = [key(c.companyId, "mail", c.email), key(c.companyId, "mail", c.email2), key(c.companyId, "tel", c.phone), key(c.companyId, "tel", c.phone2), key(c.companyId, "in", c.linkedin)];
    for (const k of keys) if (!newSince.has(k) || newSince.get(k)! < c.createdAt) newSince.set(k, c.createdAt);
  }
  const kindOf = (f: string) => (isEmail(f) ? "mail" : isPhone(f) ? "tel" : "in");
  const auto = new Set(legal.flatMap((c) => [key(c.companyId, "mail", c.email), key(c.companyId, "mail", c.email2), key(c.companyId, "tel", c.phone), key(c.companyId, "tel", c.phone2)]));
  const byHand = found.filter((f) => !auto.has(key(f.companyId, kindOf(f.field), f.value)));
  return starts.map((from) => {
    const nc = manual.filter((c) => c.createdAt >= from);
    const nf = byHand.filter((f) => {
      const counted = newSince.get(key(f.companyId, kindOf(f.field), f.value));
      return f.at >= from && !(counted && counted >= from);
    });
    return {
      out: ready.filter((c) => c.readyAt! >= from).length,
      pushed: ready.filter((c) => c.readyAt! >= from && pushedIds.has(c.id)).length,
      fiches: new Set([...nc.map((c) => c.companyId), ...nf.flatMap((f) => (f.companyId ? [f.companyId] : []))]).size,
      contacts: nc.length,
      deciders: nc.filter((c) => c.isDecisionMaker).length,
      emails: nc.reduce((s, c) => s + Number(filled(c.email)) + Number(filled(c.email2)), 0) + nf.filter((f) => isEmail(f.field)).length,
      mobiles: nc.reduce((s, c) => s + Number(isMobileNumber(c.phone)) + Number(isMobileNumber(c.phone2)), 0) + nf.filter((f) => isPhone(f.field) && isMobileNumber(f.value)).length,
      linkedin: nc.filter((c) => filled(c.linkedin)).length + nf.filter((f) => f.field === "LinkedIn").length,
    };
  });
}

/**
 * Le score de pertinence Parcel comparé à tes classements : pour chaque fiche classée à la main, le niveau que le score aurait proposé.
 * Sert à ajuster les points et les seuils si l'accord est trop bas.
 */
async function scoreAgreement() {
  const rows = await prisma.company.findMany({
    where: { relevance: { not: null } },
    select: { relevance: true, name: true, sector: true, tags: true, website: true, productCount: true, avgPrice: true, monthlyVisits: true, cms: true, revenue: true, revenueYear: true, trafficRank: true, shopCategory: true, size: true },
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
  const [total, tri, overview, statuses, relevanceGroups, added, sorted, changed, agreement, prep, toContact] = await Promise.all([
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
    preparation(),
    toContactActivity(),
  ]);
  const days = Array.from({ length: DAYS }, (_, i) => dayKey(new Date(Date.now() - i * 86_400_000))).map((d) => ({
    day: d,
    added: added.get(d) ?? 0,
    sorted: sorted.get(d) ?? 0,
    changed: changed.get(d) ?? 0,
  }));
  const relevance = Object.fromEntries(relevanceGroups.map((g) => [g.relevance ?? "none", g._count])) as Record<string, number>;
  return { total, tri, overview, statuses, relevance, relevanceOrder: [...companyRelevanceOrder, "none"] as string[], days, agreement, prep, toContact };
}

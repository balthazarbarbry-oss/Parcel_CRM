import { prisma } from "@/lib/prisma";
import { companyCmsLabels } from "@/lib/labels";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { CONTACTS_OK_PREFIX, LEGAL_ROLE, TRI_EMAILS, TRI_MOBILES, type TriGap, type TriOrder, type TriView } from "@/lib/triQueueShared";
import { suggestionFor, type ScoreRow } from "@/lib/relevanceScoreRow";
import { GENERAL_CATEGORY, categoryOf } from "@/lib/shopCategory";
import { getSectorExtras } from "@/lib/sectorSettings";
import { sectorNames } from "@/lib/sectors";

/**
 * Page « Tri » : les fiches à compléter, une par une, en trois onglets dont les chiffres se recoupent.
 * - « shopify » / « presta » : les entreprises sans critère de pertinence de cette plateforme (« autres » : les autres plateformes ou plateforme inconnue) ;
 * - « contacts » (À contacter) : toutes les entreprises déjà classées (hors « Peu »), quelle que soit la plateforme, pas encore prospectées (jamais contactées, ni « Perdu »
 *   ni clients en suivi) et qui n'ont pas encore 2 emails et 1 mobile 06/07.
 *   S'y ajoutent les fiches dont l'adresse mail est invalide (retirée de la fiche) et qui attendent une nouvelle adresse.
 * Ordre : les plus pertinentes d'abord, puis celles qui ont le moins de contacts (les plus pertinentes sans contact en tête), puis le score.
 * Requêtes SQL fixes et paramétrées (le nombre d'emails / de mobiles se compte en base, jamais en chargeant toutes les fiches).
 */
export type TriFilters = { mode: TriView; sector?: string; status?: string; cms?: string; /** Onglet À contacter : EXTREMELY, VERY ou MEDIUM. */ relevance?: string; gap: TriGap; /** Onglets Shopify, PrestaShop et Autres : croissant par défaut. */ order?: TriOrder };

// Adresses email distinctes de la fiche (un même email sur deux contacts ne compte qu'une fois).
// Le contact « Contact » des mentions légales (adresse et numéro généraux) ne compte pas : on cherche encore une vraie personne.
const NOT_LEGAL = `COALESCE(k."role", '') <> '${LEGAL_ROLE}'`;
const EMAILS = `(SELECT COUNT(DISTINCT LOWER(BTRIM(v.e))) FROM "Contact" k, LATERAL (VALUES (k."email"), (k."email2")) v(e) WHERE k."companyId" = c."id" AND ${NOT_LEGAL} AND COALESCE(BTRIM(v.e), '') <> '')`;
// Mobiles 06/07 : même règle que isMobileNumber (contactPlan.ts) — chiffres seuls, préfixe 0, 33, +33 ou 0033, puis 6 ou 7 et au moins 7 chiffres.
const MOBILES = `(SELECT COUNT(*) FROM "Contact" k, LATERAL (VALUES (k."phone"), (k."phone2")) v(p) WHERE k."companyId" = c."id" AND ${NOT_LEGAL} AND regexp_replace(COALESCE(v.p, ''), '[^0-9+]', '', 'g') ~ '^(\\+33|0033|33|0)[67][0-9]{7,}')`;

// Jamais contactée, sur aucun canal : mêmes règles que NEVER_CONTACTED (companyFilters.ts) — prospect « À contacter / À appeler », aucune tâche de prospection
// prévue ou faite, aucun appel / mail / rendez-vous / message LinkedIn ou WhatsApp noté. Exclut donc « Perdu », « En attente » et les clients en suivi.
export const NEVER_CONTACTED = `c."status" IN ('TO_CONTACT', 'TO_CALL')
  AND NOT EXISTS (SELECT 1 FROM "CalendarEntry" e WHERE e."companyId" = c."id" AND e."type" IN ('CALL', 'EMAIL', 'FOLLOW_UP', 'LINKEDIN') AND e."status" IN ('PLANNED', 'DONE'))
  AND NOT EXISTS (SELECT 1 FROM "Interaction" i WHERE i."companyId" = c."id" AND (i."type" IN ('CALL', 'EMAIL', 'MEETING') OR i."subject" IN ('LinkedIn', 'WhatsApp')))`;

// Fiche qui attend une nouvelle adresse mail : un mail non remis ou une adresse qualifiée invalide (retirée de la fiche) dans son historique, encore prospect (voir awaitsAddress, deadContacts.ts).
const AWAITING_ADDRESS = `c."status" IN ('TO_CONTACT', 'TO_CALL')
  AND EXISTS (SELECT 1 FROM "Interaction" i WHERE i."companyId" = c."id" AND (i."content" LIKE 'Mail non remis à %' OR i."content" LIKE 'Adresse invalide%'))`;

/** Assez de contacts pour sortir de Tri › À contacter : 2 adresses email et 1 mobile (hors contact « Mentions légales »). */
export const ENOUGH_CONTACTS = `${EMAILS} >= ${TRI_EMAILS} AND ${MOBILES} >= ${TRI_MOBILES}`;

/** Fiches vivantes sans CA ni Tier choisi à la main : les mêmes que la liste « CA non indiqué » (onglets Tier et Résultat). */
export const NO_REVENUE = `c."tier" IS NULL AND COALESCE(c."revenue", 0) <= 0 AND c."status" <> 'LOST' AND (c."relevance" IS NULL OR c."relevance" <> 'LOW')`;

export function base(mode: TriView, gap: TriGap) {
  if (mode === "shopify") return `c."relevance" IS NULL AND c."cms" = 'SHOPIFY'`;
  if (mode === "presta") return `c."relevance" IS NULL AND c."cms" = 'PRESTASHOP'`;
  if (mode === "autres") return `c."relevance" IS NULL AND (c."cms" IS NULL OR c."cms" NOT IN ('SHOPIFY', 'PRESTASHOP'))`;
  // Sans CA : « Tier » quand rien n'est publié, « Résultat » quand seul le résultat net l'est.
  if (mode === "tier") return `${NO_REVENUE} AND c."netIncome" IS NULL`;
  if (mode === "resultat") return `${NO_REVENUE} AND c."netIncome" IS NOT NULL`;
  const missing = gap === "phone" ? `${MOBILES} < ${TRI_MOBILES}` : gap === "email" ? `${EMAILS} < ${TRI_EMAILS}` : `(${MOBILES} < ${TRI_MOBILES} OR ${EMAILS} < ${TRI_EMAILS})`;
  // « Terminé » : poussée dans la pipeline avec les contacts qu'elle a.
  const pushed = `NOT EXISTS (SELECT 1 FROM "Setting" s WHERE s."key" = '${CONTACTS_OK_PREFIX}' || c."id")`;
  return `c."relevance" IS NOT NULL AND c."relevance" <> 'LOW' AND ((${NEVER_CONTACTED}) OR (${AWAITING_ADDRESS})) AND ${missing} AND ${pushed}`;
}

/** Secteur choisi à gauche ; « none » : les fiches sans secteur. */
const bySector = (n: number) => `AND ($${n}::text IS NULL OR ($${n}::text = 'none' AND COALESCE(BTRIM(c."sector"), '') = '') OR LOWER(c."sector") = LOWER($${n}::text))`;

// Statut affiché (voir labels.ts) : un prospect est à contacter s'il a un email utilisable, à appeler s'il a un numéro utilisable (les deux possible), sinon sans statut.
const reach = (channel: string, a: string, b: string) =>
  `EXISTS (SELECT 1 FROM "Contact" k WHERE k."companyId" = c."id" AND NOT ('${channel}' = ANY(k."stoppedChannels")) AND (COALESCE(BTRIM(k."${a}"), '') <> '' OR COALESCE(BTRIM(k."${b}"), '') <> ''))`;
const HAS_EMAIL = reach("EMAIL", "email", "email2");
const HAS_PHONE = reach("CALL", "phone", "phone2");
const PROSPECT = `c."status" IN ('TO_CONTACT', 'TO_CALL', 'ON_HOLD')`;
const STATUS_SQL: Record<string, string> = {
  NONE: `${PROSPECT} AND NOT ${HAS_EMAIL} AND NOT ${HAS_PHONE}`,
  TO_CONTACT: `${PROSPECT} AND ${HAS_EMAIL}`,
  TO_CALL: `${PROSPECT} AND ${HAS_PHONE}`,
  DEMO_SCHEDULED: `c."status" = 'DEMO_SCHEDULED'`,
  TESTING: `c."status" = 'TESTING'`,
  AWAITING_TEST: `c."status" = 'AWAITING_TEST'`,
  PILOT_1: `c."status" = 'PILOT_1'`,
  PILOT_2: `c."status" = 'PILOT_2'`,
  AWAITING_PRODUCTION: `c."status" = 'AWAITING_PRODUCTION'`,
  DEPLOYMENT: `c."status" = 'DEPLOYMENT'`,
  LOST: `c."status" = 'LOST'`,
};
/** Le statut vient d'une liste fixe (jamais collé tel quel dans la requête). */
const byStatus = (status?: string) => (status && STATUS_SQL[status] ? `AND (${STATUS_SQL[status]})` : "");

/** Plateforme : une valeur de la liste fixe (jamais collée telle quelle), ou « none » pour les fiches sans plateforme. */
const byCms = (cms?: string) => (cms === "none" ? `AND c."cms" IS NULL` : cms && Object.hasOwn(companyCmsLabels, cms) ? `AND c."cms" = '${cms}'` : "");

/** Pertinence : une valeur de la liste fixe (jamais collée telle quelle). */
const RELEVANCES = ["EXTREMELY", "VERY", "MEDIUM"];
const byRelevance = (r?: string) => (r && RELEVANCES.includes(r) ? `AND c."relevance" = '${r}'` : "");

const ORDER_BY_RELEVANCE = `CASE c."relevance" WHEN 'EXTREMELY' THEN 0 WHEN 'VERY' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
         (SELECT COUNT(*) FROM "Contact" k WHERE k."companyId" = c."id") ASC, c."score" DESC NULLS LAST, c."name" ASC`;

/** « Généraliste & divers » puis « Sans catégorie » : en bas de la liste des catégories, quel que soit leur effectif. */
const lastRank = (sector: string) => (sector === "none" ? 2 : sector === GENERAL_CATEGORY ? 1 : 0);

/**
 * Onglet PrestaShop : le « secteur » du filtre est la catégorie de la boutique (son secteur, sinon celle lue sur son site ou déduite de son nom, sinon « Généraliste & divers » :
 * aucune boutique n'est sans catégorie ; « none » ne sert plus qu'aux anciens liens).
 * Elle se calcule en code : on lit toutes les boutiques de l'onglet (identité seulement), puis les effectifs et le filtre se font ici.
 */
async function triCandidatesPresta(f: TriFilters, limit: number) {
  const where = base("presta", f.gap);
  const names = sectorNames(await getSectorExtras());
  const wide = await prisma.$queryRawUnsafe<(ScoreRow & { id: string })[]>(
    `SELECT c."id", c."name", c."website", c."tags", c."sector", c."productCount", c."avgPrice", c."monthlyVisits", c."cms"::text AS "cms", c."revenue", c."revenueYear", c."trafficRank", c."shopCategory", c."size"
     FROM "Company" c WHERE ${where} ORDER BY c."createdAt" DESC, ${ORDER_BY_RELEVANCE}`
  );
  // Classées par score de pertinence Parcel (croissant par défaut) ; à score égal, les dernières ajoutées d'abord.
  const sign = f.order === "desc" ? -1 : 1;
  const withCategory = wide
    .map((r) => ({ id: r.id, category: categoryOf({ name: r.name ?? "", website: r.website, tags: r.tags ?? [], sector: r.sector, shopCategory: r.shopCategory }, names).category, score: suggestionFor(r).score }))
    .sort((a, b) => sign * (a.score - b.score));
  // Statut choisi : seules ces fiches comptent pour les effectifs par catégorie et pour la liste.
  const statusIds = f.status
    ? new Set((await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT c."id" FROM "Company" c WHERE ${where} ${byStatus(f.status)}`)).map((r) => r.id))
    : null;
  const counted = statusIds ? withCategory.filter((r) => statusIds.has(r.id)) : withCategory;
  const tally = new Map<string, number>();
  for (const r of counted) tally.set(r.category ?? "none", (tally.get(r.category ?? "none") ?? 0) + 1);
  const sectors = [...tally].map(([sector, n]) => ({ sector, n })).sort((a, b) => lastRank(a.sector) - lastRank(b.sector) || b.n - a.n || a.sector.localeCompare(b.sector));
  const want = f.sector?.toLowerCase();
  const inCategory = (r: { category: string | null }) => !want || (want === "none" ? !r.category : r.category?.toLowerCase() === want);
  const picked = counted.filter(inCategory);
  // Effectifs par statut et total : la catégorie est appliquée, pas le statut.
  const scope = want ? withCategory.filter(inCategory).map((r) => r.id) : null;
  const byScope = `AND ($1::text[] IS NULL OR c."id" = ANY($1::text[]))`;
  const [statuses, all] = await Promise.all([
    prisma.$queryRawUnsafe<{ status: string; n: number }[]>(
      `SELECT 'NONE' AS status, COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${byScope} AND (${STATUS_SQL.NONE})
       UNION ALL SELECT 'TO_CONTACT', COUNT(*)::int FROM "Company" c WHERE ${where} ${byScope} AND (${STATUS_SQL.TO_CONTACT})
       UNION ALL SELECT 'TO_CALL', COUNT(*)::int FROM "Company" c WHERE ${where} ${byScope} AND (${STATUS_SQL.TO_CALL})
       UNION ALL SELECT c."status"::text, COUNT(*)::int FROM "Company" c WHERE ${where} ${byScope} AND NOT (${PROSPECT}) GROUP BY c."status"`,
      scope
    ),
    prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${byScope}`, scope),
  ]);
  return {
    ids: picked.slice(0, Math.max(1, Math.floor(limit))).map((r) => r.id),
    total: picked.length,
    sectors,
    statuses,
    all: all[0]?.n ?? 0,
    platforms: [] as { cms: string; n: number }[],
    relevances: [] as { relevance: string; n: number }[],
  };
}

export async function triCandidates(f: TriFilters, limit = 200) {
  if (f.mode === "presta") return triCandidatesPresta(f, limit);
  const where = base(f.mode, f.gap);
  const sector = f.sector ?? null;
  const status = byStatus(f.status);
  const cms = byCms(f.cms);
  const rel = byRelevance(f.relevance);
  const order = ORDER_BY_RELEVANCE;
  // Onglets Shopify et Autres : classés par score de pertinence Parcel, croissant par défaut (le score se calcule en code : on lit les données des fiches, au plus 5 000).
  const scored = f.mode === "shopify" || f.mode === "autres";
  const [rows, sectors, statuses, all, platforms, relevances] = await Promise.all([
    scored
      ? prisma.$queryRawUnsafe<(ScoreRow & { id: string; total: number })[]>(
          `SELECT c."id", COUNT(*) OVER()::int AS total, c."name", c."sector", c."tags", c."website", c."productCount", c."avgPrice", c."monthlyVisits", c."cms"::text AS "cms", c."revenue", c."revenueYear", c."trafficRank", c."shopCategory", c."size"
           FROM "Company" c WHERE ${where} ${bySector(1)} ${status} ${cms} ${rel} ORDER BY ${order} LIMIT 5000`,
          sector
        )
      : prisma.$queryRawUnsafe<{ id: string; total: number }[]>(
          `SELECT c."id", COUNT(*) OVER()::int AS total FROM "Company" c WHERE ${where} ${bySector(1)} ${status} ${cms} ${rel}
           ORDER BY ${order}
           LIMIT ${Math.max(1, Math.floor(limit))}`,
          sector
        ),
    // Effectifs affichés à gauche : chaque groupe est compté avec l'autre filtre appliqué (sauf le sien).
    prisma.$queryRawUnsafe<{ sector: string; n: number }[]>(
      `SELECT COALESCE(NULLIF(BTRIM(c."sector"), ''), 'none') AS sector, COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${status} ${cms} ${rel}
       GROUP BY 1 ORDER BY n DESC, 1 ASC LIMIT 80`
    ),
    prisma.$queryRawUnsafe<{ status: string; n: number }[]>(
      `SELECT 'NONE' AS status, COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${bySector(1)} ${cms} ${rel} AND (${STATUS_SQL.NONE})
       UNION ALL SELECT 'TO_CONTACT', COUNT(*)::int FROM "Company" c WHERE ${where} ${bySector(1)} ${cms} ${rel} AND (${STATUS_SQL.TO_CONTACT})
       UNION ALL SELECT 'TO_CALL', COUNT(*)::int FROM "Company" c WHERE ${where} ${bySector(1)} ${cms} ${rel} AND (${STATUS_SQL.TO_CALL})
       UNION ALL SELECT c."status"::text, COUNT(*)::int FROM "Company" c WHERE ${where} ${bySector(1)} ${cms} ${rel} AND NOT (${PROSPECT}) GROUP BY c."status"`,
      sector
    ),
    prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${bySector(1)} ${cms} ${rel}`, sector),
    prisma.$queryRawUnsafe<{ cms: string; n: number }[]>(
      `SELECT COALESCE(c."cms"::text, 'none') AS cms, COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${bySector(1)} ${status} ${rel} GROUP BY 1 ORDER BY n DESC`,
      sector
    ),
    // Pertinences (onglet À contacter) : comptées avec les autres filtres, sauf la pertinence.
    f.mode === "contacts"
      ? prisma.$queryRawUnsafe<{ relevance: string; n: number }[]>(
          `SELECT c."relevance"::text AS relevance, COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${bySector(1)} ${status} ${cms} GROUP BY 1`,
          sector
        )
      : [],
  ]);
  const ranked = scored ? rows.map((r) => ({ id: r.id, score: suggestionFor(r as unknown as ScoreRow).score })).sort((a, b) => (f.order === "desc" ? -1 : 1) * (a.score - b.score)).slice(0, Math.max(1, Math.floor(limit))) : rows;
  return { ids: ranked.map((r) => r.id), total: rows[0]?.total ?? 0, sectors, statuses, all: all[0]?.n ?? 0, platforms, relevances };
}

/** Nombre de fiches de chaque onglet, sans aucun filtre (pastilles des onglets) : c'est aussi le « Tous » de la liste quand aucun filtre n'est choisi. */
export async function triTotals() {
  const n = (mode: TriView) => prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Company" c WHERE ${base(mode, "any")}`).then((r) => r[0]?.n ?? 0);
  const [shopify, presta, autres, contacts, tier, resultat] = await Promise.all([n("shopify"), n("presta"), n("autres"), n("contacts"), n("tier"), n("resultat")]);
  return { shopify, presta, autres, contacts, tier, resultat };
}

/**
 * Chiffres du tableau de bord : ce qui manque aux fiches « À contacter » (emails, mobile, les deux) et le détail par plateforme.
 * Mêmes définitions que les onglets du Tri : les chiffres des deux écrans sont toujours identiques.
 */
export async function triOverview() {
  const n = (where: string) => prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Company" c WHERE ${where}`).then((r) => r[0]?.n ?? 0);
  const stages = `(${FOLLOW_STATUSES.map((s) => `'${s}'`).join(", ")})`;
  const inPipeline = `(c."relevance" IS NULL OR c."relevance" <> 'LOW')`;
  const [any, email, phone, platforms] = await Promise.all([
    n(base("contacts", "any")),
    n(base("contacts", "email")),
    n(base("contacts", "phone")),
    prisma.$queryRawUnsafe<{ cms: string; total: number; toSort: number; toContact: number; following: number; lost: number; archived: number }[]>(
      `SELECT COALESCE(c."cms"::text, 'none') AS cms, COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE c."relevance" IS NULL)::int AS "toSort",
         COUNT(*) FILTER (WHERE ${base("contacts", "any")})::int AS "toContact",
         COUNT(*) FILTER (WHERE c."status" IN ${stages} AND ${inPipeline})::int AS following,
         COUNT(*) FILTER (WHERE c."status" = 'LOST' AND ${inPipeline})::int AS lost,
         COUNT(*) FILTER (WHERE c."relevance" = 'LOW')::int AS archived
       FROM "Company" c GROUP BY 1 ORDER BY total DESC`
    ),
  ]);
  return { any, email, phone, both: email + phone - any, platforms };
}

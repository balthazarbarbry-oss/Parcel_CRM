import { prisma } from "@/lib/prisma";
import { companyCmsLabels } from "@/lib/labels";
import { TRI_EMAILS, TRI_MOBILES, type TriGap, type TriView } from "@/lib/triQueueShared";

/**
 * Page « Tri » : les fiches à compléter, une par une, en trois onglets dont les chiffres se recoupent.
 * - « shopify » / « presta » : les entreprises sans critère de pertinence de cette plateforme (« autres » : les autres plateformes ou plateforme inconnue) ;
 * - « contacts » (À contacter) : toutes les entreprises déjà classées (hors « Peu »), quelle que soit la plateforme, qui n'ont pas encore 2 emails et 1 mobile 06/07.
 * Ordre : les plus pertinentes d'abord, puis celles qui ont le moins de contacts (les plus pertinentes sans contact en tête), puis le score.
 * Requêtes SQL fixes et paramétrées (le nombre d'emails / de mobiles se compte en base, jamais en chargeant toutes les fiches).
 */
export type TriFilters = { mode: TriView; sector?: string; status?: string; cms?: string; gap: TriGap };

// Adresses email distinctes de la fiche (un même email sur deux contacts ne compte qu'une fois).
const EMAILS = `(SELECT COUNT(DISTINCT LOWER(BTRIM(v.e))) FROM "Contact" k, LATERAL (VALUES (k."email"), (k."email2")) v(e) WHERE k."companyId" = c."id" AND COALESCE(BTRIM(v.e), '') <> '')`;
// Mobiles 06/07 : même règle que isMobileNumber (contactPlan.ts) — chiffres seuls, préfixe 0, 33, +33 ou 0033, puis 6 ou 7 et au moins 7 chiffres.
const MOBILES = `(SELECT COUNT(*) FROM "Contact" k, LATERAL (VALUES (k."phone"), (k."phone2")) v(p) WHERE k."companyId" = c."id" AND regexp_replace(COALESCE(v.p, ''), '[^0-9+]', '', 'g') ~ '^(\\+33|0033|33|0)[67][0-9]{7,}')`;

function base(mode: TriView, gap: TriGap) {
  if (mode === "shopify") return `c."relevance" IS NULL AND c."cms" = 'SHOPIFY'`;
  if (mode === "presta") return `c."relevance" IS NULL AND c."cms" = 'PRESTASHOP'`;
  if (mode === "autres") return `c."relevance" IS NULL AND (c."cms" IS NULL OR c."cms" NOT IN ('SHOPIFY', 'PRESTASHOP'))`;
  const missing = gap === "phone" ? `${MOBILES} < ${TRI_MOBILES}` : gap === "email" ? `${EMAILS} < ${TRI_EMAILS}` : `(${MOBILES} < ${TRI_MOBILES} OR ${EMAILS} < ${TRI_EMAILS})`;
  return `c."relevance" IS NOT NULL AND c."relevance" <> 'LOW' AND ${missing}`;
}

const bySector = (n: number) => `AND ($${n}::text IS NULL OR LOWER(c."sector") = LOWER($${n}))`;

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
  PROPOSAL_TO_SEND: `c."status" = 'PROPOSAL_TO_SEND'`,
  NEGOTIATION_CALL: `c."status" = 'NEGOTIATION_CALL'`,
  WON: `c."status" = 'WON'`,
  DEPLOYMENT: `c."status" = 'DEPLOYMENT'`,
  LOST: `c."status" = 'LOST'`,
};
/** Le statut vient d'une liste fixe (jamais collé tel quel dans la requête). */
const byStatus = (status?: string) => (status && STATUS_SQL[status] ? `AND (${STATUS_SQL[status]})` : "");

/** Plateforme : une valeur de la liste fixe (jamais collée telle quelle), ou « none » pour les fiches sans plateforme. */
const byCms = (cms?: string) => (cms === "none" ? `AND c."cms" IS NULL` : cms && Object.hasOwn(companyCmsLabels, cms) ? `AND c."cms" = '${cms}'` : "");

export async function triCandidates(f: TriFilters, limit = 200) {
  const where = base(f.mode, f.gap);
  const sector = f.sector ?? null;
  const status = byStatus(f.status);
  const cms = byCms(f.cms);
  const [rows, sectors, statuses, all, platforms] = await Promise.all([
    prisma.$queryRawUnsafe<{ id: string; total: number }[]>(
      `SELECT c."id", COUNT(*) OVER()::int AS total FROM "Company" c WHERE ${where} ${bySector(1)} ${status} ${cms}
       ORDER BY ${f.mode === "presta" ? `c."createdAt" DESC,` : ""} CASE c."relevance" WHEN 'EXTREMELY' THEN 0 WHEN 'VERY' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
         (SELECT COUNT(*) FROM "Contact" k WHERE k."companyId" = c."id") ASC, c."score" DESC NULLS LAST, c."name" ASC
       LIMIT ${Math.max(1, Math.floor(limit))}`,
      sector
    ),
    // Effectifs affichés à gauche : chaque groupe est compté avec l'autre filtre appliqué (sauf le sien).
    prisma.$queryRawUnsafe<{ sector: string; n: number }[]>(
      `SELECT c."sector" AS sector, COUNT(*)::int AS n FROM "Company" c WHERE ${where} AND c."sector" IS NOT NULL ${status} ${cms}
       GROUP BY c."sector" ORDER BY n DESC, c."sector" ASC LIMIT 80`
    ),
    prisma.$queryRawUnsafe<{ status: string; n: number }[]>(
      `SELECT 'NONE' AS status, COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${bySector(1)} ${cms} AND (${STATUS_SQL.NONE})
       UNION ALL SELECT 'TO_CONTACT', COUNT(*)::int FROM "Company" c WHERE ${where} ${bySector(1)} ${cms} AND (${STATUS_SQL.TO_CONTACT})
       UNION ALL SELECT 'TO_CALL', COUNT(*)::int FROM "Company" c WHERE ${where} ${bySector(1)} ${cms} AND (${STATUS_SQL.TO_CALL})
       UNION ALL SELECT c."status"::text, COUNT(*)::int FROM "Company" c WHERE ${where} ${bySector(1)} ${cms} AND NOT (${PROSPECT}) GROUP BY c."status"`,
      sector
    ),
    prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${bySector(1)} ${cms}`, sector),
    prisma.$queryRawUnsafe<{ cms: string; n: number }[]>(
      `SELECT COALESCE(c."cms"::text, 'none') AS cms, COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${bySector(1)} ${status} GROUP BY 1 ORDER BY n DESC`,
      sector
    ),
  ]);
  return { ids: rows.map((r) => r.id), total: rows[0]?.total ?? 0, sectors, statuses, all: all[0]?.n ?? 0, platforms };
}

/** Nombre de fiches de chaque onglet, sans aucun filtre (pastilles des onglets) : c'est aussi le « Tous » de la liste quand aucun filtre n'est choisi. */
export async function triTotals() {
  const n = (mode: TriView) => prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Company" c WHERE ${base(mode, "any")}`).then((r) => r[0]?.n ?? 0);
  const [shopify, presta, autres, contacts] = await Promise.all([n("shopify"), n("presta"), n("autres"), n("contacts")]);
  return { shopify, presta, autres, contacts };
}

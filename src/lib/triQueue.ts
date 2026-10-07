import { prisma } from "@/lib/prisma";
import { companyCmsLabels } from "@/lib/labels";
import { TRI_TARGET, type TriGap, type TriView } from "@/lib/triQueueShared";

/**
 * Page « Tri » : les fiches à compléter, une par une.
 * - « relevance » : les entreprises sans critère de pertinence ;
 * - « contacts » : les entreprises (dans la pipeline) qui ont moins de 3 numéros de téléphone et/ou moins de 3 adresses email.
 * Ordre : les plus pertinentes d'abord, puis celles qui ont le moins de contacts (les plus pertinentes sans contact en tête), puis le score.
 * Requêtes SQL fixes et paramétrées (le nombre de numéros / emails se compte en base, jamais en chargeant toutes les fiches).
 */
export type TriFilters = { mode: TriView; sector?: string; status?: string; cms?: string; gap: TriGap };

const count = (a: string, b: string) =>
  `(SELECT COALESCE(SUM((CASE WHEN COALESCE(BTRIM(k."${a}"), '') <> '' THEN 1 ELSE 0 END) + (CASE WHEN COALESCE(BTRIM(k."${b}"), '') <> '' THEN 1 ELSE 0 END)), 0) FROM "Contact" k WHERE k."companyId" = c."id")`;
const PHONES = count("phone", "phone2");
const EMAILS = count("email", "email2");

function base(mode: TriView, gap: TriGap) {
  if (mode === "relevance") return `c."relevance" IS NULL`;
  if (mode === "presta") return `c."relevance" IS NULL AND c."cms" = 'PRESTASHOP'`;
  const missing = gap === "phone" ? `${PHONES} < ${TRI_TARGET}` : gap === "email" ? `${EMAILS} < ${TRI_TARGET}` : `(${PHONES} < ${TRI_TARGET} OR ${EMAILS} < ${TRI_TARGET})`;
  return `(c."relevance" IS NULL OR c."relevance" <> 'LOW') AND ${missing}`;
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

/** Nombre de fiches à trier dans chaque mode (pastilles de l'écran). */
export async function triTotals() {
  const n = (mode: TriView) => prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Company" c WHERE ${base(mode, "any")}`).then((r) => r[0]?.n ?? 0);
  const [relevance, contacts, presta] = await Promise.all([n("relevance"), n("contacts"), n("presta")]);
  return { relevance, contacts, presta };
}

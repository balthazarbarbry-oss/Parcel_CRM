import { prisma } from "@/lib/prisma";
import { TRI_TARGET, type TriGap, type TriMode } from "@/lib/triQueueShared";

/**
 * Page « Tri » : les fiches à compléter, une par une.
 * - « relevance » : les entreprises sans critère de pertinence ;
 * - « contacts » : les entreprises (dans la pipeline) qui ont moins de 3 numéros de téléphone et/ou moins de 3 adresses email.
 * Ordre : les plus pertinentes d'abord, puis celles qui ont le moins de contacts (les plus pertinentes sans contact en tête), puis le score.
 * Requêtes SQL fixes et paramétrées (le nombre de numéros / emails se compte en base, jamais en chargeant toutes les fiches).
 */
export type TriFilters = { mode: TriMode; sector?: string; status?: string; gap: TriGap };

const count = (a: string, b: string) =>
  `(SELECT COALESCE(SUM((CASE WHEN COALESCE(BTRIM(k."${a}"), '') <> '' THEN 1 ELSE 0 END) + (CASE WHEN COALESCE(BTRIM(k."${b}"), '') <> '' THEN 1 ELSE 0 END)), 0) FROM "Contact" k WHERE k."companyId" = c."id")`;
const PHONES = count("phone", "phone2");
const EMAILS = count("email", "email2");

function base(mode: TriMode, gap: TriGap) {
  if (mode === "relevance") return `c."relevance" IS NULL`;
  const missing = gap === "phone" ? `${PHONES} < ${TRI_TARGET}` : gap === "email" ? `${EMAILS} < ${TRI_TARGET}` : `(${PHONES} < ${TRI_TARGET} OR ${EMAILS} < ${TRI_TARGET})`;
  return `(c."relevance" IS NULL OR c."relevance" <> 'LOW') AND ${missing}`;
}

const bySector = (n: number) => `AND ($${n}::text IS NULL OR LOWER(c."sector") = LOWER($${n}))`;
const byStatus = (n: number) => `AND ($${n}::text IS NULL OR c."status"::text = $${n})`;

export async function triCandidates(f: TriFilters, limit = 200) {
  const where = base(f.mode, f.gap);
  const sector = f.sector ?? null;
  const status = f.status ?? null;
  const [rows, sectors, statuses] = await Promise.all([
    prisma.$queryRawUnsafe<{ id: string; total: number }[]>(
      `SELECT c."id", COUNT(*) OVER()::int AS total FROM "Company" c WHERE ${where} ${bySector(1)} ${byStatus(2)}
       ORDER BY CASE c."relevance" WHEN 'EXTREMELY' THEN 0 WHEN 'VERY' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
         (SELECT COUNT(*) FROM "Contact" k WHERE k."companyId" = c."id") ASC, c."score" DESC NULLS LAST, c."name" ASC
       LIMIT ${Math.max(1, Math.floor(limit))}`,
      sector,
      status
    ),
    // Effectifs affichés à gauche : chaque groupe est compté avec l'autre filtre appliqué (sauf le sien).
    prisma.$queryRawUnsafe<{ sector: string; n: number }[]>(
      `SELECT c."sector" AS sector, COUNT(*)::int AS n FROM "Company" c WHERE ${where} AND c."sector" IS NOT NULL ${byStatus(1)}
       GROUP BY c."sector" ORDER BY n DESC, c."sector" ASC LIMIT 80`,
      status
    ),
    prisma.$queryRawUnsafe<{ status: string; n: number }[]>(
      `SELECT c."status"::text AS status, COUNT(*)::int AS n FROM "Company" c WHERE ${where} ${bySector(1)} GROUP BY c."status"`,
      sector
    ),
  ]);
  return { ids: rows.map((r) => r.id), total: rows[0]?.total ?? 0, sectors, statuses };
}

/** Nombre de fiches à trier dans chaque mode (pastilles de l'écran). */
export async function triTotals() {
  const [rel, contacts] = await Promise.all([
    prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Company" c WHERE ${base("relevance", "any")}`),
    prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "Company" c WHERE ${base("contacts", "any")}`),
  ]);
  return { relevance: rel[0]?.n ?? 0, contacts: contacts[0]?.n ?? 0 };
}

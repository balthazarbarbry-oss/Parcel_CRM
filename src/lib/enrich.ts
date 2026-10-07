import { prisma } from "@/lib/prisma";
import { lookupSiren } from "@/lib/entreprisesApi";
import { findSiren } from "@/lib/sirenFinder";
import { looksLikeUrl, nameFromDomain } from "@/lib/dedupe";
import { analyzeSite } from "@/lib/siteAnalysis";
import { standardizeSector } from "@/lib/sectors";
import { getSectorExtras } from "@/lib/sectorSettings";
import type { Prisma } from "@/generated/prisma";

const BATCH = 8;

const departmentOf = (postalCode: string) => (/^9[78]/.test(postalCode) ? postalCode.slice(0, 3) : postalCode.slice(0, 2));
const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);

/**
 * Complète une fiche toute seule : analyse du site (CMS, catalogue, réseaux), SIREN retrouvé s'il manque (mentions légales du site, Pappers
 * ou annuaire), puis l'annuaire des entreprises (raison sociale, NAF, adresse, CA, effectif, dirigeant).
 * Ne remplit que les champs vides, n'écrase jamais une saisie. Le dirigeant devient le premier contact d'une fiche qui n'en a pas.
 */
export async function enrichCompany(id: string) {
  const c = await prisma.company.findUnique({ where: { id }, include: { _count: { select: { contacts: true } } } });
  if (!c) return null;
  const data: Prisma.CompanyUpdateInput = { enrichedAt: new Date() };
  const filled: string[] = [];
  const fill = <K extends keyof typeof c>(key: K, value: (typeof c)[K] | undefined) => {
    if (value != null && value !== "" && (c[key] == null || c[key] === "")) {
      (data as Record<string, unknown>)[key as string] = value;
      filled.push(String(key));
    }
  };

  // Site d'abord : son nom affiché aide à retrouver le SIREN, et remplace le nom provisoire tiré du domaine (import d'une liste de sites).
  let siteName: string | null = null;
  if (c.website) {
    const site = await analyzeSite(c.website).catch(() => null);
    if (site?.ok) {
      siteName = site.name;
      fill("cms", site.cms ?? undefined);
      fill("linkedin", site.socials.linkedin);
      fill("instagram", site.socials.instagram);
      fill("facebook", site.socials.facebook);
      fill("productCount", site.catalogue?.productCount ?? undefined);
      fill("avgPrice", site.catalogue?.avgPrice ?? undefined);
    }
  }
  // Nom provisoire : tiré du domaine, ou l'adresse du site elle-même (fichier où les sites étaient dans la colonne du nom).
  const provisionalName = !!c.website && (c.name === nameFromDomain(c.website) || looksLikeUrl(c.name));
  // Pas de SIREN : mentions légales du site, puis recherche par nom (Pappers si la clé est configurée, sinon l'annuaire officiel).
  let siren = c.siren?.replace(/\s/g, "") || null;
  if (!siren && c.website) {
    const found = await findSiren(c.website, [siteName ?? "", provisionalName ? "" : c.name]).catch(() => null);
    if (found) {
      siren = found.siren;
      data.siren = siren;
      filled.push(`siren (${found.via})`);
    }
  }
  let officialName: string | undefined;
  if (siren) {
    const found = await lookupSiren(siren).catch(() => null);
    if (found) {
      const f = found.fields;
      officialName = f.name;
      fill("legalName", f.legalName);
      fill("naf", f.naf);
      fill("sector", f.sector ? standardizeSector(f.sector, await getSectorExtras()) : undefined);
      fill("size", f.size);
      fill("address", f.address);
      fill("postalCode", f.postalCode);
      fill("department", f.postalCode ? departmentOf(f.postalCode) : undefined);
      fill("city", f.city);
      fill("revenue", num(f.revenue));
      fill("revenueYear", f.revenueYear);
      const boss = found.people[0];
      if (boss && c._count.contacts === 0) {
        data.contacts = { create: [{ name: boss.name, role: boss.role || "Dirigeant", isDecisionMaker: true, isPrimary: true }] };
        filled.push("contact");
      }
    }
  }
  // Nom provisoire (domaine) remplacé par le nom affiché sur le site, sinon celui de l'annuaire.
  if (provisionalName && (siteName || officialName || looksLikeUrl(c.name))) {
    data.name = (siteName || officialName || nameFromDomain(c.website))!.slice(0, 120);
    filled.push("name");
  }
  await prisma.company.update({ where: { id }, data });
  return filled;
}

/**
 * Fiches dont le nom est l'adresse d'un site et qui n'ont pas de site (import où les sites étaient dans la colonne du nom) :
 * l'adresse devient leur site et elles repartent dans la file d'enrichissement (CMS, SIREN, vrai nom). Une seule requête, sans effet ensuite.
 */
async function repairUrlNames() {
  await prisma.$executeRawUnsafe(
    // Même motif que looksLikeUrl (dedupe.ts).
    `UPDATE "Company" SET "website" = BTRIM("name"), "enrichedAt" = NULL WHERE "website" IS NULL AND BTRIM("name") ~* '^(https?://)?(www[.])?(([a-z0-9-]+[.])+[a-z]{2,}|localhost)(:[0-9]+)?(/[^[:space:]]*)?$'`
  );
}

const pendingWhere: Prisma.CompanyWhereInput = { enrichedAt: null, OR: [{ siren: { not: null } }, { website: { not: null } }] };

/** Fiches qui attendent d'être complétées. */
export const pendingCount = async () => {
  await repairUrlNames();
  return prisma.company.count({ where: pendingWhere });
};

/**
 * Les nouvelles fiches pas encore enrichies (avec un SIREN ou un site), par lots traités en parallèle : à chaque synchro Gmail d'un onglet
 * ouvert, chaque nuit, et en continu après un import (bandeau de la liste des entreprises, jusqu'à `untilMs`).
 */
export async function enrichPending(opts: { batch?: number; untilMs?: number } = {}) {
  const batch = opts.batch ?? BATCH;
  const out: Record<string, string[] | null> = {};
  await repairUrlNames();
  do {
    const todo = await prisma.company.findMany({ where: pendingWhere, orderBy: { createdAt: "asc" }, take: batch, select: { id: true, name: true } });
    if (!todo.length) break;
    await Promise.all(
      todo.map(async (t) => {
        // Réservée avant d'être traitée : deux onglets ouverts n'enrichissent jamais la même fiche (pas de dirigeant en double).
        const { count } = await prisma.company.updateMany({ where: { id: t.id, enrichedAt: null }, data: { enrichedAt: new Date() } });
        if (count) out[t.name] = await enrichCompany(t.id).catch(() => null);
      })
    );
  } while (opts.untilMs && Date.now() < opts.untilMs);
  // Fiches sans SIREN ni site : rien à chercher, elles ne repassent pas.
  await prisma.company.updateMany({ where: { enrichedAt: null, siren: null, website: null }, data: { enrichedAt: new Date() } });
  return out;
}

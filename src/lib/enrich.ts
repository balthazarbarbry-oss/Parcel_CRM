import { subMonths } from "date-fns";
import { prisma } from "@/lib/prisma";
import { lookupSiren, sectorOfNaf, type SirenLookup } from "@/lib/entreprisesApi";
import { findSiren } from "@/lib/sirenFinder";
import { readLegalNotice } from "@/lib/legalNotice";
import { NO_REVENUE, base as triBase } from "@/lib/triQueue";
import { LEGAL_ROLE } from "@/lib/triQueueShared";
import { looksLikeUrl, nameFromDomain } from "@/lib/dedupe";
import { analyzeSite, readSitePage } from "@/lib/siteAnalysis";
import { OTHER_SECTOR, sectorNames, standardizeSector } from "@/lib/sectors";
import { inferFromSite, type PageText } from "@/lib/shopCategory";
import { getSectorExtras } from "@/lib/sectorSettings";
import type { Company, Prisma } from "@/generated/prisma";

const BATCH = 8;
// Lecture de la page d'accueil seule (une requête par site) : on en traite davantage à la fois.
const CATEGORY_BATCH = 30;

const departmentOf = (postalCode: string) => (/^9[78]/.test(postalCode) ? postalCode.slice(0, 3) : postalCode.slice(0, 2));
/** Département de la fiche (saisi, sinon tiré du code postal) : la recherche du SIREN par nom s'y limite. */
const departmentOfCompany = (c: { department: string | null; postalCode: string | null }) => c.department || (c.postalCode ? departmentOf(c.postalCode) : null);
const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);

type Fill = <K extends keyof Company>(key: K, value: Company[K] | undefined) => void;
/** Champ encore vide (un secteur « Autre » aussi : celui de l'annuaire le remplace ; un CA à 0 aussi, la fiche compte comme sans CA). */
const isBlank = (key: keyof Company, v: unknown) => v == null || v === "" || (key === "sector" && v === OTHER_SECTOR) || (key === "revenue" && v === 0);

/** Champs de l'annuaire des entreprises reportés sur la fiche (seulement ceux qui y sont vides : voir `fill`). */
async function fillFromRegistry(f: SirenLookup["fields"], fill: Fill) {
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
  fill("netIncome", num(f.netIncome));
  fill("netIncomeYear", f.netIncomeYear);
}

/**
 * Fiche « À contacter » : recherche Pappers / annuaire. SIREN retrouvé s'il manque (mentions légales du site, Pappers si la clé est configurée, sinon l'annuaire
 * officiel), puis l'annuaire des entreprises : champs vides remplis, dirigeants (personnes, 2 au plus) ajoutés comme décideurs.
 * La fiche est notée « cherchée » ; sans SIREN, elle affiche qu'il faut la compléter à la main. Annuaire en erreur à la lecture du SIREN : rien n'est noté (nouvel essai plus tard).
 */
export async function completeFromRegistry(id: string, opts: { siteRead?: boolean; overwrite?: boolean } = {}): Promise<{ found: boolean; known: boolean; filled: string[] }> {
  const c = await prisma.company.findUnique({ where: { id }, include: { contacts: { select: { name: true, isPrimary: true } } } });
  if (!c) return { found: false, known: false, filled: [] };
  const data: Prisma.CompanyUpdateInput = { registryCheckedAt: new Date() };
  const filled: string[] = [];
  // Lien Pappers collé à la main (`overwrite`) : l'annuaire fait foi et met la fiche à jour ; le secteur, choisi dans le CRM, n'est rempli que s'il manque.
  const fill: Fill = (key, value) => {
    if (value != null && value !== "" && (opts.overwrite && key !== "sector" ? c[key] !== value : isBlank(key, c[key]))) {
      (data as Record<string, unknown>)[key] = value;
      filled.push(String(key));
    }
  };
  let siren = c.siren?.replace(/\s/g, "") || null;
  if (!siren) {
    // Mentions légales déjà lues (completeFromSite) : on ne relit pas le site, on cherche par le nom.
    siren = (await findSiren(opts.siteRead ? null : c.website, [c.name, c.legalName ?? ""], departmentOfCompany(c)))?.siren ?? null;
    if (siren) {
      data.siren = siren;
      filled.push("siren");
    }
  }
  const found = siren ? await lookupSiren(siren) : null;
  if (found) {
    await fillFromRegistry(found.fields, fill);
    // CA et résultat net vont ensemble : pas de CA d'une autre entreprise (ancien SIREN) à côté du résultat de celle-ci.
    if (opts.overwrite && (found.fields.revenue || found.fields.netIncome))
      for (const k of ["revenue", "revenueYear", "netIncome", "netIncomeYear"] as const) if (!(k in data) && c[k] != null) data[k] = null;
    const known = new Set(c.contacts.map((k) => k.name.trim().toLowerCase()));
    const bosses = found.people.filter((p) => p.physical && !known.has(p.name.trim().toLowerCase())).slice(0, 2);
    if (bosses.length) {
      const hasPrimary = c.contacts.some((k) => k.isPrimary);
      data.contacts = { create: bosses.map((b, i) => ({ name: b.name, role: b.role || "Dirigeant", isDecisionMaker: true, isPrimary: !hasPrimary && i === 0 })) };
      filled.push(...bosses.map((b) => `dirigeant ${b.name}`));
    }
  }
  await prisma.company.update({ where: { id }, data });
  // found : un SIREN est connu ; known : l'annuaire a bien une fiche pour ce SIREN.
  return { found: !!siren, known: !!found, filled };
}

const digitsOf = (p: string) => p.replace(/\D/g, "").replace(/^33/, "0");

/**
 * Fiche « À contacter » : lit les mentions légales du site (readLegalNotice). L'email et le numéro généraux trouvés vont sur un contact « Contact »
 * (poste « Mentions légales », complété s'il existe déjà), sans doublon avec les coordonnées déjà sur la fiche ; le SIREN est noté s'il manque.
 * La fiche garde la trace du résultat (legalFound) : rien trouvé = à chercher à la main. Elle reste dans « À contacter » (LEGAL_ROLE ne compte pas).
 */
export async function completeFromSite(id: string): Promise<{ found: boolean; filled: string[] }> {
  const c = await prisma.company.findUnique({ where: { id }, include: { contacts: true } });
  if (!c) return { found: false, filled: [] };
  const notice = c.website ? await readLegalNotice(c.website).catch(() => null) : null;
  const found = !!notice && notice.emails.length + notice.phones.length > 0;
  const data: Prisma.CompanyUpdateInput = { legalFound: found };
  const filled: string[] = [];
  if (notice?.siren && !c.siren?.trim()) {
    data.siren = notice.siren;
    filled.push("siren");
  }
  const knownEmails = new Set(c.contacts.flatMap((k) => [k.email, k.email2]).filter((e): e is string => !!e?.trim()).map((e) => e.trim().toLowerCase()));
  const knownPhones = new Set(c.contacts.flatMap((k) => [k.phone, k.phone2]).filter((p): p is string => !!p?.trim()).map(digitsOf));
  const emails = (notice?.emails ?? []).filter((e) => !knownEmails.has(e));
  const phones = (notice?.phones ?? []).filter((p) => !knownPhones.has(digitsOf(p)));
  if (emails.length || phones.length) {
    const legal = c.contacts.find((k) => k.role === LEGAL_ROLE);
    // Cases libres du contact « Contact » (2 emails, 2 numéros), remplies dans l'ordre.
    const slots = (have: (string | null)[], add: string[]) => {
      const out = [...have];
      for (const v of add) {
        const i = out.findIndex((x) => !x?.trim());
        if (i >= 0) out[i] = v;
      }
      return out;
    };
    const [email, email2] = slots([legal?.email ?? null, legal?.email2 ?? null], emails);
    const [phone, phone2] = slots([legal?.phone ?? null, legal?.phone2 ?? null], phones);
    if (legal) await prisma.contact.update({ where: { id: legal.id }, data: { email, email2, phone, phone2 } });
    else await prisma.contact.create({ data: { companyId: id, name: "Contact", role: LEGAL_ROLE, email, email2, phone, phone2, isPrimary: !c.contacts.some((k) => k.isPrimary) } });
    filled.push("contact");
  }
  await prisma.company.update({ where: { id }, data });
  return { found, filled };
}

/**
 * Chaque nuit, et en continu quand la page Tri est ouverte (bandeau) : les fiches « À contacter » dont les mentions légales n'ont jamais été lues
 * (les plus pertinentes d'abord), 10 à la fois jusqu'à `untilMs` :
 * mentions légales puis Pappers / annuaire.
 */
const toContactPending = async () =>
  Number((await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM "Company" c WHERE ${triBase("contacts", "any")} AND c."legalFound" IS NULL`))[0]?.n ?? 0);

export async function completeToContact({ untilMs }: { untilMs: number }) {
  let done = 0;
  while (Date.now() < untilMs) {
    const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT c."id" FROM "Company" c WHERE ${triBase("contacts", "any")} AND c."legalFound" IS NULL
       ORDER BY CASE c."relevance" WHEN 'EXTREMELY' THEN 0 WHEN 'VERY' THEN 1 ELSE 2 END, c."createdAt" ASC LIMIT 10`
    );
    if (!rows.length) break;
    await Promise.all(
      rows.map(async (r) => {
        // Réservée avant d'être lue (deux onglets ouverts ne la lisent pas deux fois) ; une erreur la laisse notée « rien trouvé », sans boucle.
        const { count } = await prisma.company.updateMany({ where: { id: r.id, legalFound: null }, data: { legalFound: false } });
        if (!count) return;
        await completeFromSite(r.id).catch(() => null);
        await completeFromRegistry(r.id, { siteRead: true }).catch(() => null);
        const c = await prisma.company.findUnique({ where: { id: r.id }, select: { sector: true } });
        if (noSector(c?.sector)) await readCategory(r.id).catch(() => null);
      })
    );
    done += rows.length;
  }
  return done;
}

/** Fiches avec un CA mais sans résultat net, dont le SIREN est connu : le résultat net publié est repris à côté du CA. */
const NET_MISSING = `COALESCE(c."revenue", 0) > 0 AND c."netIncome" IS NULL AND COALESCE(c."siren", '') <> '' AND c."status" <> 'LOST' AND (c."relevance" IS NULL OR c."relevance" <> 'LOW')`;
/**
 * Fiches sans CA (onglets Tier et Résultat du Tri), ou avec un CA sans résultat net, jamais cherchées en profondeur, ou cherchées il y a plus de 6 mois
 * (de nouveaux comptes ont pu être déposés).
 */
const REVENUE_DUE = `(${NO_REVENUE} OR (${NET_MISSING})) AND (c."revenueCheckedAt" IS NULL OR c."revenueCheckedAt" < $1)`;
const revenueStale = () => subMonths(new Date(), 6);
const revenuePending = async () => Number((await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT COUNT(*) AS n FROM "Company" c WHERE ${REVENUE_DUE}`, revenueStale()))[0]?.n ?? 0);

/**
 * Fiche sans CA : recherche approfondie. SIREN de la fiche, sinon celui des mentions légales du site (jamais celui de l'hébergeur ou de l'agence),
 * sinon un nom identique et seul dans le département de la fiche (Pappers si la clé est configurée, puis l'annuaire officiel). Puis le CA publié
 * (annuaire, sinon Pappers) et le résultat net (seul, il remplit l'onglet « Résultat » du Tri). Rien n'est deviné : seuls les chiffres publiés sont repris.
 * null : déjà prise par une autre recherche. Erreur (annuaire en panne, trop de requêtes) : la fiche repassera.
 */
export async function searchRevenue(id: string) {
  const { count } = await prisma.company.updateMany({ where: { id, OR: [{ revenueCheckedAt: null }, { revenueCheckedAt: { lt: revenueStale() } }] }, data: { revenueCheckedAt: new Date() } });
  if (!count) return null;
  try {
    return await completeFromRegistry(id);
  } catch (e) {
    await prisma.company.update({ where: { id }, data: { revenueCheckedAt: null } });
    throw e;
  }
}

/** Chaque nuit, et quand la page Tri est ouverte (bandeau) : les fiches sans CA, 4 à la fois (l'annuaire limite les recherches par seconde), jusqu'à `untilMs`. */
export async function searchRevenuePending({ untilMs }: { untilMs: number }) {
  let done = 0;
  while (Date.now() < untilMs) {
    const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
      `SELECT c."id" FROM "Company" c WHERE ${REVENUE_DUE}
       ORDER BY c."revenueCheckedAt" ASC NULLS FIRST, CASE c."relevance" WHEN 'EXTREMELY' THEN 0 WHEN 'VERY' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END, c."createdAt" ASC LIMIT 4`,
      revenueStale()
    );
    if (!rows.length) break;
    const results = await Promise.allSettled(rows.map((r) => searchRevenue(r.id)));
    done += results.filter((r) => r.status === "fulfilled" && r.value).length;
    // Annuaire en panne ou trop sollicité : on s'arrête là, la suite au prochain passage.
    if (results.some((r) => r.status === "rejected")) break;
  }
  return done;
}

/**
 * Complète une fiche toute seule : analyse du site (CMS, catalogue, réseaux), SIREN retrouvé s'il manque (mentions légales du site, Pappers
 * ou annuaire), puis l'annuaire des entreprises (raison sociale, NAF, adresse, CA, effectif, dirigeant).
 * Ne remplit que les champs vides, n'écrase jamais une saisie. Le dirigeant devient le premier contact d'une fiche qui n'en a pas.
 */
export async function enrichCompany(id: string) {
  const c = await prisma.company.findUnique({ where: { id }, include: { _count: { select: { contacts: true } } } });
  if (!c) return null;
  // L'analyse du site (CMS compris) se fait ici quand il y a un site : inutile de la refaire à part.
  const data: Prisma.CompanyUpdateInput = { enrichedAt: new Date(), ...(c.website ? { cmsCheckedAt: new Date() } : {}) };
  const filled: string[] = [];
  const fill: Fill = (key, value) => {
    if (value != null && value !== "" && isBlank(key, c[key])) {
      (data as Record<string, unknown>)[key] = value;
      filled.push(String(key));
    }
  };

  // Site d'abord : son nom affiché aide à retrouver le SIREN, et remplace le nom provisoire tiré du domaine (import d'une liste de sites).
  let siteName: string | null = null;
  let page: PageText | null = null;
  if (c.website) {
    const site = await analyzeSite(c.website).catch(() => null);
    if (site?.ok) {
      siteName = site.name;
      page = site.page ?? null;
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
    const found = await findSiren(c.website, [siteName ?? "", provisionalName ? "" : c.name], departmentOfCompany(c)).catch(() => null);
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
      officialName = found.fields.name;
      await fillFromRegistry(found.fields, fill);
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
  // Fiche sans secteur (toutes plateformes) : il se déduit de la page d'accueil déjà lue, du nom et de l'adresse du site (rien à relire ensuite).
  if (noSector(c.sector) && !data.sector && !c.shopCategoryAt) {
    const category = inferFromSite(c, page ?? { head: "", body: "" }, sectorNames(await getSectorExtras()));
    data.shopCategory = category;
    data.shopCategoryAt = new Date();
    if (category) {
      data.sector = category;
      filled.push("secteur");
    }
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

/**
 * Fiches déjà complétées mais dont la plateforme (CMS) est « non renseignée » alors qu'elles ont un site, jamais cherchée : la plateforme se détecte sur le site.
 * (Les fiches pas encore complétées passent par enrichCompany, qui analyse le site elle-même.)
 */
const cmsPendingWhere: Prisma.CompanyWhereInput = { enrichedAt: { not: null }, cms: null, cmsCheckedAt: null, website: { not: null } };

const noSector = (sector: string | null | undefined) => !sector?.trim() || sector === OTHER_SECTOR;
const NO_SECTOR: Prisma.CompanyWhereInput[] = [{ sector: null }, { sector: "" }, { sector: OTHER_SECTOR }];

/**
 * Fiches sans secteur (vide ou « Autre »), toutes plateformes, hors « Peu » (hors pipeline), jamais lues : le secteur se déduit de la page d'accueil,
 * du nom et de l'adresse du site. Dernière étape de la file : elle passe après l'enrichissement complet et la détection de la plateforme.
 */
const categoryPendingWhere: Prisma.CompanyWhereInput = {
  shopCategoryAt: null,
  AND: [{ OR: NO_SECTOR }, { OR: [{ relevance: null }, { relevance: { not: "LOW" } }] }],
};

/**
 * Secteur d'après le code NAF s'il est parlant, sinon d'après la page d'accueil du site (sans site : le nom et les tags seuls) : noté sur la fiche s'il est toujours vide,
 * jamais à la place d'un secteur choisi. Rien de reconnu : la fiche reste « sans secteur », à classer à la main.
 */
export async function readCategory(id: string) {
  const c = await prisma.company.findUnique({ where: { id }, select: { name: true, website: true, tags: true, naf: true } });
  if (!c) return null;
  // Code NAF déjà connu (annuaire) et parlant : il suffit, sans lire le site.
  const fromNaf = sectorOfNaf(c.naf);
  const page = c.website && !fromNaf ? await readSitePage(c.website).catch(() => null) : null;
  const category = fromNaf || inferFromSite(c, page ?? { head: "", body: "" }, sectorNames(await getSectorExtras()));
  await prisma.company.update({ where: { id }, data: { shopCategory: category } });
  if (category) await prisma.company.updateMany({ where: { id, OR: NO_SECTOR }, data: { sector: category } });
  return category;
}

/**
 * Détecte la plateforme d'un site (Shopify, PrestaShop, WooCommerce…) et la note sur la fiche, avec le nombre de produits et le prix moyen quand le site les donne.
 * Ne remplit que les champs vides ; un site introuvable ou sans plateforme reconnue est noté « cherché » et ne repasse pas.
 */
export async function detectCms(id: string) {
  const c = await prisma.company.findUnique({ where: { id }, select: { website: true, productCount: true, avgPrice: true } });
  if (!c?.website) return null;
  const site = await analyzeSite(c.website).catch(() => null);
  const cms = site?.ok ? site.cms : null;
  await prisma.company.updateMany({ where: { id, cms: null }, data: { cmsCheckedAt: new Date(), ...(cms ? { cms } : {}) } });
  if (cms && site?.catalogue) {
    if (c.productCount == null && site.catalogue.productCount != null) await prisma.company.updateMany({ where: { id, productCount: null }, data: { productCount: site.catalogue.productCount } });
    if (c.avgPrice == null && site.catalogue.avgPrice != null) await prisma.company.updateMany({ where: { id, avgPrice: null }, data: { avgPrice: site.catalogue.avgPrice } });
  }
  return cms;
}

/** Fiches qui attendent d'être complétées (plateforme, secteur, mentions légales d'une fiche « À contacter » encore à lire, ou CA d'une fiche sans CA à chercher). */
export const pendingCount = async () => {
  await repairUrlNames();
  const [full, cms, category, toContact, revenue] = await Promise.all([
    prisma.company.count({ where: pendingWhere }),
    prisma.company.count({ where: cmsPendingWhere }),
    prisma.company.count({ where: categoryPendingWhere }),
    toContactPending(),
    revenuePending(),
  ]);
  return full + cms + category + toContact + revenue;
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
    if (!todo.length) {
      // Plus rien à compléter : on détecte la plateforme des fiches qui n'en ont pas.
      const cmsTodo = await prisma.company.findMany({ where: cmsPendingWhere, orderBy: { createdAt: "asc" }, take: batch, select: { id: true, name: true } });
      if (!cmsTodo.length) {
        // Puis le secteur des fiches qui n'en ont pas.
        const catTodo = await prisma.company.findMany({ where: categoryPendingWhere, orderBy: { createdAt: "asc" }, take: Math.max(batch, CATEGORY_BATCH), select: { id: true, name: true } });
        if (!catTodo.length) break;
        await Promise.all(
          catTodo.map(async (t) => {
            // Réservée avant d'être lue, comme les autres étapes.
            const { count } = await prisma.company.updateMany({ where: { id: t.id, shopCategoryAt: null }, data: { shopCategoryAt: new Date() } });
            if (count) out[t.name] = (await readCategory(t.id).catch(() => null)) ? ["catégorie"] : [];
          })
        );
        continue;
      }
      await Promise.all(
        cmsTodo.map(async (t) => {
          // Réservée avant d'être traitée, comme pour l'enrichissement complet.
          const { count } = await prisma.company.updateMany({ where: { id: t.id, cmsCheckedAt: null }, data: { cmsCheckedAt: new Date() } });
          if (count) out[t.name] = (await detectCms(t.id).catch(() => null)) ? ["cms"] : [];
        })
      );
      continue;
    }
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

import type { Prisma, PipelineStatus, CompanyRelevance } from "@/generated/prisma";
import { ARCHIVED, pipelineStatusOrder, companyRelevanceOrder } from "@/lib/labels";

export const FILTER_KEYS = [
  "q",
  "status",
  "sector",
  "city",
  "dept",
  "scoreMin",
  "scoreMax",
  "email",
  "phone",
  "phoneQuery",
  "phonePrefix",
  "dirigeant",
  "assignedTo",
  "tag",
  "relevance",
  "pipeline",
  "pool",
] as const;

export type FilterKey = (typeof FILTER_KEYS)[number];
export type Filters = Partial<Record<FilterKey, string>>;

export const SORTS = {
  relevance: "relevance",
  name: "name",
  sector: "sector",
  city: "city",
  dept: "department",
  score: "score",
  revenue: "revenue",
  status: "status",
  updated: "updatedAt",
} as const;
export type SortKey = keyof typeof SORTS;

export const PAGE_SIZES = [25, 50, 100, 200];

export function pickFilters(source: Record<string, string | undefined> | URLSearchParams): Filters {
  const get = (k: string) => (source instanceof URLSearchParams ? source.get(k) : source[k]) ?? undefined;
  const out: Filters = {};
  for (const k of FILTER_KEYS) {
    const v = get(k)?.trim();
    if (v) out[k] = v;
  }
  return out;
}

export function filtersToQuery(filters: Filters, extra: Record<string, string | undefined> = {}) {
  const params = new URLSearchParams();
  for (const k of FILTER_KEYS) if (filters[k]) params.set(k, filters[k]!);
  for (const [k, v] of Object.entries(extra)) if (v) params.set(k, v);
  return params.toString();
}

const hasValue = (v: string | undefined) => v === "yes" || v === "no";

/** Préfixes visés par le filtre de numéro. Les mobiles 06 et 07 sont regroupés (les anciennes valeurs « 06 » ou « 07 » aussi). */
export const PHONE_MOBILE = "06-07";
export function phonePrefixes(value: string): string[] {
  if (value === "06" || value === "07" || value === PHONE_MOBILE) return ["06", "07"];
  return value.split("-").filter(Boolean);
}

/**
 * Les entreprises de pertinence « Peu » sont hors de la pipeline : ni file de prospection, ni chiffres du tableau de bord, ni colonnes du pipeline.
 * (Sans critère de pertinence, une entreprise reste dans la pipeline.)
 */
export const IN_PIPELINE: Prisma.CompanyWhereInput = { OR: [{ relevance: null }, { relevance: { not: "LOW" } }] };

/** Catégorie « Archivée » : les entreprises de pertinence « Peu » (l'inverse de IN_PIPELINE). */
export const ARCHIVED_WHERE: Prisma.CompanyWhereInput = { relevance: "LOW" };

/** Avant le call de démo : ce sont encore des prospects (« En attente » = déjà contactés, en attente d'une relance). « Perdu » n'en fait pas partie. */
export const PRE_DEMO_STATUSES: PipelineStatus[] = ["TO_CONTACT", "TO_CALL", "ON_HOLD"];

const filled = (field: "email" | "email2" | "phone" | "phone2"): Prisma.ContactWhereInput => ({ [field]: { not: "" } });
/** Au moins un contact avec une adresse email / un numéro de téléphone renseigné. */
export const HAS_EMAIL: Prisma.CompanyWhereInput = { contacts: { some: { OR: [filled("email"), filled("email2")] } } };
export const HAS_PHONE: Prisma.CompanyWhereInput = { contacts: { some: { OR: [filled("phone"), filled("phone2")] } } };

/**
 * Chiffres « À contacter » et « À appeler » du tableau de bord : toute entreprise d'avant le call de démo (hors archivées) compte comme
 * « à contacter » si elle a au moins un email, et comme « à appeler » si elle a au moins un numéro (elle peut être dans les deux).
 */
export const POOLS = {
  contact: { AND: [IN_PIPELINE, { status: { in: PRE_DEMO_STATUSES } }, HAS_EMAIL] },
  call: { AND: [IN_PIPELINE, { status: { in: PRE_DEMO_STATUSES } }, HAS_PHONE] },
} satisfies Record<string, Prisma.CompanyWhereInput>;
export type Pool = keyof typeof POOLS;
export const isPool = (v: unknown): v is Pool => v === "contact" || v === "call";

/** Même règle pour une tâche du calendrier : les tâches sans entreprise (management…) ne sont jamais écartées. */
export const ENTRY_IN_PIPELINE: Prisma.CalendarEntryWhereInput = { OR: [{ companyId: null }, { company: { is: IN_PIPELINE } }] };

export function buildWhere(f: Filters): Prisma.CompanyWhereInput {
  const and: Prisma.CompanyWhereInput[] = [];

  if (f.q) {
    // Recherche par mots-clés : chaque mot doit être trouvé quelque part (nom, secteur, ville, tag, site, contact…), insensible à la casse.
    const words = f.q.split(/\s+/).filter(Boolean);
    for (const word of words) {
      and.push({
        OR: [
          { name: { contains: word, mode: "insensitive" } },
          { legalName: { contains: word, mode: "insensitive" } },
          { sector: { contains: word, mode: "insensitive" } },
          { city: { contains: word, mode: "insensitive" } },
          { department: { contains: word, mode: "insensitive" } },
          { postalCode: { contains: word, mode: "insensitive" } },
          { siren: { contains: word, mode: "insensitive" } },
          { website: { contains: word, mode: "insensitive" } },
          { notes: { contains: word, mode: "insensitive" } },
          { tags: { has: word } },
          { contacts: { some: { name: { contains: word, mode: "insensitive" } } } },
          { contacts: { some: { email: { contains: word, mode: "insensitive" } } } },
          { contacts: { some: { phone: { contains: word } } } },
        ],
      });
    }
  }
  // Un statut ne compte que les entreprises de la pipeline : celles de pertinence « Peu » sont dans la catégorie « Archivée ».
  if (f.status === ARCHIVED) and.push(ARCHIVED_WHERE);
  else if (f.status && pipelineStatusOrder.includes(f.status as PipelineStatus)) and.push({ status: f.status as PipelineStatus }, IN_PIPELINE);
  if (isPool(f.pool)) and.push(POOLS[f.pool]);
  if (f.sector) and.push({ sector: { equals: f.sector, mode: "insensitive" } });
  if (f.city) and.push({ city: { contains: f.city, mode: "insensitive" } });
  if (f.dept) and.push({ department: f.dept });
  const min = Number(f.scoreMin);
  const max = Number(f.scoreMax);
  if (f.scoreMin && Number.isFinite(min)) and.push({ score: { gte: min } });
  if (f.scoreMax && Number.isFinite(max)) and.push({ score: { lte: max } });

  if (hasValue(f.email)) {
    const c = { email: { not: null } };
    and.push(f.email === "yes" ? { contacts: { some: c } } : { contacts: { none: c } });
  }
  if (hasValue(f.phone)) {
    const c = { phone: { not: null } };
    and.push(f.phone === "yes" ? { contacts: { some: c } } : { contacts: { none: c } });
  }
  if (f.phoneQuery) {
    and.push({ contacts: { some: { phone: { contains: f.phoneQuery.replace(/\s/g, "") } } } });
  }
  if (f.phonePrefix) {
    // « 06-07 » (mobiles) = l'un ou l'autre préfixe.
    const prefixes = phonePrefixes(f.phonePrefix);
    and.push({ contacts: { some: { OR: prefixes.map((p) => ({ phone: { startsWith: p } })) } } });
  }
  if (hasValue(f.dirigeant)) {
    const c = { name: { not: "Contact" } };
    and.push(f.dirigeant === "yes" ? { contacts: { some: c } } : { contacts: { none: c } });
  }
  if (f.assignedTo === "unassigned") and.push({ assignedToId: null });
  else if (f.assignedTo) and.push({ assignedToId: f.assignedTo });
  if (f.tag) and.push({ tags: { has: f.tag } });
  if (f.relevance === "none") and.push({ relevance: null });
  else if (f.relevance && companyRelevanceOrder.includes(f.relevance as CompanyRelevance)) {
    and.push({ relevance: f.relevance as CompanyRelevance });
  }
  if (f.pipeline === "1") and.push(IN_PIPELINE);

  return and.length ? { AND: and } : {};
}

export type BulkTarget = { ids: string[] } | { filter: string };

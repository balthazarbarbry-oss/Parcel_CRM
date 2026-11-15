import type { Prisma, CompanyCms, CompanyRelevance, LeadSource } from "@/generated/prisma";
import { ARCHIVED, PRE_DEMO_STATUSES, companyCmsLabels, isFilterStatus, companyRelevanceOrder, leadSourceOrder, type FilterStatus } from "@/lib/labels";
import { REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import { isTier } from "@/lib/tierRules";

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
  "source",
  "cms",
  "tier",
  "group",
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
    // Un statut qui n'existe plus (ancien lien « En attente »…) est ignoré, pas affiché comme un filtre sans effet.
    if (v && (k !== "status" || isFilterStatus(v))) out[k] = v;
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

/**
 * Pertinence renseignée : une entreprise « non classifiée » n'entre jamais dans la file de prospection (ni mise en file, ni affichée dans Prospecter) :
 * on la classe d'abord dans Tri. Les « Peu » sont, eux, hors pipeline (IN_PIPELINE).
 */
export const RATED: Prisma.CompanyWhereInput = { relevance: { not: null } };

/** Catégorie « Archivée » : les entreprises de pertinence « Peu » (l'inverse de IN_PIPELINE). */
export const ARCHIVED_WHERE: Prisma.CompanyWhereInput = { relevance: "LOW" };

const filled = (field: "email" | "email2" | "phone" | "phone2"): Prisma.ContactWhereInput => ({ [field]: { not: "" } });
/** Au moins un contact avec un email / un numéro utilisable (canal pas arrêté pour ce contact). */
export const HAS_EMAIL: Prisma.CompanyWhereInput = { contacts: { some: { NOT: { stoppedChannels: { has: "EMAIL" } }, OR: [filled("email"), filled("email2")] } } };
export const HAS_PHONE: Prisma.CompanyWhereInput = { contacts: { some: { NOT: { stoppedChannels: { has: "CALL" } }, OR: [filled("phone"), filled("phone2")] } } };

const PROSPECT: Prisma.CompanyWhereInput = { status: { in: PRE_DEMO_STATUSES } };

/**
 * Prospects d'avant le call de démo (hors archivées) selon ce qu'on peut leur envoyer :
 * « À contacter » = au moins un email, « À appeler » = au moins un numéro (une entreprise peut être dans les deux),
 * « À trier » = ni l'un ni l'autre, « À prospecter » = l'un ou l'autre (chaque entreprise une seule fois).
 */
export const POOLS = {
  TO_CONTACT: { AND: [IN_PIPELINE, PROSPECT, HAS_EMAIL] },
  TO_CALL: { AND: [IN_PIPELINE, PROSPECT, HAS_PHONE] },
  NONE: { AND: [IN_PIPELINE, PROSPECT, { NOT: HAS_EMAIL }, { NOT: HAS_PHONE }] },
  PROSPECT: { AND: [IN_PIPELINE, PROSPECT, { OR: [HAS_EMAIL, HAS_PHONE] }] },
} satisfies Record<string, Prisma.CompanyWhereInput>;

/** Filtre de base de chaque statut affiché (les prospects sont calculés, les étapes et « Perdu » sont enregistrées, « Archivée » = « Peu »). */
export function statusWhere(status: FilterStatus): Prisma.CompanyWhereInput {
  if (status === ARCHIVED) return ARCHIVED_WHERE;
  if (status === "NONE" || status === "PROSPECT" || status === "TO_CONTACT" || status === "TO_CALL") return POOLS[status];
  return { AND: [{ status }, IN_PIPELINE] };
}

/** Un vrai échange dans l'historique (cockpit) : appel, mail envoyé, réponse reçue, rendez-vous, message LinkedIn, WhatsApp ou SMS ; pas une note (mail ouvert, import…). */
export const EXCHANGE_INTERACTION: Prisma.InteractionWhereInput = {
  OR: [{ type: { in: ["CALL", "EMAIL", "MEETING"] } }, { subject: { in: ["Réponse reçue", "LinkedIn", "WhatsApp", "SMS"] } }],
};

/**
 * Entreprises à mettre en file de prospection pour un canal : des prospects qui ont de quoi être joints par ce canal
 * (un email pour les mails, un numéro pour les appels) et dont aucune tâche de ce canal n'existe encore.
 */
/**
 * Jamais contactée, sur aucun canal : ni tâche de prospection prévue ou faite (une tâche seulement annulée ne compte pas), ni appel, mail,
 * rendez-vous, message LinkedIn ou WhatsApp noté. Une entreprise déjà contactée avance par sa séquence (relances, autres canaux), jamais comme
 * « nouveau prospect » ; une entreprise « En attente » a déjà eu un échange (elle a sa tâche de recontact).
 */
export const NEVER_CONTACTED: Prisma.CompanyWhereInput = {
  status: { in: ["TO_CONTACT", "TO_CALL"] },
  calendarEntries: { none: { type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] }, status: { in: ["PLANNED", "DONE"] } } },
  interactions: { none: { OR: [{ type: { in: ["CALL", "EMAIL", "MEETING"] } }, { subject: { in: ["LinkedIn", "WhatsApp"] } }] } },
};

/**
 * Nouveaux prospects à mettre en file pour un canal : jamais contactés (sur aucun canal), classés, avec de quoi être joints par ce canal.
 * Une entreprise n'entre qu'une fois, sur un seul canal : le cycle de vente prend ensuite le relais. Le cycle commence par un Cold call :
 * la file de mails ne reçoit que les entreprises sans numéro (elles commencent par Mail 1), LinkedIn ne reçoit plus de nouveaux prospects.
 * Une fiche sans Tier (CA non indiqué) n'y entre pas : son CA se vérifie d'abord à la main (Prospection › CA non indiqué).
 */
const HAS_TIER: Prisma.CompanyWhereInput = { OR: [{ tier: { not: null } }, { revenue: { gt: 0 } }] };

export function queueWhere(channel: "EMAIL" | "LINKEDIN" | "CALL", userId: string): Prisma.CompanyWhereInput {
  if (channel === "EMAIL") {
    return { AND: [IN_PIPELINE, RATED, HAS_TIER, PROSPECT, HAS_EMAIL, { NOT: HAS_PHONE }, NEVER_CONTACTED], assignedToId: userId };
  }
  if (channel === "LINKEDIN") {
    return {
      // Pas d'entreprise dont tous les contacts sont arrêtés sur LinkedIn (profil introuvable, pas intéressé, demande jamais acceptée).
      AND: [IN_PIPELINE, RATED, HAS_TIER, PROSPECT, NEVER_CONTACTED, { NOT: { AND: [{ contacts: { some: {} } }, { contacts: { every: { stoppedChannels: { has: "LINKEDIN" } } } }] } }],
      assignedToId: userId,
    };
  }
  return { AND: [IN_PIPELINE, RATED, HAS_TIER, PROSPECT, HAS_PHONE, NEVER_CONTACTED] };
}

/**
 * Tâche de la file de prospection : celle d'une entreprise classée (les tâches sans entreprise ne sont jamais écartées, ni les réponses de prospects
 * à traiter : elles viennent d'un échange déjà en cours).
 */
export const ENTRY_RATED: Prisma.CalendarEntryWhereInput = {
  OR: [{ companyId: null }, { company: { is: RATED } }, { notes: { startsWith: REPLY_NOTE_PREFIX } }],
};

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
          // Le nom du groupe retrouve toutes ses marques.
          { group: { is: { name: { contains: word, mode: "insensitive" } } } },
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
  // (Les anciens liens « ?status=ON_HOLD » ou « ?pool=… » n'ont plus de sens : ils sont ignorés.)
  if (isFilterStatus(f.status)) and.push(statusWhere(f.status));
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
  if (f.cms === "none") and.push({ cms: null });
  else if (f.cms && Object.hasOwn(companyCmsLabels, f.cms)) and.push({ cms: f.cms as CompanyCms });
  if (f.tier === "none") and.push({ tier: null });
  else if (isTier(f.tier)) and.push({ tier: f.tier });
  if (f.source === "none") and.push({ source: null });
  else if (f.source && leadSourceOrder.includes(f.source as LeadSource)) and.push({ source: f.source as LeadSource });
  // Groupe : « any » = les groupes et leurs marques, « none » = les fiches sans groupe, sinon un groupe précis (sa fiche et ses marques).
  if (f.group === "any") and.push({ OR: [{ groupId: { not: null } }, { members: { some: {} } }] });
  else if (f.group === "none") and.push({ groupId: null, members: { none: {} } });
  else if (f.group) and.push({ OR: [{ id: f.group }, { groupId: f.group }] });

  return and.length ? { AND: and } : {};
}

export type BulkTarget = { ids: string[] } | { filter: string };

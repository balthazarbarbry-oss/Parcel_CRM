/**
 * Concurrents déjà en place chez une entreprise (chatbots / vendeurs IA que Parcel remplace).
 * Ils sont enregistrés comme tags préfixés (« concurrent:iAdvize ») : aucune colonne à ajouter en base, et la fiche, la liste
 * et les filtres par tag fonctionnent tout de suite.
 */
export const COMPETITOR_PREFIX = "concurrent:";

/** Concurrents proposés par défaut ; on en ajoute d'autres depuis le pop-up. */
export const DEFAULT_COMPETITORS = ["Ask Dialog", "iAdvize", "Zip Chat", "Doofinder", "Tidio", "Gorgias", "Zendesk", "Intercom", "Crisp", "Shopify Inbox", "Autre concurrent"];

export const isCompetitorTag = (tag: string) => tag.startsWith(COMPETITOR_PREFIX);
export const competitorTag = (name: string) => `${COMPETITOR_PREFIX}${name.trim()}`;

/** Noms des concurrents d'une entreprise, d'après ses tags. */
export const competitorsOf = (tags: string[]) => tags.filter(isCompetitorTag).map((t) => t.slice(COMPETITOR_PREFIX.length)).filter(Boolean);

/** Libellé lisible d'un tag (« concurrent:iAdvize » → « Concurrent : iAdvize »). */
export const tagLabel = (tag: string) => (isCompetitorTag(tag) ? `Concurrent : ${tag.slice(COMPETITOR_PREFIX.length)}` : tag);

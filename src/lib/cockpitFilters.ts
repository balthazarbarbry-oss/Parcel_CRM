import type { Prisma } from "@/generated/prisma";
import { isTier, type Tier } from "@/lib/tierRules";

/** Plateforme choisie dans la session de prospection : les trois plus courantes, « Autres » regroupe le reste (et les non renseignées). */
export const COCKPIT_CMS = [
  ["SHOPIFY", "Shopify"],
  ["PRESTASHOP", "PrestaShop"],
  ["WOOCOMMERCE", "WooCommerce"],
  ["OTHER", "Autres"],
] as const;
export type CockpitCms = (typeof COCKPIT_CMS)[number][0];

/** Pertinences qui peuvent être dans la file (« Peu » est hors pipeline). */
export const COCKPIT_RELEVANCE = ["EXTREMELY", "VERY", "MEDIUM"] as const;
export type CockpitRelevance = (typeof COCKPIT_RELEVANCE)[number];

/** Tier choisi avant le cockpit ; « all » : tous les Tiers, choisi exprès (null : pas encore choisi). */
export type CockpitTier = Tier | "all";
export type CockpitFilters = { cms: CockpitCms | null; rel: CockpitRelevance[]; tier: CockpitTier | null };

/** Filtres lus dans l'adresse de la page (`cms=PRESTASHOP&rel=EXTREMELY,VERY&tier=T1`) ; toute valeur inconnue est ignorée. */
export function parseCockpitFilters(sp: { cms?: string; rel?: string; tier?: string }): CockpitFilters {
  const cms = COCKPIT_CMS.find(([v]) => v === sp.cms)?.[0] ?? null;
  const asked = new Set((sp.rel ?? "").split(","));
  return { cms, rel: COCKPIT_RELEVANCE.filter((r) => asked.has(r)), tier: isTier(sp.tier) || sp.tier === "all" ? sp.tier : null };
}

/** Filtres comme paramètres d'adresse (`&cms=…&rel=…`), vides quand rien n'est filtré. */
export const cockpitFilterQuery = (f: CockpitFilters) => `${f.cms ? `&cms=${f.cms}` : ""}${f.rel.length ? `&rel=${f.rel.join(",")}` : ""}${f.tier ? `&tier=${f.tier}` : ""}`;

/** Condition sur l'entreprise (plateforme, pertinence) ; vide quand rien n'est filtré. */
export function cockpitCompanyWhere(f: CockpitFilters, parts: { cms?: boolean; rel?: boolean } = { cms: true, rel: true }): Prisma.CompanyWhereInput[] {
  const and: Prisma.CompanyWhereInput[] = [];
  if (f.cms && parts.cms !== false) {
    and.push(f.cms === "OTHER" ? { OR: [{ cms: null }, { cms: { notIn: ["SHOPIFY", "PRESTASHOP", "WOOCOMMERCE"] } }] } : { cms: f.cms });
  }
  if (f.rel.length && parts.rel !== false) and.push({ relevance: { in: f.rel } });
  if (isTier(f.tier)) and.push({ tier: f.tier });
  return and;
}

/** Même condition pour une tâche du calendrier (les tâches sans entreprise ne passent pas dès qu'un filtre est actif). */
export function cockpitEntryWhere(f: CockpitFilters, parts?: { cms?: boolean; rel?: boolean }): Prisma.CalendarEntryWhereInput[] {
  return cockpitCompanyWhere(f, parts).map((company) => ({ company: { is: company } }));
}

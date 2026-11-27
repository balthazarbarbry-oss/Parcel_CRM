import type { PipelineStatus } from "@/generated/prisma";
import { visitsFromRank } from "@/lib/relevanceScore";
import type { ScoreRow } from "@/lib/relevanceScoreRow";
import { hasRealName } from "@/lib/contactPlan";
import { MAIL_GENERIC, mailRank } from "@/lib/mailKind";

/**
 * Tier d'une entreprise : sa catégorie commerciale, choisie par son chiffre d'affaires.
 *   Tier 1 : Grandes enseignes, plus de 20 M€.
 *   Tier 2 : Spécialistes, de 1 à 20 M€.
 *   Tier 3 : Petits marchands, moins de 1 M€.
 * Sans CA connu, pas de Tier : à vérifier sur Pappers (liste « CA non indiqué » de Prospection). Modifiable à la main sur la fiche (il n'est
 * alors plus recalculé). Chaque Tier a son schéma de prospection (TIER_DAYS, salesCycle.ts) et son parcours après la démo (TIER_PROFILES).
 */
export type Tier = "T1" | "T2" | "T3";
export const TIERS: Tier[] = ["T1", "T2", "T3"];
export const isTier = (v: unknown): v is Tier => v === "T1" || v === "T2" || v === "T3";

export const TIER_NAMES: Record<Tier, string> = { T1: "Tier 1", T2: "Tier 2", T3: "Tier 3" };
export const TIER_LABELS: Record<Tier, string> = { T1: "Grandes enseignes", T2: "Spécialistes", T3: "Petits marchands" };
export const TIER_HINTS: Record<Tier, string> = { T1: "Plus de 20 M€ de CA", T2: "1 à 20 M€ de CA", T3: "Moins de 1 M€ de CA" };
/** Pastille de chaque Tier. */
export const TIER_COLORS: Record<Tier, string> = {
  T1: "bg-sky-600 text-white",
  T2: "bg-indigo-600 text-white",
  T3: "bg-teal-600 text-white",
};
/** Bloc à la couleur du Tier (choix du Tier avant de prospecter). */
export const TIER_BLOCKS: Record<Tier, string> = {
  T1: "border-sky-300 bg-sky-50 text-sky-950 hover:border-sky-500",
  T2: "border-indigo-300 bg-indigo-50 text-indigo-950 hover:border-indigo-500",
  T3: "border-teal-300 bg-teal-50 text-teal-950 hover:border-teal-500",
};
export const NO_TIER_LABEL = "CA non indiqué";

/** Fiche type de chaque Tier (Gestion › Cycle de vente) : à qui on parle, ce qu'on vend, le parcours et sa durée. */
export const TIER_PROFILES: Record<Tier, { cms: string; profile: string; decider: string; catalog: string; pain: string; offer: string; path: string; cycle: string; accounts: string }> = {
  T1: {
    cms: "Magento / Adobe Commerce, Salesforce, CMS propre",
    profile: "Enseigne nationale omnicanale ou groupe multi-sites",
    decider: "E-commerce, DSI, DPO et achats",
    catalog: "Des dizaines de milliers à des millions",
    pain: "Recherches floues, volume de contacts SAV, stock magasin",
    offer: "Dès 2 990 €/mois sur devis (Weldom : 4 890 €)",
    path: "Démo, test d'une semaine, attente de pilote, pilote sur une partie du trafic, déploiement",
    cycle: "3 à 6 mois",
    accounts: "Au Vieux Campeur, Weldom, Spacefoot, Cultura",
  },
  T2: {
    cms: "Shopify Plus, PrestaShop, Magento",
    profile: "Spécialiste à catalogue technique, ou enseigne régionale avec magasins",
    decider: "Dirigeant ou responsable e-commerce",
    catalog: "1 000 à 50 000 références, avec compatibilités",
    pain: "Retours pour erreur de choix, SAV saturé, accessoires oubliés",
    offer: "499 à 2 990 €/mois",
    path: "Démo, test d'une semaine, attente de pilote, pilote payant, déploiement",
    cycle: "4 à 8 semaines",
    accounts: "Tonton Outdoor, Glisshop, Probikeshop, My Vélo",
  },
  T3: {
    cms: "Shopify",
    profile: "Fondateur seul ou petite marque D2C",
    decider: "Le fondateur, seul",
    catalog: "Moins de 1 000 références",
    pain: "Le client ne trouve pas, personne pour conseiller",
    offer: "Gratuit, Starter 39 €, Growth 199 €/mois",
    path: "Démo, test d'une semaine sur thème brouillon, appel forfait, déploiement",
    cycle: "1 à 4 semaines",
    accounts: "Aucun nommé à ce jour",
  },
};

/**
 * Parcours propre à chaque Tier : les étapes après la démo qui existent pour ce Tier (mêmes noms pour tous : En test, En attente de pilote,
 * Pilote, En attente de production, Déployé). Les pilotes et l'attente de production n'existent pas en Tier 3.
 */
export const TIER_STAGES: Record<Tier, Partial<Record<PipelineStatus, string>>> = {
  T1: { PILOT_1: "En attente de pilote", PILOT_2: "Pilote", AWAITING_PRODUCTION: "En attente de production" },
  T2: { PILOT_1: "En attente de pilote", PILOT_2: "Pilote", AWAITING_PRODUCTION: "En attente de production" },
  T3: {},
};
/** Une étape après la démo qui n'existe pas pour ce Tier (les pilotes pour un Tier 3) : cachée du choix de statut. */
export const skippedStage = (tier: Tier | null, status: PipelineStatus) => !!tier && (status === "PILOT_1" || status === "PILOT_2" || status === "AWAITING_PRODUCTION") && !TIER_STAGES[tier][status];

/** Plafonds de CA (€) : au-dessous du premier Tier 3, jusqu'au second Tier 2, au-delà Tier 1. */
export const TIER_3_MAX = 1_000_000;
export const TIER_2_MAX = 20_000_000;

/** Seuils (à ajuster ici) : à l'import, une boutique sous ces volumes peut être écartée. */
export const SMALL_VISITS = 5_000;
export const SMALL_PRODUCTS = 50;

/** Petite boutique : peu de visites (réelles ou estimées d'après la popularité du site), ou tout petit catalogue de produits bon marché. */
export function isSmallShop(c: Pick<ScoreRow, "monthlyVisits" | "trafficRank" | "productCount" | "avgPrice">): boolean {
  const visits = c.monthlyVisits ?? (c.trafficRank != null ? visitsFromRank(c.trafficRank) : null);
  if (visits != null && visits < SMALL_VISITS) return true;
  return c.productCount != null && c.productCount < SMALL_PRODUCTS && (c.avgPrice == null || c.avgPrice < 150);
}

export type TierInput = { revenue: number | null };

/** Le CA choisit le Tier ; un CA absent ou à zéro (non publié) n'en donne pas. */
export function tierOf(c: TierInput): Tier | null {
  if (!c.revenue || c.revenue <= 0) return null;
  return c.revenue < TIER_3_MAX ? "T3" : c.revenue <= TIER_2_MAX ? "T2" : "T1";
}

/** Pourquoi ce Tier, en quelques mots (fiche, infobulles). */
export function tierReason(c: TierInput): string {
  const tier = tierOf(c);
  return tier ? `CA de ${(c.revenue! / 1_000_000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M€ : ${TIER_LABELS[tier]}` : "CA non indiqué : à vérifier sur Pappers";
}

/** Tier enregistré, sinon calculé à la volée (fiche créée ou modifiée depuis le dernier calcul). */
export const tierFor = (c: TierInput & { tier: string | null }): Tier | null => (isTier(c.tier) ? c.tier : tierOf(c));

/** Rang d'affichage : les plus gros comptes d'abord, les fiches sans Tier à la fin. */
export const tierRank = (t: string | null | undefined) => (t === "T1" ? 0 : t === "T2" ? 1 : t === "T3" ? 2 : 3);

/** Contact joignable par un mail du schéma (Tiers 1 et 2) : une personne, pas une boîte générique (contact@, info@…). */
export const personalMail = (c: { name: string; email: string | null; email2: string | null }, companyName?: string | null) =>
  [c.email, c.email2].some((e) => !!e && mailRank(e, { contactName: c.name, companyName }) !== MAIL_GENERIC);

/** Un décideur nommé (dirigeant, responsable) figure parmi les contacts. */
export const hasNamedDecider = (contacts: { name: string; isDecisionMaker: boolean; role?: string | null }[]) =>
  contacts.some((c) => hasRealName(c.name) && (c.isDecisionMaker || !!c.role));

import type { CompanyRelevance } from "@/generated/prisma";
import { visitsFromRank } from "@/lib/relevanceScore";
import { suggestionFor, type ScoreRow } from "@/lib/relevanceScoreRow";
import { hasRealName } from "@/lib/contactPlan";
import { MAIL_GENERIC, mailRank } from "@/lib/mailKind";

/**
 * Niveau de prospection d'une entreprise : où va le temps des commerciaux.
 *   A : appels et mails personnalisés (gros potentiel) ; les mails ne partent qu'à une personne nommée, jamais à contact@.
 *   B : séquence de mails, sans appels.
 *   C : aucune prospection humaine (trop petit ou trop peu pertinent) ; les petits Shopify reçoivent la séquence automatique vers l'App Store.
 * Calculé d'après le score de pertinence Parcel (secteur où le conseil compte, catalogue, prix moyen, trafic, CMS) et le classement du Tri ;
 * modifiable à la main sur la fiche (il n'est alors plus recalculé).
 */
export type Tier = "A" | "B" | "C";
export const TIERS: Tier[] = ["A", "B", "C"];
export const isTier = (v: unknown): v is Tier => v === "A" || v === "B" || v === "C";

export const TIER_LABELS: Record<Tier, string> = { A: "Appels + mails", B: "Mails", C: "Hors prospection" };
export const TIER_HINTS: Record<Tier, string> = {
  A: "Gros potentiel : appels et mails personnalisés, à une personne nommée",
  B: "Potentiel moyen : séquence de mails, sans appels",
  C: "Trop petit ou peu pertinent : pas de temps commercial (petits Shopify : séquence automatique vers l'App Store)",
};
export const TIER_COLORS: Record<Tier, string> = {
  A: "bg-emerald-100 text-emerald-900",
  B: "bg-sky-100 text-sky-900",
  C: "bg-slate-200 text-slate-600",
};

/** Seuils (à ajuster ici) : une boutique sous ces volumes ne vaut pas de temps commercial. */
export const SMALL_VISITS = 5_000;
export const SMALL_PRODUCTS = 50;
/** Score de pertinence Parcel qui suffit à passer en A, quel que soit le classement du Tri. */
export const A_SCORE = 75;
/** « Moyennement » sous ce score : hors prospection. */
export const C_SCORE = 45;

export type TierInput = ScoreRow & { relevance: CompanyRelevance | null };

/** Petite boutique : peu de visites (réelles ou estimées d'après la popularité du site), ou tout petit catalogue de produits bon marché. */
export function isSmallShop(c: Pick<ScoreRow, "monthlyVisits" | "trafficRank" | "productCount" | "avgPrice">): boolean {
  const visits = c.monthlyVisits ?? (c.trafficRank != null ? visitsFromRank(c.trafficRank) : null);
  if (visits != null && visits < SMALL_VISITS) return true;
  return c.productCount != null && c.productCount < SMALL_PRODUCTS && (c.avgPrice == null || c.avgPrice < 150);
}

/** « Extrêmement » et « Très » pertinente : toujours en A (le classement d'une personne prime sur la taille et le score). */
export const isTopRelevance = (r: CompanyRelevance | null | undefined) => r === "EXTREMELY" || r === "VERY";

/**
 * Le classement du Tri (fait par une personne, aidée du score) décide d'abord : « Extrêmement » et « Très » en A, même une petite boutique ;
 * sinon une petite boutique passe en C, un très bon score remonte en A, « Moyennement » reste en B, sauf au score faible (données connues) : C.
 */
export function tierOf(c: TierInput): { tier: Tier; score: number; small: boolean } {
  const { score, confidence } = suggestionFor(c);
  const small = isSmallShop(c);
  if (isTopRelevance(c.relevance)) return { tier: "A", score, small };
  if (small) return { tier: "C", score, small };
  if (score >= A_SCORE) return { tier: "A", score, small };
  // Score faible faute de données (catalogue, trafic inconnus) : la fiche reste en B, on ne l'écarte pas sur un manque d'information.
  if (c.relevance === "MEDIUM" && score < C_SCORE && confidence !== "low") return { tier: "C", score, small };
  return { tier: "B", score, small };
}

/** Pourquoi ce niveau, en quelques mots (fiche, infobulles) : lève le doute entre un score bas et un niveau A, par exemple. */
export function tierReason(c: TierInput): string {
  const { tier, score, small } = tierOf(c);
  const visits = c.monthlyVisits ?? (c.trafficRank != null ? visitsFromRank(c.trafficRank) : null);
  if (isTopRelevance(c.relevance)) return c.relevance === "EXTREMELY" ? "classée « Extrêmement » dans le Tri" : "classée « Très » dans le Tri";
  if (small) return visits != null && visits < SMALL_VISITS ? `petite boutique (~${visits.toLocaleString("fr-FR")} visites par mois)` : `petit catalogue (${c.productCount} produits)`;
  if (tier === "A") return `score de pertinence ${score}`;
  if (tier === "C") return `« Moyennement » et score de pertinence ${score}`;
  return c.relevance === "MEDIUM" ? "classée « Moyennement » dans le Tri" : "pas encore classée dans le Tri";
}

/** Niveau enregistré, sinon calculé à la volée (fiche créée depuis le dernier calcul). */
export const tierFor = (c: TierInput & { tier: string | null }): Tier => (isTier(c.tier) ? c.tier : tierOf(c).tier);

/** Rang d'affichage : A d'abord, puis B, puis non calculé, puis C. */
export const tierRank = (t: string | null | undefined) => (t === "A" ? 0 : t === "B" ? 1 : t === "C" ? 3 : 2);

/** Contact joignable par mail pour un A : une personne, pas une boîte générique (contact@, info@…). */
export const personalMail = (c: { name: string; email: string | null; email2: string | null }, companyName?: string | null) =>
  [c.email, c.email2].some((e) => !!e && mailRank(e, { contactName: c.name, companyName }) !== MAIL_GENERIC);

/** Un décideur nommé (dirigeant, responsable) figure parmi les contacts. */
export const hasNamedDecider = (contacts: { name: string; isDecisionMaker: boolean; role?: string | null }[]) =>
  contacts.some((c) => hasRealName(c.name) && (c.isDecisionMaker || !!c.role));

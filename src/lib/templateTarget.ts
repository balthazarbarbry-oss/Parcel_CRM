import type { CompanyCms } from "@/generated/prisma";
import { companyCmsLabels } from "@/lib/labels";
import { ROLE_LABELS, type RoleFamily } from "@/lib/rolePitch";
import { normalizeText } from "@/lib/sectors";
import { TIERS, TIER_NAMES, type Tier } from "@/lib/tierRules";

/**
 * Ciblage d'un modèle (Gestion › Modèles) : les Tiers, les secteurs, les fonctions et les CMS pour lesquels il est écrit. Parmi les modèles d'une étape, le
 * cockpit et la fiche proposent celui du secteur de la boutique, puis celui de la fonction du contact (puis du CMS) ; un modèle ciblé sur un
 * autre secteur, une autre fonction ou un autre CMS n'est jamais proposé d'office (un mail Shopify ne part pas vers une boutique PrestaShop).
 */
export type Targeted = {
  roles?: string[];
  cms?: string[];
  /** Secteurs du CRM visés ; vide = tous. */
  sectors?: string[];
  /** Tiers visés (T1, T2, T3) ; vide = tous. */
  tiers?: string[];
  body?: string;
  /** Étape du schéma (MAIL_2, LINKEDIN_1…) ; vide = d'après son nom. */
  stage?: string | null;
  name?: string;
};

/** Variante d'un modèle (« Mail 1 Bis… ») : à choisir dans la liste, jamais proposée d'office à la place du modèle de même ciblage. */
const BIS = /\bbis\b/i;

const sameSector = (a: string, b: string | null | undefined) => normalizeText(a) === normalizeText(b ?? "");

/** Modèle qui montre la démo sur le catalogue du prospect : seulement quand la fiche en a une, et alors avant tous les autres. */
const DEMO_TOKEN = /\[lien d[ée]mo\]/i;

export const TARGET_ROLES = (Object.keys(ROLE_LABELS) as RoleFamily[]).filter((r) => r !== "AUTRE");
export const TARGET_CMS = Object.keys(companyCmsLabels) as CompanyCms[];

/** Mails à envoyer après un échange au téléphone (« Veut un mail », documentation) : ils passent avant les mails de premier contact. */
export const AFTER_CALL_PATTERN = /^après appel/i;

/**
 * Note d'un modèle pour ce contact, ou null s'il ne convient pas. Fonction visée : 4 ; modèle pour toutes les fonctions : 2 ; poste inconnu
 * et modèle e-commerce (l'interlocuteur le plus courant) : 1. Un CMS visé et confirmé ajoute 1 ; le secteur de la boutique visé ajoute 5
 * (un modèle de secteur passe avant les modèles par fonction) ; le Tier de la fiche visé ajoute 6 (le modèle de son Tier passe avant les autres).
 * Une variante « Bis » perd un demi-point : à ciblage égal, le modèle principal reste proposé.
 */
export function templateScore(t: Targeted, family: RoleFamily, cms: string | null | undefined, demo = false, sector?: string | null, tier?: string | null): number | null {
  const showsDemo = DEMO_TOKEN.test(t.body ?? "");
  if (showsDemo && !demo) return null;
  const cmsList = t.cms ?? [];
  if (cmsList.length && !(cms && cmsList.includes(cms))) return null;
  const sectors = t.sectors ?? [];
  if (sectors.length && !sectors.some((s) => sameSector(s, sector))) return null;
  const tiers = t.tiers ?? [];
  if (tiers.length && !(tier && tiers.includes(tier))) return null;
  const roles = t.roles ?? [];
  const role = !roles.length ? 2 : roles.includes(family) ? 4 : family === "AUTRE" && roles.includes("ECOMMERCE") ? 1 : null;
  return role === null ? null : role + (cmsList.length ? 1 : 0) + (sectors.length ? 5 : 0) + (tiers.length ? 6 : 0) + (showsDemo ? 10 : 0) - (BIS.test(t.name ?? "") ? 0.5 : 0);
}

/**
 * Modèles à proposer pour une fiche (menu déroulant et choix par défaut) : ceux de son Tier et ceux qui valent pour tous, jamais ceux écrits
 * pour un autre Tier. Fiche sans Tier : seulement ceux qui valent pour tous.
 */
export const forTier = <T extends Targeted>(templates: T[], tier: string | null | undefined): T[] => templates.filter((t) => !t.tiers?.length || (!!tier && t.tiers.includes(tier)));

/** Le modèle le mieux adapté (à note égale, le premier de la liste). */
export function bestTemplate<T extends Targeted>(templates: T[], family: RoleFamily, cms: string | null | undefined, demo = false, sector?: string | null, tier?: string | null): T | undefined {
  let best: T | undefined;
  let top = -1;
  for (const t of templates) {
    const s = templateScore(t, family, cms, demo, sector, tier);
    if (s !== null && s > top) [best, top] = [t, s];
  }
  return best;
}

/** « Tier 1 · Sport & outdoor · Dirigeant, E-commerce · Shopify », ou null pour un modèle qui vaut pour tous. */
export function targetLabel(t: Targeted): string | null {
  const roles = (t.roles ?? []).map((r) => ROLE_LABELS[r as RoleFamily] ?? r).join(", ");
  const cms = (t.cms ?? []).length >= TARGET_CMS.length - 1 && !(t.cms ?? []).includes("SHOPIFY") ? "hors Shopify" : (t.cms ?? []).map((c) => companyCmsLabels[c as CompanyCms] ?? c).join(", ");
  const tiers = (t.tiers ?? []).map((x) => TIER_NAMES[x as Tier] ?? x).join(", ");
  return [tiers, (t.sectors ?? []).join(", "), roles, cms].filter(Boolean).join(" · ") || null;
}

/** Ciblage reçu d'un formulaire : seules les fonctions, les CMS et les Tiers connus sont gardés ; les secteurs, tels quels (sans doublon). */
export function parseTargets(roles: unknown[], cms: unknown[], sectors: unknown[] = [], tiers: unknown[] = []): { roles: string[]; cms: CompanyCms[]; sectors: string[]; tiers: Tier[] } {
  return {
    tiers: TIERS.filter((t) => tiers.includes(t)),
    roles: TARGET_ROLES.filter((r) => roles.includes(r)),
    cms: TARGET_CMS.filter((c) => cms.includes(c)),
    sectors: [...new Set(sectors.map((s) => String(s).trim().slice(0, 80)).filter(Boolean))],
  };
}

import type { CompanyCms } from "@/generated/prisma";
import { companyCmsLabels } from "@/lib/labels";
import { ROLE_LABELS, type RoleFamily } from "@/lib/rolePitch";

/**
 * Ciblage d'un modèle (Gestion › Modèles) : les fonctions et les CMS pour lesquels il est écrit. Parmi les modèles d'une étape, le cockpit et la
 * fiche proposent celui qui correspond à la fonction du contact (puis au CMS de la boutique) ; un modèle ciblé sur une autre fonction ou un
 * autre CMS n'est jamais proposé d'office (un mail Shopify ne part pas vers une boutique PrestaShop).
 */
export type Targeted = { roles?: string[]; cms?: string[]; body?: string; /** Étape du schéma (MAIL_2, LINKEDIN_1…) ; vide = d'après son nom. */ stage?: string | null };

/** Modèle qui montre la démo sur le catalogue du prospect : seulement quand la fiche en a une, et alors avant tous les autres. */
const DEMO_TOKEN = /\[lien d[ée]mo\]/i;

export const TARGET_ROLES = (Object.keys(ROLE_LABELS) as RoleFamily[]).filter((r) => r !== "AUTRE");
export const TARGET_CMS = Object.keys(companyCmsLabels) as CompanyCms[];

/** Mails à envoyer après un échange au téléphone (« Veut un mail », documentation) : ils passent avant les mails de premier contact. */
export const AFTER_CALL_PATTERN = /^après appel/i;

/**
 * Note d'un modèle pour ce contact, ou null s'il ne convient pas. Fonction visée : 4 ; modèle pour toutes les fonctions : 2 ; poste inconnu
 * et modèle e-commerce (l'interlocuteur le plus courant) : 1. Un CMS visé et confirmé ajoute 1.
 */
export function templateScore(t: Targeted, family: RoleFamily, cms: string | null | undefined, demo = false): number | null {
  const showsDemo = DEMO_TOKEN.test(t.body ?? "");
  if (showsDemo && !demo) return null;
  const cmsList = t.cms ?? [];
  if (cmsList.length && !(cms && cmsList.includes(cms))) return null;
  const roles = t.roles ?? [];
  const role = !roles.length ? 2 : roles.includes(family) ? 4 : family === "AUTRE" && roles.includes("ECOMMERCE") ? 1 : null;
  return role === null ? null : role + (cmsList.length ? 1 : 0) + (showsDemo ? 10 : 0);
}

/** Le modèle le mieux adapté (à note égale, le premier de la liste). */
export function bestTemplate<T extends Targeted>(templates: T[], family: RoleFamily, cms: string | null | undefined, demo = false): T | undefined {
  let best: T | undefined;
  let top = -1;
  for (const t of templates) {
    const s = templateScore(t, family, cms, demo);
    if (s !== null && s > top) [best, top] = [t, s];
  }
  return best;
}

/** « Dirigeant, E-commerce · Shopify », ou null pour un modèle qui vaut pour tous. */
export function targetLabel(t: Targeted): string | null {
  const roles = (t.roles ?? []).map((r) => ROLE_LABELS[r as RoleFamily] ?? r).join(", ");
  const cms = (t.cms ?? []).length >= TARGET_CMS.length - 1 && !(t.cms ?? []).includes("SHOPIFY") ? "hors Shopify" : (t.cms ?? []).map((c) => companyCmsLabels[c as CompanyCms] ?? c).join(", ");
  return [roles, cms].filter(Boolean).join(" · ") || null;
}

/** Ciblage reçu d'un formulaire : seules les fonctions et les CMS connus sont gardés. */
export function parseTargets(roles: unknown[], cms: unknown[]): { roles: string[]; cms: CompanyCms[] } {
  return {
    roles: TARGET_ROLES.filter((r) => roles.includes(r)),
    cms: TARGET_CMS.filter((c) => cms.includes(c)),
  };
}

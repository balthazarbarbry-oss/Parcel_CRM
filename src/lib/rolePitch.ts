import { normalizeText } from "@/lib/sectors";

/**
 * Accroche et questions adaptées au poste du contact prospecté : un dirigeant n'entend pas les mêmes arguments qu'un responsable e-commerce.
 * Les modèles s'en servent avec [Accroche poste] et [Questions poste] (Gestion › Modèles).
 */
export type RoleFamily = "DIRIGEANT" | "ECOMMERCE" | "MARKETING" | "SERVICE_CLIENT" | "AUTRE";

export const ROLE_LABELS: Record<RoleFamily, string> = {
  DIRIGEANT: "Dirigeant",
  ECOMMERCE: "E-commerce / digital",
  MARKETING: "Marketing / acquisition",
  SERVICE_CLIENT: "Service client",
  AUTRE: "Poste non précisé",
};

// Dans cet ordre : « Directeur marketing » est du marketing, « Customer success » du service client.
const RULES: [RoleFamily, RegExp][] = [
  ["SERVICE_CLIENT", /\b(service client|relation client|customer|support|sav|experience client|cx|care)\b/],
  ["MARKETING", /\b(marketing|acquisition|growth|communication|brand|cmo|crm|social|contenu|content|seo|sea|media|influence)\b/],
  ["ECOMMERCE", /\b(e ?commerce|ecommerce|digital|numerique|web|site|online|en ligne|cto|tech|technique|developpeu?r|dev|produit|product|it|si)\b/],
  ["DIRIGEANT", /\b(ceo|pdg|dg|fondat\w*|cofondat\w*|founder|cofounder|gerant\w*|dirigeant\w*|president\w*|directeur general|directrice generale|owner|proprietaire|associe\w*|managing director|chef d entreprise|patron\w*)\b/],
];

export function roleFamilyOf(role: string | null | undefined): RoleFamily {
  const text = normalizeText(role ?? "");
  if (!text) return "AUTRE";
  return RULES.find(([, re]) => re.test(text))?.[0] ?? "AUTRE";
}

/** Accroche (1 à 2 phrases) et questions à poser, selon le poste. `company` : le nom de la boutique. */
export function rolePitch(role: string | null | undefined, company: string): { family: RoleFamily; accroche: string; questions: string } {
  const family = roleFamilyOf(role);
  const shop = company || "votre boutique";
  const pitch: Record<RoleFamily, { accroche: string; questions: string[] }> = {
    DIRIGEANT: {
      accroche: `Parcel est un vendeur IA qui conseille chaque visiteur de ${shop} comme en boutique : plus de ventes sans recruter, et un outil en place en quelques minutes.`,
      questions: [
        "Quel est aujourd'hui votre taux de conversion, et votre objectif ?",
        "Combien de visiteurs repartent sans acheter faute de réponse ?",
        "Qui s'occupe des questions des clients avant l'achat ?",
      ],
    },
    ECOMMERCE: {
      accroche: `Parcel s'installe sur ${shop} en quelques minutes : un vendeur IA qui répond aux questions produits et guide vers l'achat, pour faire monter la conversion et le panier moyen.`,
      questions: [
        "Quels outils utilisez-vous pour la conversion (chat, recherche, recommandations) ?",
        "Quels sont votre taux de conversion et votre panier moyen ?",
        "Comment mesurez-vous l'impact d'un nouvel outil (test A/B) ?",
      ],
    },
    MARKETING: {
      accroche: `Parcel transforme davantage du trafic de ${shop} en ventes : un vendeur IA qui conseille chaque visiteur, et vous remonte ce que vos clients demandent vraiment.`,
      questions: [
        "Quelle part de votre budget va à l'acquisition, et quel taux de conversion derrière ?",
        "Que deviennent les visiteurs qui hésitent ?",
        "Savez-vous quelles questions bloquent l'achat ?",
      ],
    },
    SERVICE_CLIENT: {
      accroche: `Parcel répond 24 h/24 aux questions avant achat des clients de ${shop} (tailles, compatibilités, livraison…) : moins de sollicitations pour votre équipe, et des clients mieux conseillés.`,
      questions: [
        "Combien de demandes recevez-vous avant achat, et sur quels sujets ?",
        "Quels délais de réponse aujourd'hui ?",
        "Le soir et le week-end, qui répond ?",
      ],
    },
    AUTRE: {
      accroche: `Parcel est un vendeur IA pour les boutiques en ligne comme ${shop} : il conseille chaque visiteur comme en magasin et l'aide à passer commande.`,
      questions: [
        `Qui s'occupe du site et des ventes en ligne chez ${shop} ?`,
        "Comment conseillez-vous aujourd'hui les visiteurs qui hésitent ?",
      ],
    },
  };
  const p = pitch[family];
  return { family, accroche: p.accroche, questions: p.questions.map((q) => `• ${q}`).join("\n") };
}

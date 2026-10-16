import { normalizeText } from "@/lib/sectors";

/**
 * Accroche et questions adaptées au poste du contact prospecté : un dirigeant n'entend pas les mêmes arguments qu'un responsable e-commerce.
 * Les modèles s'en servent avec [Accroche poste] et [Questions poste] (Gestion › Modèles), et les modèles ciblés sur une fonction
 * (playbook commercial) sont proposés d'office au contact de cette fonction.
 */
export type RoleFamily = "DIRIGEANT" | "ECOMMERCE" | "DIGITAL" | "TECH" | "MARKETING" | "MERCHANDISING" | "SERVICE_CLIENT" | "AUTRE";

export const ROLE_LABELS: Record<RoleFamily, string> = {
  DIRIGEANT: "Dirigeant",
  ECOMMERCE: "E-commerce",
  DIGITAL: "CDO / digital",
  TECH: "DSI / CTO",
  MARKETING: "Acquisition / marketing",
  MERCHANDISING: "Merchandising / offre",
  SERVICE_CLIENT: "Expérience client / SAV",
  AUTRE: "Poste non précisé",
};

// Dans cet ordre : « CEO & cofondateur » est dirigeant, « Directeur marketing digital » du marketing, « Développeur web » de la technique,
// « Head of Digital » du digital mais « Responsable e-commerce & digital » de l'e-commerce.
const RULES: [RoleFamily, RegExp][] = [
  ["DIRIGEANT", /\b(ceo|pdg|dg|dga|coo|daf|cfo|fondat\w*|cofondat\w*|founder|cofounder|gerant\w*|dirigeant\w*|president\w*|directeur general|directrice generale|directeur financier|directrice financiere|(?<!product )owner|proprietaire|associe\w*|managing director|chef d entreprise|patron\w*)\b/],
  ["SERVICE_CLIENT", /\b(service client|relation client|customer|support|sav|experience client|cx|care)\b/],
  ["MARKETING", /\b(marketing|acquisition|growth|communication|brand|cmo|crm|social|contenu|content|seo|sea|ads|media|influence|trafic|traffic)\b/],
  ["TECH", /\b(dsi|cto|cio|it|si|tech|technique|informatique|systemes? d information|developpeu?r\w*|dev|devops|architecte|ingenieur\w*|data|product owner)\b/],
  ["MERCHANDISING", /\b(merchandis\w*|category|categorie|chef de produits?|responsable produits?|produits?|product|offre|acheteu\w*|achats?|buyer|assortiment|catalogue)\b/],
  ["ECOMMERCE", /\b(e ?commerce|ecommerce|web|webmaster|site|online|en ligne|boutique|vente en ligne|ventes en ligne)\b/],
  ["DIGITAL", /\b(digital|numerique|cdo|transformation|innovation)\b/],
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
  // Enjeux du playbook commercial : une scène d'achat, une phrase claire sur Parcel, un bénéfice pour le rôle ; aucun chiffre ni installation promis.
  const pitch: Record<RoleFamily, { accroche: string; questions: string[] }> = {
    DIRIGEANT: {
      accroche: `Parcel met un excellent vendeur IA au cœur de ${shop} : le client explique son besoin comme en boutique, l'IA compare votre catalogue et le guide jusqu'au bon produit.`,
      questions: [
        "Qu'est-ce qui fait votre différence en boutique, et comment la retrouve-t-on en ligne ?",
        "Que deviennent les visiteurs qui hésitent entre plusieurs produits ?",
        "Quel est aujourd'hui votre taux de conversion, et votre objectif ?",
      ],
    },
    ECOMMERCE: {
      accroche: `Sur ${shop}, le client qui hésite a besoin de conseils, pas de filtres en plus : Parcel, notre vendeur IA, lui pose quelques questions, compare vos références et recommande les bons compléments.`,
      questions: [
        "Sur quelles catégories vos clients hésitent-ils le plus ?",
        "Quels sont votre taux de conversion et votre panier moyen ?",
        "Comment mesurez-vous l'impact d'un nouvel outil (test A/B) ?",
      ],
    },
    DIGITAL: {
      accroche: `Vos clients prennent l'habitude de décrire leur besoin à une IA : Parcel leur offre cette expérience d'achat directement sur ${shop}, à partir de votre catalogue et pilotée par vos règles.`,
      questions: [
        "Où en est votre feuille de route IA sur le parcours d'achat ?",
        "Qui pilote la refonte du parcours, et avec quelles priorités ?",
        "Quelles règles métier l'IA devrait-elle respecter ?",
      ],
    },
    TECH: {
      accroche: `Parcel est un moteur IA de recherche et de conseil produit qui s'appuie sur le catalogue de ${shop} et vos règles métier, sans refaire le site : on peut d'abord le juger sur un export catalogue.`,
      questions: [
        "Sur quelle stack tourne le site, et comment exportez-vous le catalogue (flux, API) ?",
        "Variantes, prix et stocks : où sont les données de référence ?",
        "Quelles contraintes de sécurité et de données pour un outil tiers ?",
      ],
    },
    MARKETING: {
      accroche: `Vous payez pour attirer des visiteurs sur ${shop} : Parcel, notre vendeur IA, les aide à trouver le bon produit au lieu de repartir. On propose de mesurer l'effet sur la conversion du trafic existant, pas de vous demander de le croire.`,
      questions: [
        "Quelle part de votre budget va à l'acquisition, et quel taux de conversion derrière ?",
        "Que deviennent les visiteurs qui hésitent ?",
        "Savez-vous quelles questions bloquent l'achat ?",
      ],
    },
    MERCHANDISING: {
      accroche: `Entre deux produits proches, un bon vendeur sait expliquer le vrai compromis : Parcel apporte ce conseil en ligne sur ${shop}, compare les critères qui comptent et propose les accessoires compatibles.`,
      questions: [
        "Quelles catégories demandent le plus de conseil ?",
        "Comment gérez-vous les variantes, les substituts et les ruptures ?",
        "Quels compléments proposez-vous aujourd'hui à l'achat ?",
      ],
    },
    SERVICE_CLIENT: {
      accroche: `« Est-ce compatible ? », « quelle taille prendre ? » : Parcel répond à ces questions avant achat des clients de ${shop} à partir de votre catalogue, et peut passer le relais à votre équipe selon les fonctionnalités activées.`,
      questions: [
        "Combien de demandes recevez-vous avant achat, et sur quels sujets ?",
        "Quels délais de réponse aujourd'hui ?",
        "Le soir et le week-end, qui répond ?",
      ],
    },
    AUTRE: {
      accroche: `Parcel est un vendeur IA pour l'e-commerce : sur ${shop}, le client explique ce qu'il cherche, l'IA compare le catalogue et l'aide à faire le bon choix.`,
      questions: [
        `Qui s'occupe du site et des ventes en ligne chez ${shop} ?`,
        "Comment conseillez-vous aujourd'hui les visiteurs qui hésitent ?",
      ],
    },
  };
  const p = pitch[family];
  return { family, accroche: p.accroche, questions: p.questions.map((q) => `• ${q}`).join("\n") };
}

// Accroches métier du playbook : une vraie demande client, selon ce que vend la boutique (du plus précis au plus large).
const CLIENT_QUESTIONS: [RegExp, string][] = [
  [/\b(padel|tennis|raquettes?)\b/, "Je joue deux fois par semaine, je cherche du contrôle sans douleur de coude ; quelle raquette et quel équipement ?"],
  [/\b(ski|skis|snowboard)\b/, "Je skie une semaine par an et je veux progresser ; quels skis et chaussures conviennent à mon niveau ?"],
  [/\b(velos?|vtt|cycl\w*|bikes?)\b/, "Je fais 20 km par jour en ville ; quel vélo et quels accessoires sont cohérents avec mon trajet et mon entretien ?"],
  [/\b(run|running|runners?|trail|marathon|course a pied)\b/, "Je prépare mon premier marathon ; quelles chaussures, nutrition et accessoires choisir pour mon objectif et mon budget ?"],
  [/\b(outdoor|randonnee|rando|montagne|camping|bivouac|trek\w*)\b/, "Je pars trois jours en randonnée en automne ; comment choisir tente, sac, protection pluie et couchage ?"],
  [/\b(gaming|gamers?|consoles?|jeux? video)\b/, "Quels accessoires sont compatibles avec ma console et mon budget ?"],
  [/\b(animal\w*|animaux|chiens?|chats?|canin\w*)\b/, "J'adopte un chiot ; que dois-je acheter en priorité et quelles tailles conviennent ?"],
  [/\b(bricolage|outillage|outils?|quincaillerie)\b/, "Je dois refaire une salle de bain ; quels outils et matériaux prévoir pour cette étape ?"],
  [/\b(beaute|cosmetiques?|soins?|skincare|maquillage|dermo\w*)\b/, "Ma peau tiraille et réagit facilement ; quels soins et quelle routine simple seraient adaptés ?"],
  [/\b(meubles?|mobilier|deco|decoration|ameublement)\b/, "Je cherche une table pour une petite pièce ; quel modèle et quelles dimensions choisir ?"],
];

/** Demande client réaliste pour la boutique (nom, site, secteur), ou null si rien ne permet de la deviner : à écrire alors à la main. */
export function clientQuestion(...texts: (string | null | undefined)[]): string | null {
  const text = normalizeText(texts.filter(Boolean).join(" "));
  return CLIENT_QUESTIONS.find(([re]) => re.test(text))?.[1] ?? null;
}

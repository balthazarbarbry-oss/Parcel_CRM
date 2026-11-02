/** Constantes de la page « Tri » partagées entre le serveur et l'écran. */
/** Ce que l'écran demande pour chaque fiche : une pertinence (onglets de plateforme), des contacts (onglet « À contacter ») ou un Tier (onglet « Tier »). */
export type TriMode = "relevance" | "contacts" | "tier";
/**
 * Les onglets : « shopify » et « presta » = fiches sans pertinence de cette plateforme ; « autres » = fiches sans pertinence d'une autre plateforme ou sans plateforme
 * (affiché seulement s'il y en a) ; « contacts » = fiches déjà classées auxquelles il manque des contacts (« À contacter ») ; « tier » = fiches sans CA ni résultat publié,
 * à classer d'après Pappers ; « resultat » = fiches sans CA mais avec un résultat net publié, à classer d'après lui.
 */
export type TriView = "shopify" | "presta" | "autres" | "contacts" | "tier" | "resultat";
export const TRI_VIEWS: TriView[] = ["shopify", "presta", "autres", "contacts", "tier", "resultat"];
export const isTriView = (v: unknown): v is TriView => TRI_VIEWS.includes(v as TriView);
export type TriGap = "any" | "phone" | "email";
/** Ordre des onglets classés par score de pertinence Parcel : croissant (les moins bien notés d'abord, pour écarter vite) ou décroissant. */
export type TriOrder = "asc" | "desc";

/** Pour sortir de « À contacter » : au moins 2 adresses email et 1 mobile (06 ou 07). */
export const TRI_EMAILS = 2;
export const TRI_MOBILES = 1;
/** Réglage posé par « Terminé » (clé + identifiant de la fiche) : la fiche sort de « À contacter » malgré ses contacts manquants. */
export const CONTACTS_OK_PREFIX = "contacts-ok:";
/**
 * Poste du contact « Contact » créé d'après les mentions légales du site (adresse et numéro généraux) : il ne compte pas dans les 2 emails et le mobile
 * qu'il faut pour sortir de « À contacter » (on cherche encore une vraie personne).
 */
export const LEGAL_ROLE = "Mentions légales";

/** Constantes de la page « Tri » partagées entre le serveur et l'écran. */
export type TriMode = "relevance" | "contacts";
/** Vue « Nouvelles PrestaShop » : le tri de pertinence, limité aux boutiques PrestaShop, les plus récemment ajoutées d'abord. */
export type TriView = TriMode | "presta";
export type TriGap = "any" | "phone" | "email";

/** Nombre de numéros et d'emails à atteindre pour qu'une fiche soit considérée comme complète. */
export const TRI_TARGET = 3;

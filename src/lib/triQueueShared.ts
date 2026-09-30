/** Constantes de la page « Tri » partagées entre le serveur et l'écran. */
export type TriMode = "relevance" | "contacts";
export type TriGap = "any" | "phone" | "email";

/** Nombre de numéros et d'emails à atteindre pour qu'une fiche soit considérée comme complète. */
export const TRI_TARGET = 3;

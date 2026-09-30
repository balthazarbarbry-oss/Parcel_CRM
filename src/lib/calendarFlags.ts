/**
 * Valeur de `googleEventId` d'une tâche que l'utilisateur a choisi de NE PAS mettre dans son agenda Google
 * (case « Ajouter à mon agenda » décochée à la planification d'une démo) : la synchronisation automatique ne l'y ajoute pas.
 */
export const NO_GOOGLE_EVENT = "none";

/** La tâche a un vrai événement dans Google Agenda. */
export const hasGoogleEvent = (id: string | null | undefined): boolean => !!id && id !== NO_GOOGLE_EVENT;

export type Channel = "CALL" | "EMAIL" | "LINKEDIN";

export type OutcomeKey =
  | "NO_ANSWER"
  | "VOICEMAIL"
  | "GATEKEEPER"
  | "CALLBACK"
  | "INTERESTED"
  | "NOT_INTERESTED"
  | "WRONG_NUMBER"
  | "SENT"
  | "INVITE_SENT"
  | "PENDING_ACCEPT"
  | "NOT_FOUND";

/** Ce que l'écran doit demander avant d'enregistrer le résultat. */
export type OutcomeInput = "demo" | "callback" | "reason";

export type OutcomeDef = {
  key: OutcomeKey;
  label: string;
  tone: "positive" | "neutral" | "warning" | "negative";
  input?: OutcomeInput;
  /** Ce que l'automatisation fera, affiché sous le bouton. */
  hint: string;
};

export const OUTCOMES: Record<Channel, OutcomeDef[]> = {
  CALL: [
    { key: "NO_ANSWER", label: "Pas de réponse", tone: "warning", hint: "Relance planifiée" },
    { key: "VOICEMAIL", label: "Messagerie", tone: "warning", hint: "Relance planifiée" },
    { key: "GATEKEEPER", label: "Barrage standard", tone: "warning", hint: "Relance planifiée" },
    { key: "CALLBACK", label: "Rappel demandé", tone: "neutral", input: "callback", hint: "Rappel à la date choisie" },
    { key: "INTERESTED", label: "Intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en Perdu" },
    { key: "WRONG_NUMBER", label: "Mauvais numéro", tone: "negative", hint: "Noté sur la fiche" },
  ],
  EMAIL: [
    { key: "SENT", label: "Mail envoyé", tone: "neutral", hint: "Relance J+2, J+5, J+7" },
    { key: "INTERESTED", label: "Répondu, intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en Perdu" },
  ],
  LINKEDIN: [
    { key: "INVITE_SENT", label: "Demande de connexion envoyée", tone: "neutral", hint: "Message à envoyer à J+2" },
    { key: "SENT", label: "Message envoyé", tone: "neutral", hint: "Relance J+3, J+7" },
    { key: "INTERESTED", label: "Répondu, intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en Perdu" },
    { key: "NOT_FOUND", label: "Profil introuvable", tone: "negative", hint: "Noté sur la fiche" },
    { key: "PENDING_ACCEPT", label: "À contacter quand demande acceptée", tone: "warning", hint: "Tâche reportée à J+2" },
  ],
};

export const CHANNEL_LABELS: Record<Channel, string> = { CALL: "Appels", EMAIL: "Mails", LINKEDIN: "LinkedIn" };

/** Types de tâches du calendrier traités par chaque canal du cockpit. */
export const CHANNEL_ENTRY_TYPES = {
  CALL: ["CALL"],
  EMAIL: ["EMAIL", "FOLLOW_UP"],
  LINKEDIN: ["LINKEDIN"],
} as const;

/** Actions express du cockpit, utilisables quel que soit le canal en cours. */
export type ExpressKind = "EMAIL" | "LINKEDIN" | "LINKEDIN_INVITE" | "WHATSAPP" | "SMS" | "MEET_NOW";

/** Consignes des tâches LinkedIn : la demande de connexion d'abord, le message une fois la demande acceptée. */
export const LINKEDIN_REQUEST_NOTE = "Envoyer la demande de connexion LinkedIn";
export const LINKEDIN_MESSAGE_NOTE = "À contacter quand la demande est acceptée : envoyer le message LinkedIn";

/** Tout ce qu'il faut pour annuler la dernière action du cockpit (renvoyé par le serveur, rejoué tel quel). */
export type UndoToken = {
  companyId: string;
  since: string;
  previousStatus: string;
  previousFirstContactDate: string | null;
  reopenIds: string[];
  cancelledIds: string[];
  createdEntryIds: string[];
  interactionIds: string[];
  statusChangeIds: string[];
};

export type ActionResult = { summary: string; undo: UndoToken; meetLink?: string | null };

export function isChannel(v: unknown): v is Channel {
  return v === "CALL" || v === "EMAIL" || v === "LINKEDIN";
}

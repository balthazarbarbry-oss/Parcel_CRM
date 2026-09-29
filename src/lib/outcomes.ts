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
    { key: "SENT", label: "Mail envoyé", tone: "neutral", hint: "Relance planifiée" },
    { key: "INTERESTED", label: "Répondu, intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en Perdu" },
  ],
  LINKEDIN: [
    { key: "SENT", label: "Message envoyé", tone: "neutral", hint: "Relance planifiée" },
    { key: "INTERESTED", label: "Répondu, intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en Perdu" },
    { key: "NOT_FOUND", label: "Profil introuvable", tone: "negative", hint: "Noté sur la fiche" },
  ],
};

export const CHANNEL_LABELS: Record<Channel, string> = { CALL: "Appels", EMAIL: "Mails", LINKEDIN: "LinkedIn" };

/** Types de tâches du calendrier traités par chaque canal du cockpit. */
export const CHANNEL_ENTRY_TYPES = {
  CALL: ["CALL"],
  EMAIL: ["EMAIL", "FOLLOW_UP"],
  LINKEDIN: ["LINKEDIN"],
} as const;

export function isChannel(v: unknown): v is Channel {
  return v === "CALL" || v === "EMAIL" || v === "LINKEDIN";
}

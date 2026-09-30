import type { PipelineStatus } from "@/generated/prisma";
import { stageOutcomesFor } from "@/lib/stagePlaybook";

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
  | "BOUNCED"
  | "INVITE_SENT"
  | "PENDING_ACCEPT"
  | "NOT_FOUND"
  | "REPLIED"
  | "LATER"
  | "FALSE_ALARM";

/** Ce que l'écran doit demander avant d'enregistrer le résultat. */
export type OutcomeInput = "demo" | "callback" | "reason";

export type OutcomeDef = {
  /** Résultats de prospection, ou résultats propres à une étape de la pipeline (« ST_… », voir stagePlaybook). */
  key: OutcomeKey | `ST_${string}`;
  label: string;
  /** Couleur du bouton : vert = réponse positive, bleu = message envoyé, gris = en attente, orange = à recontacter, rouge = refus. */
  tone: "positive" | "neutral" | "info" | "waiting" | "warning" | "negative";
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
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Perdu (contact arrêté si non décideur)" },
    { key: "WRONG_NUMBER", label: "Mauvais numéro", tone: "negative", hint: "2e numéro ou contact suivant" },
  ],
  EMAIL: [
    { key: "SENT", label: "Mail envoyé", tone: "neutral", hint: "Relance J+2, J+5, J+7" },
    { key: "INTERESTED", label: "Répondu, intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Perdu (contact arrêté si non décideur)" },
    { key: "BOUNCED", label: "Adresse invalide / mail rejeté", tone: "negative", hint: "2e email ou contact suivant" },
  ],
  LINKEDIN: [
    { key: "INVITE_SENT", label: "À contacter quand demande acceptée", tone: "warning", hint: "Demande envoyée : message à J+2" },
    { key: "SENT", label: "Message envoyé", tone: "info", hint: "Relance J+3, J+7" },
    { key: "PENDING_ACCEPT", label: "En attente d'acceptation", tone: "waiting", hint: "Pas encore acceptée : on revérifie à J+2" },
    { key: "INTERESTED", label: "Répondu, intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Perdu (contact arrêté si non décideur)" },
    { key: "NOT_FOUND", label: "Profil introuvable", tone: "negative", hint: "Contact suivant sur LinkedIn" },
  ],
};

/** Début de la consigne des tâches « Répondre » créées quand un prospect répond (détecté dans Gmail). */
export const REPLY_NOTE_PREFIX = "↩ Réponse reçue";

/** Résultats d'une tâche « Répondre » : la séquence de relances a été arrêtée quand le prospect a répondu. */
export const REPLY_OUTCOMES: OutcomeDef[] = [
  { key: "REPLIED", label: "J'ai répondu", tone: "info", hint: "Relance dans 3 jours sans nouvelle" },
  { key: "INTERESTED", label: "Intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
  { key: "LATER", label: "À recontacter plus tard", tone: "warning", input: "callback", hint: "Mail à la date choisie" },
  { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Perdu (contact arrêté si non décideur)" },
  { key: "FALSE_ALARM", label: "Fausse alerte", tone: "waiting", hint: "Reprend la séquence de relances" },
];

export const isReplyTask = (notes: string | null | undefined) => !!notes && notes.startsWith(REPLY_NOTE_PREFIX);

/**
 * Résultats proposés pour une tâche : ceux de l'étape de la pipeline après la prospection (démo, proposition, négo…),
 * sinon ceux du canal, ou ceux d'une réponse de prospect à traiter.
 */
export const outcomesForTask = (channel: Channel, notes: string | null | undefined, status?: PipelineStatus | null): OutcomeDef[] => {
  if (channel === "EMAIL" && isReplyTask(notes)) return REPLY_OUTCOMES;
  const stage = status ? stageOutcomesFor(status, channel) : [];
  return stage.length ? stage : OUTCOMES[channel];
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
  /** Tâches remises à « annulé » par l'annulation (celles qu'une « fausse alerte » avait rouvertes). */
  cancelAgainIds?: string[];
  interactionIds: string[];
  statusChangeIds: string[];
  contactRestores: {
    id: string;
    phone: string | null;
    phone2: string | null;
    email: string | null;
    email2: string | null;
    stoppedChannels: string[];
  }[];
};

export type ActionResult = { summary: string; undo: UndoToken; meetLink?: string | null };

export function isChannel(v: unknown): v is Channel {
  return v === "CALL" || v === "EMAIL" || v === "LINKEDIN";
}

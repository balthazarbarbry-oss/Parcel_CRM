import type { PipelineStatus } from "@/generated/prisma";
import { stageOutcomesFor } from "@/lib/stagePlaybook";

export type Channel = "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP";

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
  | "FALSE_ALARM"
  | "TALKED"
  | "WANTS_MAIL"
  | "IN_TALKS"
  | "CLIENT"
  | "PAUSED";

/** Ce que l'écran doit demander avant d'enregistrer le résultat. */
export type OutcomeInput = "demo" | "callback" | "reason" | "next";

export type OutcomeDef = {
  /** Résultats de prospection, ou résultats propres à une étape de la pipeline (« ST_… », voir stagePlaybook). */
  key: OutcomeKey | `ST_${string}`;
  label: string;
  /** Couleur du bouton : vert = réponse positive, bleu = message envoyé, gris = en attente ou rappel, jaune = à refaire, orange = discussion en cours (pause), rouge = refus, noir = coordonnée inutilisable (numéro, adresse, profil). */
  tone: "positive" | "neutral" | "info" | "waiting" | "warning" | "progress" | "negative" | "dark";
  input?: OutcomeInput;
  /** Ce que l'automatisation fera, affiché sous le bouton. */
  hint: string;
};

/**
 * Résultats de prospection, dans l'ordre d'affichage (et des touches 1, 2, 3…) : le meilleur d'abord, puis du plus fréquent au plus définitif.
 * Tout tient sur une seule ligne dans le cockpit.
 */
/** « En cours » : on discute déjà avec quelqu'un de la boîte, la prospection s'arrête ce nombre de jours puis reprend où elle en était. */
export const IN_TALKS_DAYS = 14;
const IN_TALKS: OutcomeDef = { key: "IN_TALKS", label: "En cours", tone: "progress", hint: "Discussion avec quelqu'un de la boîte : prospection en pause 2 semaines, puis le schéma reprend" };

export const OUTCOMES: Record<Channel, OutcomeDef[]> = {
  CALL: [
    { key: "INTERESTED", label: "Intéressé", tone: "positive", input: "demo", hint: "Démo planifiée, ou « En attente » 4 jours sans date" },
    { key: "CLIENT", label: "Passer en client", tone: "positive", hint: "Statut « En attente de test » ; prospection arrêtée" },
    { key: "PAUSED", label: "En pause", tone: "progress", input: "callback", hint: "En discussion : on attend sa réponse pour la démo, relance à la date choisie" },
    { key: "WANTS_MAIL", label: "Veut un mail", tone: "info", hint: "Mail « après appel » aujourd'hui, rappel à J+4 ; mails et LinkedIn arrêtés" },
    { key: "CALLBACK", label: "Rappel demandé", tone: "neutral", input: "callback", hint: "Rappel à la date choisie ; mails et LinkedIn arrêtés" },
    { key: "NO_ANSWER", label: "Pas de réponse", tone: "warning", hint: "Appel suivant du schéma (J+1, J+3)" },
    { key: "TALKED", label: "Décroché, à suivre", tone: "info", input: "next", hint: "Tu choisis la suite : rappel, mail, doc…" },
    { key: "WRONG_NUMBER", label: "Mauvais numéro", tone: "dark", hint: "2e numéro, sinon appels arrêtés pour lui" },
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en « Perdu » (motif en un clic)" },
  ],
  EMAIL: [
    { key: "INTERESTED", label: "Répondu, intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
    { key: "BOUNCED", label: "Adresse invalide", tone: "dark", hint: "2e email, sinon mails arrêtés pour lui" },
    { key: "SENT", label: "Mail envoyé", tone: "info", hint: "Mail suivant du schéma (J+2, J+5, J+7)" },
    { key: "TALKED", label: "Répondu, à suivre", tone: "neutral", input: "next", hint: "Tu choisis la suite : rappel, mail, doc…" },
    IN_TALKS,
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en « Perdu » (motif en un clic)" },
  ],
  LINKEDIN: [
    { key: "INTERESTED", label: "Répondu, intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
    { key: "NOT_FOUND", label: "Profil introuvable", tone: "dark", hint: "LinkedIn arrêté pour lui" },
    { key: "SENT", label: "Message envoyé", tone: "info", hint: "Message suivant du schéma (J+3, J+7)" },
    { key: "PENDING_ACCEPT", label: "En attente d'acceptation", tone: "waiting", hint: "Revérifier dans quelques jours, arrêt après 2 semaines" },
    { key: "TALKED", label: "Répondu, à suivre", tone: "neutral", input: "next", hint: "Tu choisis la suite : rappel, mail, doc…" },
    IN_TALKS,
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en « Perdu » (motif en un clic)" },
  ],
  // Un seul message, sans relance : la réponse (intéressé, pas intéressé, à suivre) se note ici ou plus tard sur la fiche.
  WHATSAPP: [
    { key: "INTERESTED", label: "Répondu, intéressé", tone: "positive", input: "demo", hint: "Démo planifiée, ou « En attente » sans date" },
    { key: "NOT_FOUND", label: "Pas sur WhatsApp", tone: "dark", hint: "WhatsApp arrêté pour ce numéro" },
    { key: "SENT", label: "Message envoyé", tone: "info", hint: "Pas de relance : sa réponse se note sur la fiche" },
    { key: "TALKED", label: "Répondu, à suivre", tone: "neutral", input: "next", hint: "Tu choisis la suite : rappel, mail, doc…" },
    { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en « Perdu » (motif en un clic)" },
  ],
};

/** Appel sans avoir eu la personne (pas de réponse, messagerie, standard, mauvais numéro) ; tout autre résultat d'un appel : on l'a eue. */
export const UNREACHED_CALL_OUTCOMES = ["NO_ANSWER", "VOICEMAIL", "GATEKEEPER", "WRONG_NUMBER", "ST_NO_ANSWER"];

/**
 * Anciens résultats retirés de l'écran (fusionnés dans « Pas de réponse » et « En attente d'acceptation ») : le serveur les comprend
 * toujours, pour une page restée ouverte ou un historique existant.
 */
export const LEGACY_OUTCOMES: OutcomeDef[] = [
  { key: "VOICEMAIL", label: "Messagerie", tone: "warning", hint: "Relance planifiée" },
  { key: "GATEKEEPER", label: "Barrage standard", tone: "warning", hint: "Relance planifiée" },
  { key: "INVITE_SENT", label: "En attente d'acceptation", tone: "waiting", hint: "Demande envoyée : LinkedIn 2 à J+3" },
];

/**
 * Motifs de « Pas intéressé », choisis en un clic : on voit les vraies objections (suivi hebdomadaire) et la suite s'adapte.
 * `days` : durée de la pause avant le retour en prospection ; null : ce contact s'arrête (les autres continuent leur séquence) au lieu de mettre l'entreprise en pause.
 */
export const REFUSAL_REASONS = [
  { key: "EQUIPPED", label: "Déjà équipé", hint: "Perdu", days: 90 },
  { key: "BUDGET", label: "Pas de budget", hint: "Perdu", days: 60 },
  { key: "TIMING", label: "Pas le moment", hint: "Perdu", days: 21 },
  { key: "WRONG_PERSON", label: "Mauvaise personne", hint: "Contact suivant", days: null },
  { key: "OTHER", label: "Autre", hint: "Perdu", days: 21 },
] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number]["key"];
export const refusalReason = (key: unknown) => REFUSAL_REASONS.find((r) => r.key === key) ?? REFUSAL_REASONS[REFUSAL_REASONS.length - 1];

/** Consigne de la tâche « envoyer la documentation » créée quand un prospect appelé est intéressé sans vouloir de démo tout de suite. */
export const DOCS_NOTE = "Envoyer la documentation (suite à l'appel)";
/** Tâche mail créée par « Veut un mail » (cold call décroché) : le mail proposé est un mail « après appel », pas un premier contact. */
export const WANTS_MAIL_NOTE = "Envoyer le mail demandé (à sa demande)";

/** Début de la consigne des tâches « Répondre » créées quand un prospect répond (détecté dans Gmail). */
export const REPLY_NOTE_PREFIX = "Réponse reçue";

/** Résultats d'une tâche « Répondre » : la séquence de relances a été arrêtée quand le prospect a répondu. */
export const REPLY_OUTCOMES: OutcomeDef[] = [
  { key: "REPLIED", label: "J'ai répondu", tone: "info", hint: "Relance dans 3 jours sans nouvelle" },
  { key: "INTERESTED", label: "Intéressé", tone: "positive", input: "demo", hint: "Démo planifiée" },
  { key: "LATER", label: "À recontacter plus tard", tone: "warning", input: "callback", hint: "Mail à la date choisie" },
  { key: "NOT_INTERESTED", label: "Pas intéressé", tone: "negative", input: "reason", hint: "Passe en « Perdu » (motif en un clic)" },
  { key: "FALSE_ALARM", label: "Fausse alerte", tone: "waiting", hint: "Reprend la séquence de relances" },
];

export const isReplyTask = (notes: string | null | undefined) => !!notes && notes.startsWith(REPLY_NOTE_PREFIX);

// ---------- « Et ensuite » : la suite choisie avec le résultat ----------

/** Suites qu'on peut ajouter à n'importe quel résultat (plusieurs à la fois) : rappeler, écrire, envoyer la doc, message LinkedIn. */
export type NextStepKind = "CALL" | "EMAIL" | "DOCS" | "LINKEDIN";
export type NextStep = {
  kind: NextStepKind;
  /** yyyy-MM-dd ; à défaut : aujourd'hui pour un mail, la doc ou LinkedIn, J+2 pour un rappel. */
  date?: string;
  /** HH:mm : la tâche devient un rendez-vous à heure fixe (rappel promis, notifié avant l'heure). */
  time?: string;
  note?: string;
};

export const NEXT_STEP_LABELS: Record<NextStepKind, string> = {
  CALL: "Rappeler",
  EMAIL: "Envoyer un mail",
  DOCS: "Envoyer la doc",
  LINKEDIN: "Message LinkedIn",
};

/** Consignes par défaut des tâches créées par « Et ensuite ». */
export const NEXT_STEP_NOTES: Record<NextStepKind, string> = {
  CALL: "Rappeler (suite à l'échange)",
  EMAIL: "Envoyer un mail (suite à l'échange)",
  DOCS: DOCS_NOTE,
  LINKEDIN: "Message LinkedIn (suite à l'échange)",
};

/** Lit les suites envoyées avec un résultat (champ « then » : un tableau JSON, ou plusieurs champs). */
export function parseNextSteps(raw: FormDataEntryValue[] | string | null | undefined): NextStep[] {
  const values = raw == null ? [] : Array.isArray(raw) ? raw : [raw];
  const out: NextStep[] = [];
  for (const v of values) {
    if (typeof v !== "string" || !v.trim()) continue;
    try {
      const parsed = JSON.parse(v) as unknown;
      for (const s of Array.isArray(parsed) ? parsed : [parsed]) {
        const step = s as Partial<NextStep>;
        if (!step || !["CALL", "EMAIL", "DOCS", "LINKEDIN"].includes(step.kind as string)) continue;
        out.push({
          kind: step.kind as NextStepKind,
          date: typeof step.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(step.date) ? step.date : undefined,
          time: typeof step.time === "string" && /^\d{2}:\d{2}$/.test(step.time) ? step.time : undefined,
          note: typeof step.note === "string" ? step.note.trim().slice(0, 500) || undefined : undefined,
        });
      }
    } catch {
      // Valeur illisible : ignorée.
    }
  }
  return out.slice(0, 6);
}

// ---------- Rendez-vous à heure fixe ----------

/**
 * Une tâche à heure fixe (rappel promis « à 14 h 30 », recontact à la date choisie) est marquée par ses millisecondes (invisibles partout) :
 * pas de colonne à ajouter en base. Les tâches automatiques (relances, file du jour) sont toujours à la seconde pile.
 */
export const FIXED_TIME_MS = 7;

export function withFixedTime(d: Date): Date {
  const out = new Date(d);
  out.setMilliseconds(FIXED_TIME_MS);
  return out;
}

/** Tâche à heure fixe : marquée, ou ancien rappel noté avant le marquage (« Rappel… » à une autre heure que 9 h). */
export function isFixedTime(entry: { date: Date | string; notes?: string | null; type?: string }): boolean {
  const d = new Date(entry.date);
  if (d.getMilliseconds() === FIXED_TIME_MS) return true;
  return entry.type === "CALL" && !!entry.notes && /^rappel/i.test(entry.notes) && !(d.getHours() === 9 && d.getMinutes() === 0);
}

/**
 * Résultats proposés pour une tâche : ceux de l'étape de la pipeline après la prospection (démo, test, pilotes…),
 * sinon ceux du canal, ou ceux d'une réponse de prospect à traiter.
 */
export const outcomesForTask = (channel: Channel, notes: string | null | undefined, status?: PipelineStatus | null, tier?: string | null): OutcomeDef[] => {
  if (channel === "EMAIL" && isReplyTask(notes)) return REPLY_OUTCOMES;
  const stage = status ? stageOutcomesFor(status, channel, tier) : [];
  return stage.length ? stage : OUTCOMES[channel];
};

export const CHANNEL_LABELS: Record<Channel, string> = { CALL: "Appels", EMAIL: "Mails", LINKEDIN: "LinkedIn", WHATSAPP: "WhatsApp" };

/** Le canal dans une phrase : « File appels terminée », « Passer à LinkedIn ». */
export const CHANNEL_IN_TEXT: Record<Channel, string> = { CALL: "appels", EMAIL: "mails", LINKEDIN: "LinkedIn", WHATSAPP: "WhatsApp" };
export const CHANNEL_GOTO: Record<Channel, string> = { CALL: "aux appels", EMAIL: "aux mails", LINKEDIN: "à LinkedIn", WHATSAPP: "à WhatsApp" };

/** Types de tâches du calendrier traités par chaque canal du cockpit. */
export const CHANNEL_ENTRY_TYPES = {
  CALL: ["CALL"],
  EMAIL: ["EMAIL", "FOLLOW_UP"],
  LINKEDIN: ["LINKEDIN"],
  WHATSAPP: ["WHATSAPP"],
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
  /** Coordonnées qualifiées mortes par cette action (adresse invalide, profil introuvable) : remises en service par l'annulation. */
  deadKeys?: string[];
  /** Pause du cycle de vente avant l'action (« pas intéressé », fin de cycle) : remise telle quelle par l'annulation ; absent = pas touchée. */
  snoozedUntilBefore?: string | null;
  /** Tâches décalées par l'action (« En cours ») : remises à leur date d'avant. */
  movedEntries?: { id: string; date: string }[];
  /** J0 du schéma avant l'action (un nouveau départ du schéma le change). */
  cycleStartedAtBefore?: string | null;
};

export type ActionResult = { summary: string; undo: UndoToken; meetLink?: string | null };

export function isChannel(v: unknown): v is Channel {
  return v === "CALL" || v === "EMAIL" || v === "LINKEDIN" || v === "WHATSAPP";
}

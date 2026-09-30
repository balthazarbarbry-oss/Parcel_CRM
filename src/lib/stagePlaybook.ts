import type { PipelineStatus } from "@/generated/prisma";
import type { Channel, OutcomeDef } from "@/lib/outcomes";

/**
 * Ce que proposent les boutons Appel / Mail / Message selon l'étape de la pipeline.
 * - Prospection (À contacter, À appeler, En attente) : premier contact, puis « Relance » dès qu'un premier essai a été fait.
 * - Après la prospection (démo, proposition, négo, signé, déploiement, perdu) : une action adaptée à l'étape, avec ses propres résultats.
 */

/** Familles de modèles : le modèle proposé par défaut est celui dont le nom correspond (à défaut, un modèle par défaut du CRM). */
export type TemplateFamily = "FIRST" | "FOLLOW_UP" | "DEMO_CONFIRM" | "PROPOSAL" | "PROPOSAL_FOLLOW_UP" | "WELCOME" | "DEPLOYMENT" | "REACTIVATION";

export const FAMILY_PATTERN: Record<TemplateFamily, RegExp> = {
  FIRST: /premier|contact/i,
  FOLLOW_UP: /^(?!.*(propos|devis|offre|d[ée]mo|r[ée]activ)).*relance/i,
  DEMO_CONFIRM: /d[ée]mo|confirmation/i,
  PROPOSAL: /^(?!.*relance).*(propos|devis|offre)/i,
  PROPOSAL_FOLLOW_UP: /relance.*(propos|devis|offre)|(propos|devis|offre).*relance/i,
  WELCOME: /bienvenue|onboarding|f[ée]licitation/i,
  DEPLOYMENT: /d[ée]ploiement|mise en (place|ligne)/i,
  REACTIVATION: /r[ée]activ|reprise de contact|des nouvelles/i,
};

export type StageStatus = Extract<PipelineStatus, "DEMO_SCHEDULED" | "PROPOSAL_TO_SEND" | "NEGOTIATION_CALL" | "WON" | "DEPLOYMENT" | "LOST">;
const STAGE_STATUSES: PipelineStatus[] = ["DEMO_SCHEDULED", "PROPOSAL_TO_SEND", "NEGOTIATION_CALL", "WON", "DEPLOYMENT", "LOST"];

/** Étape après la prospection : les boutons et les résultats ne sont plus ceux de la prospection. */
export const isStageStatus = (status: PipelineStatus): status is StageStatus => STAGE_STATUSES.includes(status);

export type Play = {
  kind: "first" | "relance" | "stage";
  /** Texte du bouton. */
  pill: string;
  /** Infobulle / libellé accessible du bouton. */
  label: string;
  /** Titre du panneau. */
  title: string;
  family: TemplateFamily;
  /** Texte du grand bouton qui crée le brouillon (canal mail). */
  send: string;
  /** Brouillon placé dans le fil du mail précédent (relances) plutôt que dans une nouvelle conversation. */
  threaded: boolean;
};

const FIRST: Record<Channel, Play> = {
  CALL: { kind: "first", pill: "Appel", label: "Lancer un cold call", title: "Appel", family: "FIRST", send: "", threaded: false },
  EMAIL: { kind: "first", pill: "Mail", label: "Envoyer un mail", title: "Mail", family: "FIRST", send: "Envoyer mail", threaded: false },
  LINKEDIN: { kind: "first", pill: "Message", label: "Envoyer un message LinkedIn", title: "Message LinkedIn", family: "FIRST", send: "", threaded: false },
};

const RELANCE: Record<Channel, Play> = {
  CALL: { kind: "relance", pill: "Relance appel", label: "Relancer par téléphone", title: "Relance d'appel", family: "FOLLOW_UP", send: "", threaded: false },
  EMAIL: { kind: "relance", pill: "Relance mail", label: "Relancer par mail", title: "Relance par mail", family: "FOLLOW_UP", send: "Envoyer la relance", threaded: true },
  LINKEDIN: { kind: "relance", pill: "Relance LinkedIn", label: "Relancer sur LinkedIn", title: "Relance LinkedIn", family: "FOLLOW_UP", send: "", threaded: false },
};

const stage = (
  pill: string,
  label: string,
  title: string,
  family: TemplateFamily,
  send = "Envoyer le mail",
  threaded = false
): Play => ({ kind: "stage", pill, label, title, family, send, threaded });

const STAGE_PLAYS: Record<StageStatus, Record<Channel, Play>> = {
  DEMO_SCHEDULED: {
    CALL: stage("Appel de confirmation", "Appeler pour confirmer la démo", "Confirmer la démo par téléphone", "DEMO_CONFIRM"),
    EMAIL: stage("Mail de confirmation", "Envoyer un mail de confirmation de la démo", "Confirmer la démo par mail", "DEMO_CONFIRM", "Envoyer la confirmation", true),
    LINKEDIN: stage("Message de rappel", "Rappeler la démo par message LinkedIn", "Rappeler la démo sur LinkedIn", "DEMO_CONFIRM"),
  },
  PROPOSAL_TO_SEND: {
    CALL: stage("Appel avant proposition", "Appeler avant d'envoyer la proposition", "Appel avant la proposition", "PROPOSAL"),
    EMAIL: stage("Envoyer la proposition", "Envoyer la proposition par mail", "Proposition commerciale", "PROPOSAL", "Envoyer la proposition"),
    LINKEDIN: stage("Message de suivi", "Envoyer un message LinkedIn de suivi", "Message LinkedIn de suivi", "PROPOSAL"),
  },
  NEGOTIATION_CALL: {
    CALL: stage("Call de négo", "Lancer le call de négociation", "Call de négociation", "PROPOSAL_FOLLOW_UP"),
    EMAIL: stage("Relance proposition", "Relancer la proposition par mail", "Relance de la proposition", "PROPOSAL_FOLLOW_UP", "Envoyer la relance", true),
    LINKEDIN: stage("Relance LinkedIn", "Relancer la proposition sur LinkedIn", "Relance LinkedIn de la proposition", "PROPOSAL_FOLLOW_UP"),
  },
  WON: {
    CALL: stage("Appel de suivi", "Appeler pour le suivi client", "Appel de suivi client", "WELCOME"),
    EMAIL: stage("Mail de bienvenue", "Envoyer le mail de bienvenue", "Mail de bienvenue", "WELCOME", "Envoyer le mail de bienvenue"),
    LINKEDIN: stage("Message de remerciement", "Envoyer un message de remerciement sur LinkedIn", "Message de remerciement", "WELCOME"),
  },
  DEPLOYMENT: {
    CALL: stage("Point de déploiement", "Appeler pour le point de déploiement", "Point de déploiement", "DEPLOYMENT"),
    EMAIL: stage("Suivi de déploiement", "Envoyer un mail de suivi du déploiement", "Suivi du déploiement", "DEPLOYMENT", "Envoyer le suivi", true),
    LINKEDIN: stage("Message de suivi", "Envoyer un message LinkedIn de suivi", "Message LinkedIn de suivi", "DEPLOYMENT"),
  },
  LOST: {
    CALL: stage("Appel de réactivation", "Rappeler pour réactiver le contact", "Réactivation par téléphone", "REACTIVATION"),
    EMAIL: stage("Mail de réactivation", "Envoyer un mail de réactivation", "Réactivation par mail", "REACTIVATION", "Envoyer le mail"),
    LINKEDIN: stage("Message de réactivation", "Envoyer un message LinkedIn de réactivation", "Réactivation sur LinkedIn", "REACTIVATION"),
  },
};

/** Phrase d'orientation affichée en haut du panneau, propre à l'étape. */
export const STAGE_GOALS: Record<StageStatus, string> = {
  DEMO_SCHEDULED: "Démo planifiée : confirme le rendez-vous, puis note « Démo réalisée » pour passer à la proposition.",
  PROPOSAL_TO_SEND: "Envoie la proposition : le statut passera en « Call de négo » avec un rappel dans 3 jours.",
  NEGOTIATION_CALL: "Négociation : relance la proposition, et note « Signé » ou « Perdu » dès que c'est tranché.",
  WON: "Client signé : accueille-le, puis passe en « Déploiement ».",
  DEPLOYMENT: "Déploiement en cours : garde le contact et planifie le prochain point.",
  LOST: "Perdu : tu peux tenter une réactivation. S'il redevient intéressé, une démo est planifiée.",
};

/**
 * Le jeu de boutons d'une entreprise pour un canal.
 * `contacted` : un premier essai a déjà été fait sur ce canal (les boutons passent alors en « Relance »).
 */
export function playFor(status: PipelineStatus, channel: Channel, contacted: boolean): Play {
  if (isStageStatus(status)) return STAGE_PLAYS[status][channel];
  return contacted ? RELANCE[channel] : FIRST[channel];
}

// ---------- Résultats propres aux étapes ----------

/** Ce que l'enregistrement d'un résultat d'étape déclenche. */
export type StageEffect = {
  /** Le message ou le mail est réellement parti (compté dans « Emails envoyés »). */
  sent?: boolean;
  /** Nouveau statut de l'entreprise. */
  status?: PipelineStatus;
  /** Prochaine tâche (relance ou rappel), à la date choisie quand le résultat demande une date. */
  next?: { type: "CALL" | "EMAIL" | "LINKEDIN"; days: number; note: string; relance?: boolean };
  /** Démo : « done » la marque réalisée, « schedule » en planifie une, « reschedule » remplace la démo prévue. */
  demo?: "done" | "schedule" | "reschedule";
  /** Affaire tranchée (signée ou perdue) : les tâches de prospection et de démo encore prévues sont annulées. */
  closing?: boolean;
};

export type StageOutcomeDef = OutcomeDef & { key: `ST_${string}`; effect: StageEffect };

/** Nombre maximum de relances successives d'une proposition. */
export const MAX_STAGE_RELANCES = 3;

const o = (key: `ST_${string}`, label: string, tone: OutcomeDef["tone"], hint: string, effect: StageEffect = {}, input?: OutcomeDef["input"]): StageOutcomeDef => ({
  key,
  label,
  tone,
  hint,
  input,
  effect,
});

const TYPE = { CALL: "CALL", EMAIL: "EMAIL", LINKEDIN: "LINKEDIN" } as const;
const SENT_LABEL: Record<Channel, string> = { CALL: "Appel fait", EMAIL: "Mail envoyé", LINKEDIN: "Message envoyé" };

const sent = (channel: Channel, label = SENT_LABEL[channel], effect: StageEffect = {}, hint = "Noté sur la fiche") =>
  o("ST_SENT", label, "info", hint, { sent: channel === "EMAIL" || channel === "LINKEDIN", ...effect }, undefined);
const noAnswer = (note: string, days = 2) => o("ST_NO_ANSWER", "Pas de réponse", "warning", `Rappel dans ${days} jour${days > 1 ? "s" : ""}`, { next: { type: "CALL", days, note } });
const callback = (channel: Channel, note: string, label = "Rappel demandé") =>
  o("ST_CALLBACK", label, "neutral", "À la date choisie", { next: { type: TYPE[channel], days: 1, note } }, "callback");
const lost = (label = "Pas intéressé") => o("ST_LOST", label, "negative", "Passe en « Perdu » (tâches restantes annulées)", { status: "LOST", closing: true }, "reason");
const won = () => o("ST_WON", "Signé 🎉", "positive", "Passe en « Signé » (tâches restantes annulées)", { status: "WON", closing: true });
const demoDone = () => o("ST_DEMO_DONE", "Démo réalisée", "positive", "Passe en « Proposition à envoyer »", { demo: "done", status: "PROPOSAL_TO_SEND" });
const reschedule = () => o("ST_RESCHEDULE", "Démo à reporter", "warning", "Nouvelle date + invitation", { demo: "reschedule" }, "demo");

const STAGE_OUTCOMES: Record<StageStatus, Record<Channel, StageOutcomeDef[]>> = {
  DEMO_SCHEDULED: {
    CALL: [
      o("ST_CONFIRMED", "Démo confirmée", "positive", "Noté sur la fiche"),
      demoDone(),
      reschedule(),
      noAnswer("Rappeler pour confirmer la démo", 1),
      lost("Démo annulée / plus intéressé"),
    ],
    EMAIL: [
      sent("EMAIL", "Confirmation envoyée"),
      o("ST_CONFIRMED", "Démo confirmée par le prospect", "positive", "Noté sur la fiche"),
      demoDone(),
      reschedule(),
      lost("Démo annulée / plus intéressé"),
    ],
    LINKEDIN: [
      sent("LINKEDIN"),
      o("ST_CONFIRMED", "Répondu, démo confirmée", "positive", "Noté sur la fiche"),
      demoDone(),
      reschedule(),
      lost("Démo annulée / plus intéressé"),
    ],
  },
  PROPOSAL_TO_SEND: {
    CALL: [
      o("ST_NEEDS", "Besoins précisés", "neutral", "Noté sur la fiche"),
      o("ST_PROPOSAL_SENT", "Proposition présentée", "info", "Passe en « Call de négo » + rappel dans 3 jours", {
        status: "NEGOTIATION_CALL",
        next: { type: "CALL", days: 3, note: "Call de négo : relancer la proposition" },
      }),
      noAnswer("Rappeler avant d'envoyer la proposition", 1),
      callback("CALL", "Rappel demandé avant la proposition"),
      lost(),
    ],
    EMAIL: [
      o("ST_PROPOSAL_SENT", "Proposition envoyée", "positive", "Passe en « Call de négo » + rappel dans 3 jours", {
        sent: true,
        status: "NEGOTIATION_CALL",
        next: { type: "CALL", days: 3, note: "Call de négo : relancer la proposition" },
      }),
      lost("Refusée / plus intéressé"),
    ],
    LINKEDIN: [sent("LINKEDIN"), lost()],
  },
  NEGOTIATION_CALL: {
    CALL: [
      won(),
      callback("CALL", "Négociation en cours : rappel", "Négo en cours : rappel"),
      noAnswer("Rappeler pour la négociation"),
      lost(),
    ],
    EMAIL: [
      sent("EMAIL", "Relance envoyée", { next: { type: "EMAIL", days: 4, note: "Relancer la proposition", relance: true } }, "Nouvelle relance dans 4 jours"),
      won(),
      lost("Refusée / plus intéressé"),
    ],
    LINKEDIN: [
      sent("LINKEDIN", "Relance envoyée", { next: { type: "LINKEDIN", days: 4, note: "Relancer la proposition sur LinkedIn", relance: true } }, "Nouvelle relance dans 4 jours"),
      won(),
      lost("Refusée / plus intéressé"),
    ],
  },
  WON: {
    CALL: [
      o("ST_DEPLOY", "Passer en déploiement", "positive", "Passe en « Déploiement »", { status: "DEPLOYMENT" }),
      o("ST_DONE", "Appel fait", "neutral", "Noté sur la fiche"),
      noAnswer("Rappeler le client"),
    ],
    EMAIL: [sent("EMAIL"), o("ST_DEPLOY", "Passer en déploiement", "positive", "Passe en « Déploiement »", { status: "DEPLOYMENT" })],
    LINKEDIN: [sent("LINKEDIN"), o("ST_DEPLOY", "Passer en déploiement", "positive", "Passe en « Déploiement »", { status: "DEPLOYMENT" })],
  },
  DEPLOYMENT: {
    CALL: [
      o("ST_DONE", "Point fait", "neutral", "Noté sur la fiche"),
      callback("CALL", "Point de déploiement", "Prochain point"),
      noAnswer("Rappeler pour le point de déploiement"),
    ],
    EMAIL: [sent("EMAIL"), callback("EMAIL", "Suivi du déploiement", "Prochain suivi")],
    LINKEDIN: [sent("LINKEDIN"), callback("LINKEDIN", "Suivi du déploiement", "Prochain suivi")],
  },
  LOST: {
    CALL: [
      o("ST_REVIVED", "Réintéressé", "positive", "Passe en « Call de démo planifié » + démo", { demo: "schedule", status: "DEMO_SCHEDULED" }, "demo"),
      callback("CALL", "Recontacter (réactivation)", "Rappeler plus tard"),
      o("ST_NO_ANSWER", "Pas de réponse", "waiting", "Noté sur la fiche"),
      o("ST_STILL_NO", "Toujours pas intéressé", "negative", "Noté sur la fiche"),
    ],
    EMAIL: [
      sent("EMAIL"),
      o("ST_REVIVED", "Répondu, intéressé", "positive", "Passe en « Call de démo planifié » + démo", { demo: "schedule", status: "DEMO_SCHEDULED" }, "demo"),
      callback("EMAIL", "Recontacter (réactivation)", "Recontacter plus tard"),
      o("ST_STILL_NO", "Toujours pas intéressé", "negative", "Noté sur la fiche"),
    ],
    LINKEDIN: [
      sent("LINKEDIN"),
      o("ST_REVIVED", "Répondu, intéressé", "positive", "Passe en « Call de démo planifié » + démo", { demo: "schedule", status: "DEMO_SCHEDULED" }, "demo"),
      callback("LINKEDIN", "Recontacter (réactivation)", "Recontacter plus tard"),
      o("ST_STILL_NO", "Toujours pas intéressé", "negative", "Noté sur la fiche"),
    ],
  },
};

/** Résultats propres à l'étape (liste vide pendant la prospection, où ce sont les résultats classiques qui s'appliquent). */
export function stageOutcomesFor(status: PipelineStatus, channel: Channel): StageOutcomeDef[] {
  return isStageStatus(status) ? STAGE_OUTCOMES[status][channel] : [];
}

import type { PipelineStatus } from "@/generated/prisma";
import type { Channel, OutcomeDef } from "@/lib/outcomes";

/**
 * Ce que proposent les boutons Appel / Mail / Message selon l'étape de la pipeline.
 * - Prospection (À contacter, À appeler, En attente) : premier contact, puis « Relance » dès qu'un premier essai a été fait.
 * - Après la prospection (démo, attente de test, test, pilotes, déployé, perdu) : une action adaptée à l'étape, avec ses propres résultats.
 */

/** Familles de modèles : le modèle proposé par défaut est celui dont le nom correspond (à défaut, un modèle par défaut du CRM). */
export type TemplateFamily = "FIRST" | "FOLLOW_UP" | "DEMO_CONFIRM" | "TEST_LAUNCH" | "TRIAL" | "PILOT" | "PROPOSAL" | "PROPOSAL_FOLLOW_UP" | "WELCOME" | "DEPLOYMENT" | "REACTIVATION";

export const FAMILY_PATTERN: Record<TemplateFamily, RegExp> = {
  FIRST: /premier|contact/i,
  FOLLOW_UP: /^(?!.*(propos|devis|offre|d[ée]mo|r[ée]activ)).*relance/i,
  DEMO_CONFIRM: /d[ée]mo|confirmation/i,
  TEST_LAUNCH: /lancement|lancer l.essai/i,
  TRIAL: /^(?!.*lancement).*(essai|en test)/i,
  PILOT: /pilote/i,
  PROPOSAL: /^(?!.*relance).*(propos|devis|offre)/i,
  PROPOSAL_FOLLOW_UP: /relance.*(propos|devis|offre)|(propos|devis|offre).*relance/i,
  WELCOME: /bienvenue|onboarding|f[ée]licitation/i,
  DEPLOYMENT: /d[ée]ploiement|mise en (place|ligne)/i,
  REACTIVATION: /r[ée]activ|reprise de contact|des nouvelles/i,
};

export type StageStatus = Extract<PipelineStatus, "DEMO_SCHEDULED" | "AWAITING_TEST" | "TESTING" | "PILOT_1" | "PILOT_2" | "AWAITING_PRODUCTION" | "DEPLOYMENT" | "STANDBY" | "DORMANT" | "LOST">;
const STAGE_STATUSES: PipelineStatus[] = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT", "STANDBY", "DORMANT", "LOST"];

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
  /** Autres familles dont les modèles par défaut sont aussi proposés (en test : la proposition commerciale). */
  also?: TemplateFamily[];
  /** Texte du grand bouton qui crée le brouillon (canal mail). */
  send: string;
  /** Brouillon placé dans le fil du mail précédent (relances) plutôt que dans une nouvelle conversation. */
  threaded: boolean;
};

const FIRST: Record<Channel, Play> = {
  CALL: { kind: "first", pill: "Appel", label: "Lancer un cold call", title: "Appel", family: "FIRST", send: "", threaded: false },
  EMAIL: { kind: "first", pill: "Mail", label: "Envoyer un mail", title: "Mail", family: "FIRST", send: "Envoyer mail", threaded: false },
  LINKEDIN: { kind: "first", pill: "Message", label: "Envoyer un message LinkedIn", title: "Message LinkedIn", family: "FIRST", send: "", threaded: false },
  WHATSAPP: { kind: "first", pill: "WhatsApp", label: "Envoyer un message WhatsApp", title: "Message WhatsApp", family: "FIRST", send: "", threaded: false },
};

const RELANCE: Record<Channel, Play> = {
  CALL: { kind: "relance", pill: "Relance appel", label: "Relancer par téléphone", title: "Relance d'appel", family: "FOLLOW_UP", send: "", threaded: false },
  EMAIL: { kind: "relance", pill: "Relance mail", label: "Relancer par mail", title: "Relance par mail", family: "FOLLOW_UP", send: "Envoyer la relance", threaded: true },
  LINKEDIN: { kind: "relance", pill: "Relance LinkedIn", label: "Relancer sur LinkedIn", title: "Relance LinkedIn", family: "FOLLOW_UP", send: "", threaded: false },
  WHATSAPP: { kind: "relance", pill: "Relance WhatsApp", label: "Relancer sur WhatsApp", title: "Relance WhatsApp", family: "FOLLOW_UP", send: "", threaded: false },
};

const stage = (
  pill: string,
  label: string,
  title: string,
  family: TemplateFamily,
  send = "Envoyer le mail",
  threaded = false,
  also?: TemplateFamily[]
): Play => ({ kind: "stage", pill, label, title, family, send, threaded, ...(also ? { also } : {}) });

/** WhatsApp, à chaque étape client : le même message que LinkedIn, envoyé sur WhatsApp. */
const whatsappLike = (p: Record<Exclude<Channel, "WHATSAPP">, Play>): Record<Channel, Play> => ({
  ...p,
  WHATSAPP: { ...p.LINKEDIN, label: p.LINKEDIN.label.replace(/LinkedIn/g, "WhatsApp"), title: p.LINKEDIN.title.replace(/LinkedIn/g, "WhatsApp") },
});

const STAGE_PLAYS_BASE: Record<StageStatus, Record<Exclude<Channel, "WHATSAPP">, Play>> = {
  DEMO_SCHEDULED: {
    CALL: stage("Appel de confirmation", "Appeler pour confirmer la démo", "Confirmer la démo par téléphone", "DEMO_CONFIRM"),
    EMAIL: stage("Mail de confirmation", "Envoyer un mail de confirmation de la démo", "Confirmer la démo par mail", "DEMO_CONFIRM", "Envoyer la confirmation", true),
    LINKEDIN: stage("Message de rappel", "Rappeler la démo par message LinkedIn", "Rappeler la démo sur LinkedIn", "DEMO_CONFIRM"),
  },
  AWAITING_TEST: {
    CALL: stage("Appel de lancement", "Appeler pour lancer l'essai", "Lancer l'essai par téléphone", "TEST_LAUNCH"),
    EMAIL: stage("Mail de lancement", "Envoyer un mail pour lancer l'essai", "Lancer l'essai par mail", "TEST_LAUNCH", "Envoyer le mail"),
    LINKEDIN: stage("Message de relance", "Relancer pour l'essai sur LinkedIn", "Relance LinkedIn pour l'essai", "TEST_LAUNCH"),
  },
  TESTING: {
    CALL: stage("Appel de suivi", "Faire le point sur l'essai par téléphone", "Point sur l'essai", "TRIAL"),
    EMAIL: stage("Mail de suivi", "Envoyer un mail de suivi de l'essai", "Suivi de l'essai par mail", "TRIAL", "Envoyer le mail de suivi"),
    LINKEDIN: stage("Message de suivi", "Envoyer un message LinkedIn de suivi de l'essai", "Message LinkedIn de suivi de l'essai", "TRIAL"),
  },
  PILOT_1: {
    CALL: stage("Point pilote", "Faire le point sur le pilote par téléphone", "Point sur le pilote 1", "PILOT"),
    EMAIL: stage("Suivi du pilote", "Envoyer un mail de suivi du pilote", "Suivi du pilote 1 par mail", "PILOT", "Envoyer le suivi"),
    LINKEDIN: stage("Message de suivi", "Envoyer un message LinkedIn de suivi du pilote", "Message LinkedIn de suivi du pilote", "PILOT"),
  },
  PILOT_2: {
    CALL: stage("Point pilote", "Faire le point sur le pilote par téléphone", "Point sur le pilote 2", "PILOT"),
    EMAIL: stage("Suivi du pilote", "Envoyer un mail de suivi du pilote", "Suivi du pilote 2 par mail", "PILOT", "Envoyer le suivi"),
    LINKEDIN: stage("Message de suivi", "Envoyer un message LinkedIn de suivi du pilote", "Message LinkedIn de suivi du pilote", "PILOT"),
  },
  AWAITING_PRODUCTION: {
    CALL: stage("Point mise en production", "Faire le point sur la mise en production", "Point sur la mise en production", "DEPLOYMENT"),
    EMAIL: stage("Suivi mise en production", "Envoyer un mail de suivi de la mise en production", "Suivi de la mise en production", "DEPLOYMENT", "Envoyer le suivi"),
    LINKEDIN: stage("Message de suivi", "Envoyer un message LinkedIn de suivi", "Message LinkedIn de suivi", "DEPLOYMENT"),
  },
  DEPLOYMENT: {
    CALL: stage("Point de déploiement", "Appeler pour le point de déploiement", "Point de déploiement", "DEPLOYMENT"),
    EMAIL: stage("Suivi de déploiement", "Envoyer un mail de suivi du déploiement", "Suivi du déploiement", "DEPLOYMENT", "Envoyer le suivi", true),
    LINKEDIN: stage("Message de suivi", "Envoyer un message LinkedIn de suivi", "Message LinkedIn de suivi", "DEPLOYMENT"),
  },
  STANDBY: {
    CALL: stage("Appel de réveil", "Reprendre contact par téléphone", "Reprise de contact du client à recontacter", "REACTIVATION"),
    EMAIL: stage("Mail de réveil", "Reprendre contact par mail", "Réveil du client par mail", "REACTIVATION", "Envoyer le mail"),
    LINKEDIN: stage("Message de réveil", "Reprendre contact sur LinkedIn", "Réveil du client sur LinkedIn", "REACTIVATION"),
  },
  DORMANT: {
    CALL: stage("Reprise de contact", "Reprendre contact par téléphone", "Reprise de contact du client en veille", "REACTIVATION"),
    EMAIL: stage("Mail de reprise", "Reprendre contact par mail", "Reprise de contact par mail", "REACTIVATION", "Envoyer le mail"),
    LINKEDIN: stage("Message de reprise", "Reprendre contact sur LinkedIn", "Reprise de contact sur LinkedIn", "REACTIVATION"),
  },
  LOST: {
    CALL: stage("Appel de réactivation", "Rappeler pour réactiver le contact", "Réactivation par téléphone", "REACTIVATION"),
    EMAIL: stage("Mail de réactivation", "Envoyer un mail de réactivation", "Réactivation par mail", "REACTIVATION", "Envoyer le mail"),
    LINKEDIN: stage("Message de réactivation", "Envoyer un message LinkedIn de réactivation", "Réactivation sur LinkedIn", "REACTIVATION"),
  },
};

const STAGE_PLAYS = Object.fromEntries(Object.entries(STAGE_PLAYS_BASE).map(([k, v]) => [k, whatsappLike(v)])) as Record<StageStatus, Record<Channel, Play>>;

/** Phrase d'orientation affichée en haut du panneau, propre à l'étape. */
export const STAGE_GOALS: Record<StageStatus, string> = {
  DEMO_SCHEDULED: "Démo planifiée : envoie l'invitation, relance et précise si besoin, puis note « Démo réalisée » (séduit : « En attente de test »).",
  AWAITING_TEST: "En attente de test : il a dit oui pour essayer. Relance jusqu'au lancement, puis note « Essai lancé » pour passer « En test ».",
  TESTING: "Le prospect teste le produit : appelle, écris, relance quand il le faut, et choisis le prochain contact à chaque action. Le test fini, passe-le « En attente de pilote ».",
  PILOT_1: "En attente de pilote : le test est fini. Recueille son avis, puis lance le « Pilote » ou passe directement en « Déployé ».",
  PILOT_2: "Pilote : suis le pilote (part du trafic, catégorie, point d'entrée), planifie les points ; concluant, passe-le « En attente de production ».",
  AWAITING_PRODUCTION: "En attente de production : le pilote est concluant. Suis la mise en production, puis note « Déployé ».",
  DEPLOYMENT: "Déployé : garde le contact et planifie le prochain point.",
  STANDBY: "Chaud à recontacter : client intéressé, mais ce n'est pas le moment pour lui. À la date prévue, reprends contact : nouvelle démo, essai, ou nouvelle date.",
  DORMANT: "En veille : pas un sujet pour lui en ce moment. À la date prévue, reprends contact ; s'il se réchauffe, passe-le « Chaud à recontacter » ou planifie une démo.",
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
  /**
   * Prochaine tâche (relance ou rappel), à la date choisie quand le résultat demande une date.
   * `unique` : rien n'est créé si la même tâche est déjà prévue.
   */
  next?: { type: "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP"; days: number; note: string; relance?: boolean; unique?: boolean };
  /**
   * Démo : « done » la marque réalisée, « schedule » en planifie une, « reschedule » remplace la démo prévue, « cancel » l'annule,
   * « noshow » clôt la démo passée sans la compter comme faite (l'événement reste dans Google Agenda).
   */
  demo?: "done" | "schedule" | "reschedule" | "cancel" | "noshow";
  /** Affaire tranchée (signée ou perdue) : les tâches de prospection et de démo encore prévues sont annulées. */
  closing?: boolean;
};

export type StageOutcomeDef = OutcomeDef & { key: `ST_${string}`; effect: StageEffect };

/** Nombre maximum de relances successives d'une même étape. */
export const MAX_STAGE_RELANCES = 3;

const o = (key: `ST_${string}`, label: string, tone: OutcomeDef["tone"], hint: string, effect: StageEffect = {}, input?: OutcomeDef["input"]): StageOutcomeDef => ({
  key,
  label,
  tone,
  hint,
  input,
  effect,
});

const TYPE = { CALL: "CALL", EMAIL: "EMAIL", LINKEDIN: "LINKEDIN", WHATSAPP: "WHATSAPP" } as const;

const noAnswer = (note: string, days = 2) =>
  o("ST_NO_ANSWER", "Pas de réponse", "warning", `Rappel dans ${days} jour${days > 1 ? "s" : ""}`, { next: { type: "CALL", days, note } });
const lost = (label = "Plus intéressé") => o("ST_LOST", label, "negative", "Passe en « Perdu » (tâches restantes annulées)", { status: "LOST", closing: true }, "reason");
const deployed = () => o("ST_DEPLOYED", "Déployé", "positive", "Passe en « Déployé » (tâches restantes annulées)", { status: "DEPLOYMENT", closing: true });
/** Client chaud, mais pas un sujet tout de suite : « Chaud à recontacter », reprise de contact à la date choisie (il reste dans Clients, sans alerte). */
const onHold = (T: "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP", note: string) =>
  o("ST_LATER_HOLD", "Pas le moment : chaud à recontacter", "warning", "Passe en « Chaud à recontacter » + reprise de contact à la date choisie", { status: "STANDBY", next: { type: T, days: 30, note } }, "callback");
/** Refroidi, pas un sujet pour l'instant : « En veille », reprise de contact plus lointaine (3 mois par défaut). */
const dormant = (T: "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP", note: string) =>
  o("ST_DORMANT", "Refroidi : en veille", "waiting", "Passe en « En veille » + reprise de contact à la date choisie", { status: "DORMANT", next: { type: T, days: 90, note } }, "callback");

/**
 * Scénarios de chaque étape, dans l'ordre où ils arrivent : proposer, relancer, préciser, confirmer, décaler ou annuler, conclure.
 * Les mêmes résultats valent pour le mail, le téléphone et LinkedIn ; seuls quelques libellés changent avec le canal.
 */
function stageList(status: StageStatus, channel: Channel): StageOutcomeDef[] {
  const T = TYPE[channel];
  const sent = channel !== "CALL";
  const call = channel === "CALL";
  const reply = (label: string, hint: string, tone: OutcomeDef["tone"], key: `ST_${string}`, effect: StageEffect = {}) => o(key, label, tone, hint, { sent, ...effect });

  switch (status) {
    case "DEMO_SCHEDULED":
      return [
        reply("Call de démo envoyé", "Invitation envoyée", "info", "ST_INVITE_SENT"),
        reply("Relance pour call de démo", "Nouvelle relance dans 2 jours", "warning", "ST_RELANCE", {
          next: { type: T, days: 2, note: "Relancer pour le call de démo", relance: true },
        }),
        reply("Précision pour le call", "Précisions envoyées (ordre du jour, lien…)", "info", "ST_PRECISION"),
        o("ST_CONFIRMED", "Démo confirmée", "positive", "Noté sur la fiche"),
        o("ST_RESCHEDULE", "Reprogrammation", "warning", "Nouvelle date + invitation", { demo: "reschedule" }, "demo"),
        ...(call ? [noAnswer("Rappeler pour le call de démo", 1)] : []),
        o(
          "ST_CANCELLED",
          "Call de démo annulé",
          "negative",
          "Passe en « En attente » + recontact à la date choisie",
          { demo: "cancel", status: "ON_HOLD", next: { type: T, days: 7, note: "Recontacter après l'annulation du call de démo" } },
          "callback"
        ),
        // Le prospect ne s'est pas présenté : on reste en « Call de démo planifié » et on le relance pour un nouveau créneau.
        o(
          "ST_NO_SHOW",
          "No show",
          "warning",
          "Démo non tenue + relance à la date choisie pour un nouveau créneau",
          { demo: "noshow", next: { type: T, days: 1, note: "No show au call de démo : proposer un nouveau créneau" } },
          "callback"
        ),
        // Fin de démo : le prospect part (perdu), veut tester le produit (« En attente de test »), ou on en reparle plus tard (« En attente »).
        o(
          "ST_DEMO_DONE",
          "Démo réalisée : séduit",
          "positive",
          "Passe en « En attente de test » + prochain contact à la date choisie",
          { demo: "done", status: "AWAITING_TEST", next: { type: T, days: 2, note: "Lancer l'essai" } },
          "callback"
        ),
        o("ST_DEMO_NOT_CONVINCED", "Démo réalisée : pas séduit", "negative", "Passe en « Perdu » (tâches restantes annulées)", { demo: "done", status: "LOST", closing: true }, "reason"),
        o(
          "ST_DEMO_LATER",
          "Démo réalisée : chaud, mais pas le moment",
          "warning",
          "Passe en « Chaud à recontacter » + reprise de contact à la date choisie",
          { demo: "done", status: "STANDBY", next: { type: T, days: 30, note: "Recontacter après la démo" } },
          "callback"
        ),
        lost(),
      ];
    case "AWAITING_TEST":
      return [
        reply(call ? "Essai lancé (accès donné)" : "Essai lancé (accès envoyé)", "Passe en « En test » + prochain contact à la date choisie", "positive", "ST_TEST_STARTED", {
          status: "TESTING",
          next: { type: T, days: 2, note: "Prendre des nouvelles de l'essai" },
        }),
        reply("Relance pour l'essai", "Nouvelle relance dans 3 jours", "warning", "ST_RELANCE", { next: { type: T, days: 3, note: "Relancer pour lancer l'essai", relance: true } }),
        o("ST_TEST_DATE", "Date de lancement fixée", "neutral", "Rappel à la date choisie", { next: { type: T, days: 7, note: "Lancer l'essai (date convenue)" } }, "callback"),
        ...(call ? [noAnswer("Rappeler pour lancer l'essai", 2)] : []),
        onHold(T, "Recontacter pour l'essai"),
        lost(),
      ];
    case "TESTING": {
      // Étape flottante : pas de séquence imposée. Chaque action demande le prochain contact (une seule tâche suivante prévue à la fois).
      const label = call ? "Point fait" : channel === "EMAIL" ? "Mail de suivi envoyé" : "Message de suivi envoyé";
      const next = (type: "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP", days: number, note: string): StageEffect => ({ next: { type, days, note } });
      return [
        ...(call
          ? [
              o("ST_TEST_FOLLOWUP", label, "info", "Prochain appel à la date choisie", next("CALL", 4, "Suivi de l'essai"), "callback"),
              o("ST_TEST_FOLLOWUP_MAIL", "Point fait, envoyer un mail", "info", "Mail de suivi à la date choisie", next("EMAIL", 1, "Envoyer un mail après le point sur l'essai"), "callback"),
            ]
          : [
              reply(label, "Prochain contact à la date choisie", "info", "ST_TEST_FOLLOWUP", next(T, 4, "Suivi de l'essai")),
              reply("Documentation envoyée", "Prochain contact à la date choisie", "info", "ST_TEST_DOCS", next(T, 4, "Suivi de l'essai après l'envoi de la documentation")),
              o("ST_TEST_FOLLOWUP_CALL", "Suivi envoyé, rappeler", "info", "Appel à la date choisie", { sent, ...next("CALL", 3, "Faire le point sur l'essai par téléphone") }, "callback"),
            ]),
        ...(call ? [noAnswer("Rappeler pour l'essai", 2)] : []),
        o("ST_PILOT_1", "Test fini : attente de pilote", "positive", "Passe « En attente de pilote » + point à la date choisie", { sent, status: "PILOT_1", next: { type: "CALL", days: 7, note: "Point pilote" } }, "callback"),
        onHold(T, "Recontacter après l'essai"),
        lost(),
      ];
    }
    case "PILOT_1":
    case "PILOT_2":
      return [
        reply(call ? "Point fait" : channel === "EMAIL" ? "Suivi envoyé" : "Message envoyé", "Prochain point à la date choisie", "info", "ST_PILOT_FOLLOWUP", { next: { type: T, days: 7, note: "Point pilote" } }),
        o("ST_BLOCKER", "Blocage signalé", "warning", "Tâche « Traiter le blocage » demain", { next: { type: "CALL", days: 1, note: "Traiter le blocage du pilote" } }),
        ...(call ? [noAnswer("Rappeler pour le pilote")] : []),
        ...(status === "PILOT_1"
          ? [o("ST_PILOT_2", "Pilote lancé", "positive", "Passe en « Pilote » + point à la date choisie", { status: "PILOT_2", next: { type: "CALL", days: 7, note: "Point pilote" } }, "callback")]
          : [
              o(
                "ST_AWAITING_PRODUCTION",
                "Pilote concluant : attente de production",
                "positive",
                "Passe « En attente de production » + point à la date choisie",
                { status: "AWAITING_PRODUCTION", next: { type: "CALL", days: 14, note: "Point mise en production" } },
                "callback"
              ),
            ]),
        deployed(),
        onHold(T, "Recontacter après le pilote"),
        lost(),
      ];
    case "AWAITING_PRODUCTION":
      return [
        reply(call ? "Point fait" : channel === "EMAIL" ? "Suivi envoyé" : "Message envoyé", "Prochain point à la date choisie", "info", "ST_PRODUCTION_FOLLOWUP", { next: { type: T, days: 7, note: "Point mise en production" } }),
        o("ST_BLOCKER", "Blocage signalé", "warning", "Tâche « Traiter le blocage » demain", { next: { type: "CALL", days: 1, note: "Traiter le blocage de la mise en production" } }),
        ...(call ? [noAnswer("Rappeler pour la mise en production")] : []),
        o("ST_DEPLOYED", "En production : déployé", "positive", "Passe en « Déployé » (tâches restantes annulées)", { status: "DEPLOYMENT", closing: true }),
        onHold(T, "Recontacter pour la mise en production"),
        lost(),
      ];
    case "DEPLOYMENT":
      return [
        reply(call ? "Point fait" : channel === "EMAIL" ? "Suivi envoyé" : "Message envoyé", "Noté sur la fiche", "info", "ST_PROGRESS"),
        o("ST_NEXT", "Prochain point", "neutral", "À la date choisie", { next: { type: T, days: 7, note: "Point de déploiement" } }, "callback"),
        o("ST_BLOCKER", "Blocage signalé", "warning", "Tâche « Traiter le blocage » demain", { next: { type: "CALL", days: 1, note: "Traiter le blocage de déploiement" } }),
        ...(call ? [noAnswer("Rappeler pour le point de déploiement")] : []),
        o("ST_LIVE", "Tout est en place", "positive", "Noté sur la fiche"),
      ];
    case "STANDBY":
      // Reprise de contact d'un client à recontacter : on reprend (démo ou essai), on repousse, ou c'est fini.
      return [
        reply(call ? "Appel de réveil fait" : channel === "EMAIL" ? "Mail de réveil envoyé" : "Message de réveil envoyé", "Noté sur la fiche", "info", "ST_WAKE_SENT"),
        o("ST_WAKE_DEMO", "On reprend : nouvelle démo", "positive", "Passe en « Call de démo planifié » + démo", { demo: "schedule", status: "DEMO_SCHEDULED" }, "demo"),
        o("ST_WAKE_TEST", "On reprend : veut tester", "positive", "Passe en « En attente de test » + prochain contact à la date choisie", { status: "AWAITING_TEST", next: { type: T, days: 2, note: "Lancer l'essai" } }, "callback"),
        o("ST_STILL_LATER", "Toujours pas le moment", "warning", "Reste « Chaud à recontacter » + nouvelle date de reprise de contact", { next: { type: T, days: 30, note: "Recontacter" } }, "callback"),
        dormant(T, "Reprendre contact (client en veille)"),
        ...(call ? [noAnswer("Rappeler (client à recontacter)", 2)] : []),
        lost(),
      ];
    case "DORMANT":
      // Reprise de contact d'un client en veille : il se réchauffe (démo, essai, chaud à recontacter), on repousse, ou c'est fini.
      return [
        reply(call ? "Appel de reprise fait" : channel === "EMAIL" ? "Mail de reprise envoyé" : "Message de reprise envoyé", "Noté sur la fiche", "info", "ST_WAKE_SENT"),
        o("ST_WAKE_DEMO", "On reprend : nouvelle démo", "positive", "Passe en « Call de démo planifié » + démo", { demo: "schedule", status: "DEMO_SCHEDULED" }, "demo"),
        onHold(T, "Recontacter (client réchauffé)"),
        o("ST_STILL_LATER", "Toujours pas un sujet", "waiting", "Reste « En veille » + nouvelle date de reprise de contact", { next: { type: T, days: 90, note: "Reprendre contact (client en veille)" } }, "callback"),
        ...(call ? [noAnswer("Rappeler (client en veille)", 2)] : []),
        lost(),
      ];
    case "LOST":
      return [
        reply(call ? "Appel de réactivation fait" : channel === "EMAIL" ? "Mail de réactivation envoyé" : "Message de réactivation envoyé", "Noté sur la fiche", "info", "ST_REACTIVATION_SENT"),
        o("ST_REVIVED", "Réintéressé", "positive", "Passe en « Call de démo planifié » + démo", { demo: "schedule", status: "DEMO_SCHEDULED" }, "demo"),
        o("ST_LATER", "Recontacter plus tard", "neutral", "À la date choisie", { next: { type: T, days: 30, note: "Recontacter (réactivation)" } }, "callback"),
        ...(call ? [o("ST_NO_ANSWER", "Pas de réponse", "waiting", "Noté sur la fiche")] : []),
        o("ST_STILL_NO", "Toujours pas intéressé", "negative", "Noté sur la fiche"),
      ];
  }
}

const STAGE_OUTCOMES = Object.fromEntries(
  STAGE_STATUSES.map((status) => [status, Object.fromEntries((["CALL", "EMAIL", "LINKEDIN", "WHATSAPP"] as const).map((c) => [c, stageList(status as StageStatus, c)]))])
) as Record<StageStatus, Record<Channel, StageOutcomeDef[]>>;

/** Résultats propres à l'étape (liste vide pendant la prospection, où ce sont les résultats classiques qui s'appliquent). */
export function stageOutcomesFor(status: PipelineStatus, channel: Channel, tier?: string | null): StageOutcomeDef[] {
  const list = isStageStatus(status) ? STAGE_OUTCOMES[status][channel] : [];
  // Tier 3 : pas de pilote, le test débouche sur le déploiement.
  return tier === "T3" && status === "TESTING" ? list.map((o) => (o.key === "ST_PILOT_1" ? deployed() : o)) : list;
}

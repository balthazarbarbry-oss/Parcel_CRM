import { FAMILY_PATTERN, type TemplateFamily } from "@/lib/stagePlaybook";
import type { Channel } from "@/lib/outcomes";

/**
 * Modèles par défaut des étapes après la prospection (relance, confirmation de démo, proposition, bienvenue…).
 * Ils ne sont proposés que si aucun de tes modèles (Gestion) ne porte déjà un nom de cette famille : dès que tu crées un
 * modèle « Relance proposition », « Bienvenue »… c'est le tien qui est choisi par défaut.
 */
export type BuiltinTemplate = { id: string; name: string; subject: string; body: string };

type Family = Exclude<TemplateFamily, "FIRST">;

const NAME: Record<Family, string> = {
  FOLLOW_UP: "Relance",
  DEMO_CONFIRM: "Confirmation de démo",
  TEST_LAUNCH: "Lancement de l'essai",
  TRIAL: "Suivi de l'essai",
  PILOT: "Suivi du pilote",
  PROPOSAL: "Proposition commerciale",
  PROPOSAL_FOLLOW_UP: "Relance de la proposition",
  WELCOME: "Bienvenue",
  DEPLOYMENT: "Suivi de déploiement",
  REACTIVATION: "Réactivation",
};

/** WhatsApp : les mêmes messages courts que LinkedIn. */
const BUILTIN: Record<Family, Record<Exclude<Channel, "WHATSAPP">, { subject: string; body: string }>> = {
  FOLLOW_UP: {
    EMAIL: {
      subject: "Relance : [Entreprise] × Parcel",
      body: "Bonjour [Prénom],\n\nJe me permets de revenir vers vous suite à mon précédent message : avez-vous eu l'occasion d'y jeter un œil ?\n\nJe reste disponible pour en discuter quand cela vous arrange.\n\nBien cordialement,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], je me permets de revenir vers vous suite à mon précédent message. Avez-vous eu un moment pour y réfléchir ? Belle journée !" },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Je vous appelle pour faire suite à mon message : avez-vous eu l'occasion de le regarder ?\n\n• Si oui : connaître son avis et proposer une démo.\n• Si non : proposer un créneau court pour lui présenter l'essentiel.",
    },
  },
  DEMO_CONFIRM: {
    EMAIL: {
      subject: "Confirmation de notre démo Parcel",
      body: "Bonjour [Prénom],\n\nJe vous confirme notre rendez-vous pour la démo de Parcel. L'invitation avec le lien de visio vous a été envoyée.\n\nSi la date ne vous convient plus, dites-le-moi et nous trouverons un autre créneau.\n\nÀ très vite,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], juste un petit message pour confirmer notre démo prévue prochainement. N'hésitez pas si vous avez besoin de changer l'horaire !" },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Je vous appelle pour confirmer notre démo.\n\n• Le créneau vous convient toujours ?\n• Qui sera présent de votre côté ?\n• Des points précis à voir en priorité ?",
    },
  },
  TEST_LAUNCH: {
    EMAIL: {
      subject: "Lancement de votre essai de Parcel",
      body: "Bonjour [Prénom],\n\nSuite à notre démo, je vous propose de lancer l'essai de Parcel sur [Entreprise] : l'installation prend quelques minutes, et je vous accompagne pour les premiers réglages.\n\nQuand pouvons-nous le démarrer ensemble ?\n\nBien cordialement,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], suite à notre démo, on lance l'essai de Parcel sur [Entreprise] ? Dites-moi le moment qui vous arrange, je vous accompagne pour l'installation." },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Je vous appelle pour lancer votre essai.\n\n• Qui installe Parcel de votre côté (accès au site) ?\n• Quelle date de démarrage ?\n• Sur quels produits ou quelles pages commencer ?\n• Comment mesurerons-nous le résultat ?",
    },
  },
  PILOT: {
    EMAIL: {
      subject: "Point sur le pilote Parcel chez [Entreprise]",
      body: "Bonjour [Prénom],\n\nJe fais un point sur le pilote de Parcel chez [Entreprise] : comment se passent ces premières semaines ? Avez-vous des retours de votre équipe ou des réglages à faire ?\n\nJe vous propose un court point pour regarder les résultats ensemble.\n\nBien cordialement,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], un petit point sur le pilote Parcel : tout se passe bien ? On regarde les premiers résultats ensemble ?" },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Je vous appelle pour faire le point sur le pilote.\n\n• Premiers résultats (conversations, ventes, questions posées)\n• Retours de votre équipe\n• Réglages à faire\n• Étape suivante : élargir le pilote ou passer en déploiement ?",
    },
  },
  TRIAL: {
    EMAIL: {
      subject: "Où en êtes-vous de votre essai de Parcel ?",
      body: "Bonjour [Prénom],\n\nJe prends de vos nouvelles pour savoir comment se passe votre essai de Parcel chez [Entreprise] : avez-vous pu le prendre en main ? Y a-t-il des points à éclaircir ou un réglage à faire ensemble ?\n\nJe reste disponible pour un point rapide quand cela vous arrange.\n\nBien cordialement,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], je prends de vos nouvelles sur votre essai de Parcel : tout se passe bien ? Dites-moi si je peux vous aider sur un point !" },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Je vous appelle pour faire le point sur votre essai.\n\n• Comment se passe la prise en main ?\n• Des questions ou des blocages ?\n• Ce qui reste à voir avant de décider (équipe, budget, calendrier) ?\n• Prochain point : quand ?",
    },
  },
  PROPOSAL: {
    EMAIL: {
      subject: "Proposition Parcel pour [Entreprise]",
      body: "Bonjour [Prénom],\n\nMerci pour l'échange lors de la démo. Comme convenu, voici notre proposition pour [Entreprise] : [Lien de la proposition]\n\nJe vous propose d'en discuter dans les prochains jours ; dites-moi ce qui vous arrange.\n\nBien cordialement,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], je viens de vous envoyer notre proposition par mail. Dites-moi si vous l'avez bien reçue et si vous avez des questions !" },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Avant de vous envoyer la proposition, je voulais valider quelques points :\n\n• Vos priorités pour [Entreprise]\n• Le calendrier souhaité\n• Qui valide la décision de votre côté",
    },
  },
  PROPOSAL_FOLLOW_UP: {
    EMAIL: {
      subject: "Votre avis sur notre proposition ?",
      body: "Bonjour [Prénom],\n\nJe reviens vers vous au sujet de la proposition envoyée pour [Entreprise]. Avez-vous pu la consulter ? Je suis disponible pour répondre à vos questions ou ajuster certains points.\n\nBien cordialement,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], avez-vous pu regarder notre proposition ? Je reste disponible pour en parler ou l'ajuster si besoin." },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Je vous appelle au sujet de la proposition pour [Entreprise].\n\n• Avez-vous pu la parcourir ?\n• Quels points souhaitez-vous ajuster ?\n• Qu'est-ce qui vous manque pour décider ?",
    },
  },
  WELCOME: {
    EMAIL: {
      subject: "Bienvenue chez Parcel, [Entreprise] !",
      body: "Bonjour [Prénom],\n\nMerci pour votre confiance : nous sommes ravis de démarrer avec [Entreprise].\n\nJe reviens vers vous très vite pour organiser la mise en place. N'hésitez pas à me dire si vous avez la moindre question d'ici là.\n\nÀ très bientôt,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], merci encore pour votre confiance ! Ravi de démarrer avec [Entreprise]." },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Je voulais vous remercier pour votre confiance et caler la suite :\n\n• Interlocuteur principal côté [Entreprise]\n• Date de démarrage\n• Ce dont vous avez besoin de notre part",
    },
  },
  DEPLOYMENT: {
    EMAIL: {
      subject: "Point sur le déploiement pour [Entreprise]",
      body: "Bonjour [Prénom],\n\nJe fais un point rapide sur le déploiement de Parcel pour [Entreprise] : tout se passe-t-il bien de votre côté ? Y a-t-il des points à débloquer ?\n\nJe reste à votre disposition.\n\nBien cordialement,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], un petit point sur le déploiement : tout se passe bien de votre côté ? Je reste dispo au besoin." },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Je fais un point sur le déploiement :\n\n• Où en êtes-vous ?\n• Des blocages à lever ?\n• Prochain point à planifier",
    },
  },
  REACTIVATION: {
    EMAIL: {
      subject: "Des nouvelles de Parcel pour [Entreprise]",
      body: "Bonjour [Prénom],\n\nNous avions échangé il y a quelque temps au sujet de Parcel. Beaucoup de choses ont avancé de notre côté et je me suis dit que cela pourrait valoir un nouveau point pour [Entreprise].\n\nSeriez-vous disponible pour un court échange ?\n\nBien cordialement,\n[Signature]",
    },
    LINKEDIN: { subject: "", body: "Bonjour [Prénom], nous avions échangé il y a quelque temps. Beaucoup de choses ont avancé chez Parcel : seriez-vous partant pour un court point ?" },
    CALL: {
      subject: "",
      body: "Bonjour [Prénom], [Signature] de Parcel. Nous avions échangé il y a quelque temps.\n\n• Où en est votre réflexion sur le sujet ?\n• Qu'est-ce qui avait bloqué ?\n• Proposer un court point pour présenter les nouveautés",
    },
  },
};

const FAMILIES = Object.keys(BUILTIN) as Family[];
const idOf = (family: Family, channel: Channel) => `builtin:${family}:${channel}`;

/** Message WhatsApp de prospection par défaut (étape « WhatsApp » du schéma), tant que tu n'as pas écrit le tien dans Gestion › Modèles. */
export const WHATSAPP_TEMPLATE_ID = "builtin:WHATSAPP_1:WHATSAPP";
export const WHATSAPP_TEMPLATE: BuiltinTemplate & { stage: string } = {
  id: WHATSAPP_TEMPLATE_ID,
  name: "WhatsApp (modèle par défaut)",
  subject: "",
  stage: "WHATSAPP_1",
  body: "Bonjour [Prénom], c'est [Mon prénom] de Parcel. J'ai essayé de vous joindre hier au sujet de [Entreprise] : Parcel ajoute à votre boutique un conseiller IA qui aide vos clients à choisir le bon produit. Auriez-vous 15 minutes cette semaine pour que je vous montre ? Bonne journée !",
};

/**
 * Mail d'envoi de documentation, après un appel où le prospect est intéressé sans vouloir de démo tout de suite.
 * À part des modèles d'étape : il n'est proposé que pour cette tâche (ou choisi par son identifiant).
 */
export const DOCS_TEMPLATE_ID = "builtin:DOCS:EMAIL";
export const DOCS_TEMPLATE: BuiltinTemplate = {
  id: DOCS_TEMPLATE_ID,
  name: "Envoi de documentation (modèle par défaut)",
  subject: "Documentation Parcel pour [Entreprise]",
  body: "Bonjour [Prénom],\n\nMerci pour notre échange téléphonique. Comme convenu, voici la documentation sur Parcel : [Lien documentation]\n\nSi vous le souhaitez, je peux aussi vous présenter l'outil en 20 minutes : [Lien Calendly]\n\nBien cordialement,\n[Signature]",
};

/** Modèle par défaut correspondant à un identifiant « builtin:… » (null pour un modèle enregistré dans Gestion). */
export function builtinTemplate(id: string | null | undefined): BuiltinTemplate | null {
  if (id === DOCS_TEMPLATE_ID) return DOCS_TEMPLATE;
  if (id === WHATSAPP_TEMPLATE_ID) return WHATSAPP_TEMPLATE;
  const m = id?.match(/^builtin:([A-Z_]+):(CALL|EMAIL|LINKEDIN|WHATSAPP)$/);
  if (!m) return null;
  const family = m[1] as Family;
  const channel = m[2] as Channel;
  const t = BUILTIN[family]?.[channel === "WHATSAPP" ? "LINKEDIN" : channel];
  return t ? { id: idOf(family, channel), name: `${NAME[family]} (modèle par défaut)`, ...t } : null;
}

/**
 * Tes modèles, complétés des modèles par défaut des familles pour lesquelles tu n'en as pas encore. Un modèle écrit pour certains Tiers ne compte pas :
 * les fiches des autres Tiers et celles sans Tier gardent le modèle par défaut.
 */
export function withBuiltinTemplates<T extends { name: string; stage?: string | null; tiers?: string[] }>(channel: Channel, own: T[]): (T | BuiltinTemplate)[] {
  const forAll = own.filter((t) => !t.tiers?.length);
  const extra = FAMILIES.filter((family) => !forAll.some((t) => FAMILY_PATTERN[family].test(t.name))).map((family) => builtinTemplate(idOf(family, channel))!);
  // WhatsApp : le message de prospection par défaut, tant qu'aucun de tes modèles pour tous n'est rangé à l'étape « WhatsApp ».
  const prospect = channel === "WHATSAPP" && !forAll.some((t) => t.stage === "WHATSAPP_1") ? [WHATSAPP_TEMPLATE] : [];
  return [...own, ...prospect, ...extra];
}

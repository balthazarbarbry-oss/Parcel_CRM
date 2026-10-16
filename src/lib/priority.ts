import { format } from "date-fns";
import { DOCS_NOTE, LINKEDIN_MESSAGE_NOTE, LINKEDIN_REQUEST_NOTE, isFixedTime, isReplyTask } from "@/lib/outcomes";

/**
 * Ordre de la journée : ce qui ne peut pas attendre d'abord, les nouveaux prospects pour finir.
 * - fixed : rappels promis et rendez-vous à heure fixe ;
 * - reply : un prospect a répondu ;
 * - hot : suite d'un vrai échange (doc à envoyer, mail promis, point à faire) ;
 * - retry : appel sans réponse la dernière fois, à retenter ;
 * - relance : relance de la séquence (mail, LinkedIn) ;
 * - new : premier contact.
 */
export type Lane = "fixed" | "reply" | "hot" | "retry" | "relance" | "new";

export const LANE_ORDER: Lane[] = ["fixed", "reply", "hot", "retry", "relance", "new"];

export const LANES: Record<Lane, { label: string; hint: string; header: string; dot: string }> = {
  fixed: { label: "À heure fixe", hint: "Rappels promis et rendez-vous : à l'heure dite", header: "bg-blue-950", dot: "bg-blue-950" },
  reply: { label: "Réponses à traiter", hint: "Ils t'ont répondu : à traiter à chaud", header: "bg-emerald-600", dot: "bg-emerald-500" },
  hot: { label: "Échanges en cours", hint: "Suites d'un vrai échange : doc, mail promis, point à faire", header: "bg-amber-500", dot: "bg-amber-500" },
  retry: { label: "Appels à retenter", hint: "Pas de réponse la dernière fois : nouvel essai", header: "bg-violet-600", dot: "bg-violet-500" },
  relance: { label: "Relances", hint: "Mails et messages de relance de la séquence", header: "bg-sky-600", dot: "bg-sky-500" },
  new: { label: "Nouveaux prospects", hint: "Premier contact", header: "bg-slate-700", dot: "bg-slate-400" },
};

/** Consignes qui signalent la suite d'un vrai échange (et non une relance automatique). */
const HOT_NOTE = /suite à l'échange|faire le point|à sa demande|après ta réponse|après l'envoi de la documentation|recontacter|pas le bon moment/i;

/**
 * `contacted` : canaux par lesquels l'entreprise a déjà été contactée ; `companyStatus` : son étape dans la pipe. Avec eux, l'ordre suit
 * l'état de l'entreprise : échange engagé ou « En attente » d'abord, puis les entreprises déjà en séquence, les jamais contactées en dernier.
 */
type Classifiable = {
  type: string;
  notes: string | null;
  followUpNumber: number;
  date: Date | string;
  contacted?: readonly string[] | null;
  companyStatus?: string | null;
};

const CHANNEL_WORD: Record<string, string> = { CALL: "appel", EMAIL: "mail", FOLLOW_UP: "mail", LINKEDIN: "LinkedIn" };
const isContacted = (e: Classifiable) => !!e.contacted && e.contacted.length > 0;

export function laneOf(e: Classifiable): Lane {
  if (isFixedTime(e)) return "fixed";
  if (isReplyTask(e.notes)) return "reply";
  if (e.notes === DOCS_NOTE || (e.notes && HOT_NOTE.test(e.notes)) || e.companyStatus === "ON_HOLD") return "hot";
  if (e.type === "CALL" && e.followUpNumber > 0) return "retry";
  // Déjà contactée par un autre canal : c'est une étape de sa séquence, pas un nouveau prospect.
  if (e.followUpNumber > 0 || e.notes === LINKEDIN_MESSAGE_NOTE || isContacted(e)) return "relance";
  return "new";
}

/** Pourquoi cette tâche est là, en quelques mots (affiché sur la ligne). */
export function reasonOf(e: Classifiable): string {
  const lane = laneOf(e);
  const at = format(new Date(e.date), "HH:mm");
  switch (lane) {
    case "fixed":
      return e.type === "CALL" ? `Rappel promis à ${at}` : `À ${at}`;
    case "reply":
      return "A répondu : à traiter";
    case "hot":
      return e.notes ?? (e.companyStatus === "ON_HOLD" ? "En attente : à relancer" : "Suite de l'échange");
    case "retry":
      return `Pas de réponse : essai n°${e.followUpNumber + 1}`;
    case "relance":
      if (e.notes === LINKEDIN_MESSAGE_NOTE) return "Demande acceptée ? Envoie le message";
      if (e.followUpNumber > 0) return `Relance n°${e.followUpNumber}`;
      return `Déjà contactée (${[...new Set((e.contacted ?? []).map((c) => CHANNEL_WORD[c] ?? c))].join(", ")}) : suite par ${CHANNEL_WORD[e.type] ?? "ce canal"}`;
    case "new":
      return e.type === "LINKEDIN" || e.notes === LINKEDIN_REQUEST_NOTE ? "Demande de connexion" : "Premier contact";
  }
}

/**
 * Étape de l'entreprise : l'action mise en avant suit l'avancement, le deal le plus avancé d'abord — Pilote 2, Pilote 1, test, avant test, démo,
 * puis les déployés, puis la prospection (et tout le reste). Même ordre pour les appels, les mails et LinkedIn.
 */
const STAGE_PRIORITY = ["PILOT_2", "PILOT_1", "TESTING", "AWAITING_TEST", "DEMO_SCHEDULED", "DEPLOYMENT"];
export const stageRank = (status: string | null | undefined) => {
  const i = STAGE_PRIORITY.indexOf(status ?? "");
  return i === -1 ? STAGE_PRIORITY.length : i;
};

/** Jours pendant lesquels une tâche « passée » reste derrière les autres de sa catégorie. */
export const SKIP_DAYS = 3;
export const skippedRecently = (skippedAt: Date | null | undefined, now = Date.now()) => !!skippedAt && now - skippedAt.getTime() < SKIP_DAYS * 86_400_000;

/** Rang de tri : une tâche à heure fixe arrive en tête quand son heure approche (15 min avant), sinon elle attend son tour. */
export function priorityRank(e: Classifiable, now = Date.now()): number {
  const lane = laneOf(e);
  if (lane === "fixed") return new Date(e.date).getTime() - 15 * 60_000 <= now ? 0 : 10;
  return LANE_ORDER.indexOf(lane) + 1;
}

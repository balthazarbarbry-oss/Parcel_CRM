import type {
  PipelineStatus,
  InteractionType,
  CalendarEntryType,
  CalendarEntryStatus,
} from "@/generated/prisma";

export const pipelineStatusLabels: Record<PipelineStatus, string> = {
  TO_CONTACT: "À contacter",
  TO_CALL: "À appeler",
  DEMO_SCHEDULED: "Call de démo planifié",
  PROPOSAL_TO_SEND: "Proposition à envoyer",
  NEGOTIATION_CALL: "Call de négo",
  WON: "Signé",
  DEPLOYMENT: "Déploiement",
  ON_HOLD: "En attente",
  LOST: "Perdu",
};

export const pipelineStatusOrder: PipelineStatus[] = [
  "TO_CONTACT",
  "TO_CALL",
  "DEMO_SCHEDULED",
  "PROPOSAL_TO_SEND",
  "NEGOTIATION_CALL",
  "WON",
  "DEPLOYMENT",
  "ON_HOLD",
  "LOST",
];

/** Couleurs vives (pastille bien visible), reprenant le code couleur du pipeline (rouge/violet/bleu/sky/jaune/vert…). */
export const pipelineStatusSolid: Record<PipelineStatus, { bg: string; text: string }> = {
  TO_CONTACT: { bg: "bg-red-500", text: "text-white" },
  TO_CALL: { bg: "bg-violet-500", text: "text-white" },
  DEMO_SCHEDULED: { bg: "bg-blue-600", text: "text-white" },
  PROPOSAL_TO_SEND: { bg: "bg-sky-500", text: "text-white" },
  NEGOTIATION_CALL: { bg: "bg-yellow-400", text: "text-slate-900" },
  WON: { bg: "bg-emerald-500", text: "text-white" },
  DEPLOYMENT: { bg: "bg-teal-500", text: "text-white" },
  ON_HOLD: { bg: "bg-orange-500", text: "text-white" },
  LOST: { bg: "bg-slate-500", text: "text-white" },
};

export const pipelineStatusColors: Record<PipelineStatus, string> = {
  TO_CONTACT: "bg-slate-100 text-slate-700 border-slate-300",
  TO_CALL: "bg-blue-50 text-blue-700 border-blue-300",
  DEMO_SCHEDULED: "bg-violet-50 text-violet-700 border-violet-300",
  PROPOSAL_TO_SEND: "bg-amber-50 text-amber-700 border-amber-300",
  NEGOTIATION_CALL: "bg-cyan-50 text-cyan-700 border-cyan-300",
  WON: "bg-emerald-50 text-emerald-700 border-emerald-300",
  DEPLOYMENT: "bg-teal-50 text-teal-700 border-teal-300",
  ON_HOLD: "bg-orange-50 text-orange-700 border-orange-300",
  LOST: "bg-red-50 text-red-700 border-red-300",
};

export const interactionTypeLabels: Record<InteractionType, string> = {
  NOTE: "Note",
  CALL: "Appel",
  EMAIL: "Email",
  MEETING: "Rendez-vous",
};

export const calendarEntryTypeLabels: Record<CalendarEntryType, string> = {
  DEMO: "Call de démo",
  CALL: "Cold call",
  EMAIL: "Email",
  LINKEDIN: "LinkedIn",
  VISIT: "Visite",
  FOLLOW_UP: "Relance",
  OTHER: "Autre",
};

// Seuls ces types ont un horaire précis ; les autres sont des tâches de la journée.
export const timedEntryTypes: CalendarEntryType[] = ["DEMO", "VISIT", "OTHER"];
export const hasTime = (type: CalendarEntryType) => timedEntryTypes.includes(type);

export const calendarEntryStatusLabels: Record<CalendarEntryStatus, string> = {
  PLANNED: "Prévu",
  DONE: "Fait",
  CANCELLED: "Annulé",
};

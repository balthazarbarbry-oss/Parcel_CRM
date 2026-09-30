import type {
  PipelineStatus,
  InteractionType,
  CalendarEntryType,
  CalendarEntryStatus,
  Volet,
  ProductTaskStatus,
  ProductTaskCategory,
  AdminTaskCategory,
  AdminTaskStatus,
  TaskPriority,
  CompanyRelevance,
  CompanyCms,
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

/**
 * Catégorie « Archivée » : les entreprises de pertinence « Peu » (hors pipeline). Ce n'est pas un statut enregistré : le statut d'origine
 * est conservé, et l'entreprise y revient dès que sa pertinence change.
 */
export const ARCHIVED = "ARCHIVED" as const;
export type StatusOrArchived = PipelineStatus | typeof ARCHIVED;
export const ARCHIVED_LABEL = "Archivée";
export const ARCHIVED_HINT = "Pertinence « Peu » : hors pipeline (ni prospection, ni suivi, ni chiffres). Change la pertinence pour la remettre en jeu.";

/** Ce qu'on affiche comme statut : « Archivée » pour une entreprise de pertinence « Peu », sinon son statut. */
export const displayStatus = (c: { status: PipelineStatus; relevance: CompanyRelevance | null }): StatusOrArchived => (c.relevance === "LOW" ? ARCHIVED : c.status);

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

/** Pastille claire de chaque statut (filtres) : mêmes teintes que les pastilles vives, en version discrète. */
export const pipelineStatusChip: Record<PipelineStatus, string> = {
  TO_CONTACT: "bg-red-50 text-red-700 border-red-200 hover:bg-red-100",
  TO_CALL: "bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100",
  DEMO_SCHEDULED: "bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100",
  PROPOSAL_TO_SEND: "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100",
  NEGOTIATION_CALL: "bg-yellow-50 text-yellow-800 border-yellow-300 hover:bg-yellow-100",
  WON: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100",
  DEPLOYMENT: "bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100",
  ON_HOLD: "bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100",
  LOST: "bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200",
};

export const archivedSolid = { bg: "bg-slate-200 ring-1 ring-slate-400", text: "text-slate-700" };
export const archivedChip = "bg-slate-50 text-slate-600 border-slate-300 border-dashed hover:bg-slate-100";

export const statusLabel = (s: StatusOrArchived) => (s === ARCHIVED ? ARCHIVED_LABEL : pipelineStatusLabels[s]);
export const statusSolid = (s: StatusOrArchived) => (s === ARCHIVED ? archivedSolid : pipelineStatusSolid[s]);

/** Un filtre activé est toujours en vert foncé, pour voir d'un coup d'œil ce qui restreint la liste. */
export const FILTER_ACTIVE = "bg-emerald-800 text-white border-emerald-800 hover:bg-emerald-900";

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

/** Nom d'une tâche : son entreprise, ou son titre quand elle n'en a pas (ex. une tâche de Management ajoutée au calendrier). */
export const entrySubject = (e: { company: { name: string } | null; title: string | null }) => e.company?.name ?? e.title ?? "Tâche";

/** Intitulé complet d'une tâche pour un agenda : « Cold call – Entreprise (Contact) », ou simplement son titre sans entreprise. */
export const entrySummary = (e: { type: CalendarEntryType; company: { name: string } | null; title: string | null; contact?: { name: string } | null }) =>
  e.company
    ? `${calendarEntryTypeLabels[e.type]} – ${e.company.name}${e.contact ? ` (${e.contact.name})` : ""}`
    : (e.title ?? calendarEntryTypeLabels[e.type]);

// Seuls ces types ont un horaire précis ; les autres sont des tâches de la journée.
export const timedEntryTypes: CalendarEntryType[] = ["DEMO", "VISIT", "OTHER"];
export const hasTime = (type: CalendarEntryType) => timedEntryTypes.includes(type);

export const calendarEntryTypeColors: Record<CalendarEntryType, { bg: string; text: string }> = {
  DEMO: { bg: "bg-blue-950", text: "text-white" },
  CALL: { bg: "bg-violet-600", text: "text-white" },
  EMAIL: { bg: "bg-red-600", text: "text-white" },
  LINKEDIN: { bg: "bg-sky-600", text: "text-white" },
  VISIT: { bg: "bg-emerald-600", text: "text-white" },
  FOLLOW_UP: { bg: "bg-amber-500", text: "text-slate-900" },
  OTHER: { bg: "bg-slate-600", text: "text-white" },
};

export const calendarEntryStatusLabels: Record<CalendarEntryStatus, string> = {
  PLANNED: "Prévu",
  DONE: "Fait",
  CANCELLED: "Annulé",
};

export const voletLabels: Record<Volet, string> = {
  SALES: "Sales",
  TECH: "Tech",
  ADMIN: "Admin",
};

export const voletOrder: Volet[] = ["SALES", "TECH", "ADMIN"];

/** Pastille pâle (fond clair) par volet — Sales bleu, Tech violet, Admin jaune. */
export const voletColors: Record<Volet, { bg: string; text: string; border: string; dot: string }> = {
  SALES: { bg: "bg-blue-100", text: "text-blue-900", border: "border-blue-300", dot: "bg-blue-500" },
  TECH: { bg: "bg-purple-100", text: "text-purple-900", border: "border-purple-300", dot: "bg-purple-500" },
  ADMIN: { bg: "bg-yellow-100", text: "text-yellow-900", border: "border-yellow-300", dot: "bg-yellow-500" },
};

/** Pastille vive par volet, pour les libellés bien visibles. */
export const voletSolid: Record<Volet, { bg: string; text: string }> = {
  SALES: { bg: "bg-blue-600", text: "text-white" },
  TECH: { bg: "bg-purple-600", text: "text-white" },
  ADMIN: { bg: "bg-yellow-500", text: "text-slate-900" },
};

export const productTaskStatusLabels: Record<ProductTaskStatus, string> = {
  BACKLOG: "À faire",
  IN_PROGRESS: "En cours",
  DONE: "Fait",
};

export const productTaskStatusOrder: ProductTaskStatus[] = ["BACKLOG", "IN_PROGRESS", "DONE"];

export const adminTaskCategoryLabels: Record<AdminTaskCategory, string> = {
  CRM: "CRM",
  DOCS: "Docs",
};

export const adminTaskCategoryOrder: AdminTaskCategory[] = ["CRM", "DOCS"];

export const adminTaskStatusLabels: Record<AdminTaskStatus, string> = {
  BACKLOG: "À faire",
  IN_PROGRESS: "En cours",
  DONE: "Fait",
};

export const adminTaskStatusOrder: AdminTaskStatus[] = ["BACKLOG", "IN_PROGRESS", "DONE"];

/** Couleurs communes aux tableaux Produits/Admin : rouge = à faire, bleu = en cours, vert = fait. */
export const taskBoardStatusColors: Record<"BACKLOG" | "IN_PROGRESS" | "DONE", { bg: string; border: string; title: string }> = {
  BACKLOG: { bg: "bg-red-50", border: "border-red-200", title: "text-red-700" },
  IN_PROGRESS: { bg: "bg-blue-50", border: "border-blue-200", title: "text-blue-700" },
  DONE: { bg: "bg-emerald-50", border: "border-emerald-200", title: "text-emerald-700" },
};

/** fort = rouge, moyen = orange, faible = jaune. */
export const taskPriorityLabels: Record<TaskPriority, string> = {
  NORMAL: "Faible",
  IMPORTANT: "Moyen",
  URGENT: "Fort",
};

export const taskPriorityOrder: TaskPriority[] = ["NORMAL", "IMPORTANT", "URGENT"];

export const taskPriorityColors: Record<TaskPriority, { bg: string; text: string; dot: string }> = {
  NORMAL: { bg: "bg-yellow-100", text: "text-yellow-800", dot: "bg-yellow-400" },
  IMPORTANT: { bg: "bg-orange-100", text: "text-orange-800", dot: "bg-orange-500" },
  URGENT: { bg: "bg-red-100", text: "text-red-800", dot: "bg-red-500" },
};

export const productTaskCategoryLabels: Record<ProductTaskCategory, string> = {
  SITE: "Site",
  PARCEL: "Parcel",
};

export const productTaskCategoryOrder: ProductTaskCategory[] = ["SITE", "PARCEL"];

/** Site en marron, Parcel en violet. */
export const productTaskCategoryColors: Record<ProductTaskCategory, { bg: string; text: string; dot: string }> = {
  SITE: { bg: "bg-[#efe4da]", text: "text-[#6b4a2f]", dot: "bg-[#8a5a35]" },
  PARCEL: { bg: "bg-purple-100", text: "text-purple-800", dot: "bg-purple-500" },
};

export const companyRelevanceLabels: Record<CompanyRelevance, string> = {
  EXTREMELY: "Extrêmement",
  VERY: "Très",
  MEDIUM: "Moyennement",
  LOW: "Peu",
};

export const companyRelevanceOrder: CompanyRelevance[] = ["EXTREMELY", "VERY", "MEDIUM", "LOW"];

export const companyRelevanceColors: Record<CompanyRelevance, { bg: string; text: string }> = {
  EXTREMELY: { bg: "bg-emerald-500", text: "text-white" },
  VERY: { bg: "bg-lime-400", text: "text-slate-900" },
  MEDIUM: { bg: "bg-amber-400", text: "text-slate-900" },
  LOW: { bg: "bg-red-500", text: "text-white" },
};

/** Pas encore de critère de pertinence défini. */
export const RELEVANCE_UNSET = { label: "Non classifié", bg: "bg-slate-400", text: "text-white" };

export const companyCmsLabels: Record<CompanyCms, string> = {
  SHOPIFY: "Shopify",
  PRESTASHOP: "PrestaShop",
  WOOCOMMERCE: "WooCommerce",
  MAGENTO: "Magento",
  BIGCOMMERCE: "BigCommerce",
  WIX: "Wix",
  SQUARESPACE: "Squarespace",
  OTHER: "Autre",
};

export const companyCmsOrder: CompanyCms[] = ["SHOPIFY", "PRESTASHOP", "WOOCOMMERCE", "MAGENTO", "BIGCOMMERCE", "WIX", "SQUARESPACE", "OTHER"];

export const companyCmsColors: Record<CompanyCms, { bg: string; text: string }> = {
  SHOPIFY: { bg: "bg-emerald-100", text: "text-emerald-800" },
  PRESTASHOP: { bg: "bg-sky-100", text: "text-sky-800" },
  WOOCOMMERCE: { bg: "bg-purple-100", text: "text-purple-800" },
  MAGENTO: { bg: "bg-orange-100", text: "text-orange-800" },
  BIGCOMMERCE: { bg: "bg-teal-100", text: "text-teal-800" },
  WIX: { bg: "bg-yellow-100", text: "text-yellow-900" },
  SQUARESPACE: { bg: "bg-slate-200", text: "text-slate-800" },
  OTHER: { bg: "bg-slate-100", text: "text-slate-600" },
};

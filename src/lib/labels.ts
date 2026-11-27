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
  LeadSource,
} from "@/generated/prisma";

/** Cercles de la page Relations : une colonne chacun, avec sa pastille (couleurs libres de tout autre sens). */
export const RELATION_CIRCLES = [
  { id: "essec", label: "ESSEC", dot: "bg-indigo-500" },
  { id: "etienne", label: "Etienne", dot: "bg-teal-500" },
  { id: "incubateur", label: "Incubateur", dot: "bg-fuchsia-500" },
] as const;

export const pipelineStatusLabels: Record<PipelineStatus, string> = {
  TO_CONTACT: "À contacter",
  TO_CALL: "À appeler",
  DEMO_SCHEDULED: "Call de démo planifié",
  AWAITING_TEST: "En attente de test",
  TESTING: "En test",
  PILOT_1: "En attente de pilote",
  PILOT_2: "Pilote",
  AWAITING_PRODUCTION: "En attente de production",
  DEPLOYMENT: "Déployé",
  STANDBY: "Chaud à recontacter",
  DORMANT: "En veille",
  ON_HOLD: "En attente",
  LOST: "Perdu",
};

/**
 * Statut d'un prospect (avant le call de démo) : il ne se choisit plus, il se déduit des coordonnées de ses contacts.
 * - au moins un email → « À contacter » ; au moins un numéro → « À appeler » ; les deux → les deux (pastille coupée en deux) ;
 * - ni email ni numéro → « À trier ».
 * En base, tous les prospects gardent un statut « prospect » (À contacter / À appeler / En attente, sans distinction) ;
 * seules les étapes à partir du call de démo, « Perdu » et la catégorie « Archivée » sont de vrais statuts.
 */
export const PRE_DEMO_STATUSES: PipelineStatus[] = ["TO_CONTACT", "TO_CALL", "ON_HOLD"];
export const isProspectStatus = (status: PipelineStatus) => PRE_DEMO_STATUSES.includes(status);

/** Étapes à partir du call de démo, et « Perdu » : les statuts qui se choisissent. */
export type StageStatus = Exclude<PipelineStatus, "TO_CONTACT" | "TO_CALL" | "ON_HOLD">;
export const STAGE_STATUSES: StageStatus[] = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT", "STANDBY", "DORMANT", "LOST"];

/**
 * Catégorie « Archivée » : les entreprises de pertinence « Peu » (hors pipeline). Ce n'est pas un statut enregistré : le statut d'origine
 * est conservé, et l'entreprise y revient dès que sa pertinence change.
 */
export const ARCHIVED = "ARCHIVED" as const;
export const ARCHIVED_LABEL = "Archivée";
export const ARCHIVED_HINT = "Pertinence « Peu » : hors pipeline (ni prospection, ni suivi, ni chiffres). Change la pertinence pour la remettre en jeu.";

/**
 * Ce qu'on affiche comme statut : « BOTH » = prospect à contacter ET à appeler, « NONE » = prospect sans email ni numéro,
 * « PROSPECT » = à contacter ou à appeler, sans doublon (la colonne « À prospecter » du Pipeline).
 */
export type StatusKey = "NONE" | "PROSPECT" | "TO_CONTACT" | "TO_CALL" | "BOTH" | typeof ARCHIVED | StageStatus;
/** Valeurs du filtre de statut (une entreprise à contacter et à appeler répond aux deux). */
export type FilterStatus = Exclude<StatusKey, "BOTH">;
export const FILTER_STATUS_ORDER: FilterStatus[] = ["NONE", "TO_CONTACT", "TO_CALL", ...STAGE_STATUSES, ARCHIVED];
export const isFilterStatus = (v: unknown): v is FilterStatus => v === "PROSPECT" || (FILTER_STATUS_ORDER as unknown[]).includes(v);

type Reachable = { email?: string | null; email2?: string | null; phone?: string | null; phone2?: string | null; stoppedChannels?: string[] };
/** Un email / un numéro compte tant que le canal n'est pas arrêté pour ce contact (« pas intéressé », non décideur…). */
export function reachOf(contacts: Reachable[]) {
  const usable = (c: Reachable, channel: string, a?: string | null, b?: string | null) => !c.stoppedChannels?.includes(channel) && !!(a?.trim() || b?.trim());
  return {
    contact: contacts.some((c) => usable(c, "EMAIL", c.email, c.email2)),
    call: contacts.some((c) => usable(c, "CALL", c.phone, c.phone2)),
  };
}

export function statusKey(c: { status: PipelineStatus; relevance: CompanyRelevance | null }, reach: { contact: boolean; call: boolean }): StatusKey {
  if (c.relevance === "LOW") return ARCHIVED;
  if (!isProspectStatus(c.status)) return c.status as StageStatus;
  return reach.contact && reach.call ? "BOTH" : reach.contact ? "TO_CONTACT" : reach.call ? "TO_CALL" : "NONE";
}

/** Nom d'un statut enregistré dans un message (« statut « Prospect » ») : les trois statuts de prospect n'en font qu'un. */
export const statusName = (status: PipelineStatus) => (isProspectStatus(status) ? "Prospect" : pipelineStatusLabels[status]);

export const pipelineStatusOrder: PipelineStatus[] = [
  "TO_CONTACT",
  "TO_CALL",
  "DEMO_SCHEDULED",
  "AWAITING_TEST",
  "TESTING",
  "PILOT_1",
  "PILOT_2",
  "AWAITING_PRODUCTION",
  "DEPLOYMENT",
  "STANDBY",
  "DORMANT",
  "ON_HOLD",
  "LOST",
];

/** Couleurs vives (pastille bien visible), reprenant le code couleur du pipeline (rouge/violet/bleu/sky/jaune/vert…). */
/** Étiquettes de statut mises en avant : fond teinté et texte foncé de la couleur du statut (sobre, et lisible en mode nuit). */
export const pipelineStatusSolid: Record<PipelineStatus, { bg: string; text: string }> = {
  TO_CONTACT: { bg: "bg-red-100", text: "text-red-900" },
  TO_CALL: { bg: "bg-violet-100", text: "text-violet-900" },
  DEMO_SCHEDULED: { bg: "bg-blue-100", text: "text-blue-900" },
  AWAITING_TEST: { bg: "bg-indigo-100", text: "text-indigo-900" },
  TESTING: { bg: "bg-sky-100", text: "text-sky-900" },
  PILOT_1: { bg: "bg-yellow-100", text: "text-yellow-900" },
  PILOT_2: { bg: "bg-emerald-100", text: "text-emerald-900" },
  AWAITING_PRODUCTION: { bg: "bg-lime-100", text: "text-lime-900" },
  DEPLOYMENT: { bg: "bg-teal-100", text: "text-teal-900" },
  STANDBY: { bg: "bg-pink-100", text: "text-pink-900" },
  DORMANT: { bg: "bg-stone-200", text: "text-stone-800" },
  ON_HOLD: { bg: "bg-orange-100", text: "text-orange-900" },
  LOST: { bg: "bg-slate-200", text: "text-slate-800" },
};

export const pipelineStatusColors: Record<PipelineStatus, string> = {
  TO_CONTACT: "bg-slate-100 text-slate-700 border-slate-300",
  TO_CALL: "bg-blue-50 text-blue-700 border-blue-300",
  DEMO_SCHEDULED: "bg-violet-50 text-violet-700 border-violet-300",
  AWAITING_TEST: "bg-indigo-50 text-indigo-700 border-indigo-300",
  TESTING: "bg-amber-50 text-amber-700 border-amber-300",
  PILOT_1: "bg-cyan-50 text-cyan-700 border-cyan-300",
  PILOT_2: "bg-emerald-50 text-emerald-700 border-emerald-300",
  AWAITING_PRODUCTION: "bg-lime-50 text-lime-800 border-lime-300",
  DEPLOYMENT: "bg-teal-50 text-teal-700 border-teal-300",
  STANDBY: "bg-pink-50 text-pink-700 border-pink-300",
  DORMANT: "bg-stone-100 text-stone-700 border-stone-300",
  ON_HOLD: "bg-orange-50 text-orange-700 border-orange-300",
  LOST: "bg-red-50 text-red-700 border-red-300",
};

/** Pastille claire de chaque statut (filtres) : mêmes teintes que les pastilles vives, en version discrète. */
export const pipelineStatusChip: Record<PipelineStatus, string> = {
  TO_CONTACT: "bg-red-50 text-red-700 border-red-200 hover:bg-red-100",
  TO_CALL: "bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100",
  DEMO_SCHEDULED: "bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100",
  AWAITING_TEST: "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100",
  TESTING: "bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100",
  PILOT_1: "bg-yellow-50 text-yellow-800 border-yellow-300 hover:bg-yellow-100",
  PILOT_2: "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100",
  AWAITING_PRODUCTION: "bg-lime-50 text-lime-800 border-lime-200 hover:bg-lime-100",
  DEPLOYMENT: "bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100",
  STANDBY: "bg-pink-50 text-pink-700 border-pink-200 hover:bg-pink-100",
  DORMANT: "bg-stone-100 text-stone-700 border-stone-300 hover:bg-stone-200",
  ON_HOLD: "bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100",
  LOST: "bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200",
};

export const archivedChip = "bg-slate-50 text-slate-600 border-slate-300 border-dashed hover:bg-slate-100";
export const noStatusChip = "bg-white text-slate-500 border-slate-300 hover:bg-slate-50";

/**
 * Pastilles de statut en teinte claire (fond pâle, texte foncé de la même couleur). Prospects : la couleur de leur canal
 * (Mail rouge, Appel violet) ; étapes : démo bleu, attente de test indigo, test turquoise, pilotes jaune puis vert, déployé sarcelle ; perdu et archivée en gris.
 */
export const pipelineStatusTone: Record<PipelineStatus, string> = {
  TO_CONTACT: "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200",
  TO_CALL: "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200",
  DEMO_SCHEDULED: "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200",
  AWAITING_TEST: "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200",
  TESTING: "bg-cyan-50 text-cyan-800 ring-1 ring-inset ring-cyan-200",
  PILOT_1: "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200",
  PILOT_2: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200",
  AWAITING_PRODUCTION: "bg-lime-50 text-lime-800 ring-1 ring-inset ring-lime-200",
  DEPLOYMENT: "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-200",
  STANDBY: "bg-pink-50 text-pink-700 ring-1 ring-inset ring-pink-200",
  DORMANT: "bg-stone-100 text-stone-700 ring-1 ring-inset ring-stone-300",
  ON_HOLD: "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200",
  LOST: "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-300",
};
const NONE_TONE = "bg-white text-slate-600 ring-1 ring-inset ring-slate-300";
const ARCHIVED_TONE = "border border-dashed border-slate-300 bg-slate-50 text-slate-500";
/** Les deux moitiés de la pastille « Contacter | Appeler ». */
export const SPLIT_TONES = { contact: "bg-red-50 text-red-700", call: "bg-violet-50 text-violet-700" };

/** Libellé d'un statut affiché (« À contacter et à appeler » pour une entreprise qui a un email et un numéro). */
export const statusLabel = (k: StatusKey) =>
  k === ARCHIVED ? ARCHIVED_LABEL : k === "NONE" ? "À trier" : k === "PROSPECT" ? "À prospecter" : k === "BOTH" ? "À contacter et à appeler" : pipelineStatusLabels[k];
/** Teinte d'une pastille de statut. */
export const statusTone = (k: StatusKey) => (k === ARCHIVED ? ARCHIVED_TONE : k === "NONE" ? NONE_TONE : k === "BOTH" || k === "PROSPECT" ? pipelineStatusTone.TO_CONTACT : pipelineStatusTone[k]);
/** Libellé d'une pastille de filtre. */
export const filterStatusLabel = (k: FilterStatus) => statusLabel(k);
export const filterStatusChip = (k: FilterStatus) => (k === ARCHIVED ? archivedChip : k === "NONE" ? noStatusChip : k === "PROSPECT" ? pipelineStatusChip.TO_CONTACT : pipelineStatusChip[k]);

/** Jauge de pertinence (nombre de barres pleines et leur couleur). */
export const relevanceGauge: Record<CompanyRelevance, { bars: number; fill: string; text: string }> = {
  EXTREMELY: { bars: 3, fill: "bg-emerald-500", text: "text-slate-800" },
  VERY: { bars: 2, fill: "bg-emerald-500", text: "text-slate-800" },
  MEDIUM: { bars: 1, fill: "bg-amber-400", text: "text-slate-800" },
  LOW: { bars: 1, fill: "bg-red-500", text: "text-red-700" },
};

/** Un filtre activé prend la couleur d'accent (noir le jour, blanc la nuit), comme toute sélection : on voit d'un coup d'œil ce qui restreint la liste. */
export const FILTER_ACTIVE = "bg-brand text-on-brand border-brand hover:bg-brand-strong";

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
  VISIT: "Event",
  FOLLOW_UP: "Relance",
  OTHER: "Autre",
  WHATSAPP: "WhatsApp",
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

/** Pastille teintée (bg + text) ; `dot` : la même couleur en ton moyen, pour les petits repères (points, barres). */
export const companyRelevanceColors: Record<CompanyRelevance, { bg: string; text: string; dot: string }> = {
  EXTREMELY: { bg: "bg-emerald-100", text: "text-emerald-900", dot: "bg-emerald-500" },
  VERY: { bg: "bg-lime-100", text: "text-lime-900", dot: "bg-lime-500" },
  MEDIUM: { bg: "bg-amber-100", text: "text-amber-900", dot: "bg-amber-500" },
  LOW: { bg: "bg-red-100", text: "text-red-900", dot: "bg-red-500" },
};

/** Pas encore de critère de pertinence défini. */
export const RELEVANCE_UNSET = { label: "Non classifié", bg: "bg-slate-200", text: "text-slate-800", dot: "bg-slate-400" };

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

export const leadSourceLabels: Record<LeadSource, string> = {
  MANUAL: "Saisie manuelle",
  IMPORT: "Import",
  LINKEDIN: "LinkedIn",
  WEBSITE: "Site web",
  REFERRAL: "Recommandation",
  EVENT: "Salon / événement",
  OTHER: "Autre",
};
export const leadSourceOrder: LeadSource[] = ["MANUAL", "IMPORT", "LINKEDIN", "WEBSITE", "REFERRAL", "EVENT", "OTHER"];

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

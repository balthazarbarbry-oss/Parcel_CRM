import type { CalendarEntryType } from "@/generated/prisma";

/**
 * Agenda : sept catégories en trois groupes (Clients, Admin, Perso), chacune avec sa couleur (réglable pour toute l'équipe depuis la
 * légende de l'agenda). Un événement peut aussi avoir sa propre couleur, choisie à la création ou en le modifiant. La démo et l'Event se
 * reconnaissent à leur type ; les autres sont des rendez-vous « autre » avec leur catégorie.
 */
export const AGENDA_CATEGORIES = ["DEMO", "CLIENT", "EVENT", "EXPERT", "SPORT", "TRAJET", "PERSO"] as const;
export type AgendaCategory = (typeof AGENDA_CATEGORIES)[number];

export const AGENDA_CATEGORY_LABELS: Record<AgendaCategory, string> = {
  DEMO: "Call de démo",
  CLIENT: "Suivi de client",
  EVENT: "Événement",
  EXPERT: "Call Expert",
  SPORT: "Sport",
  TRAJET: "Trajet",
  PERSO: "Perso",
};

/** Les groupes de la création d'événement et de la légende. */
export const AGENDA_GROUPS: { label: string; categories: AgendaCategory[] }[] = [
  { label: "Clients", categories: ["DEMO", "CLIENT"] },
  { label: "Admin", categories: ["EVENT", "EXPERT"] },
  { label: "Perso", categories: ["SPORT", "TRAJET", "PERSO"] },
];
/** Nom d'une catégorie dans son groupe : « Perso » y devient « Autre » (les autres rendez-vous perso). */
export const groupLabel = (c: AgendaCategory) => (c === "PERSO" ? "Autre" : AGENDA_CATEGORY_LABELS[c]);

/** Teintes proposées (le orange reste celui de la braise, le gris celui de « Autre »). */
export const HUES = ["emerald", "teal", "cyan", "sky", "blue", "indigo", "violet", "fuchsia", "pink", "rose", "amber", "lime"] as const;
export type Hue = (typeof HUES)[number];

export const DEFAULT_AGENDA_COLORS: Record<AgendaCategory, Hue> = { DEMO: "emerald", CLIENT: "indigo", EVENT: "fuchsia", EXPERT: "rose", SPORT: "lime", TRAJET: "amber", PERSO: "cyan" };

export const isHue = (v: unknown): v is Hue => HUES.includes(v as Hue);
export const isAgendaCategory = (v: unknown): v is AgendaCategory => AGENDA_CATEGORIES.includes(v as AgendaCategory);
/** Catégories rangées dans la colonne `category` (les rendez-vous « autre ») ; démo et Event viennent du type. */
export const OTHER_CATEGORIES = ["CLIENT", "EXPERT", "SPORT", "TRAJET", "PERSO"] as const;

export function categoryOf(e: { type: CalendarEntryType | null; category?: string | null }): AgendaCategory | null {
  if (e.type === "DEMO") return "DEMO";
  if (e.type === "VISIT") return "EVENT";
  return e.type === "OTHER" && (OTHER_CATEGORIES as readonly string[]).includes(e.category ?? "") ? (e.category as AgendaCategory) : null;
}

/** Couleurs des catégories enregistrées (réglage d'équipe) : une valeur inconnue reprend la couleur par défaut. */
export function parseAgendaColors(raw: string | null | undefined): Record<AgendaCategory, Hue> {
  let saved: Record<string, unknown> = {};
  try {
    saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {}
  return Object.fromEntries(AGENDA_CATEGORIES.map((c) => [c, isHue(saved[c]) ? saved[c] : DEFAULT_AGENDA_COLORS[c]])) as Record<AgendaCategory, Hue>;
}

/**
 * Affichage d'un événement Google dans l'agenda du CRM (rien n'est écrit dans Google) : sa catégorie et sa couleur valent pour toute la
 * série (un événement qui se répète garde sa couleur chaque semaine) ; « fait » (barré) ne vaut que pour l'occurrence cochée.
 */
export type GoogleLook = { category: AgendaCategory | null; hue: Hue | null; done: string[] };
/** Série d'un événement Google : une occurrence d'un événement périodique a l'identifiant de la série suivi de « _date ». */
export const googleSeries = (eventId: string) => eventId.split("_")[0];
export const GOOGLE_LOOK_PREFIX = "gcal-look:";
export function parseGoogleLook(raw: string | null | undefined): GoogleLook {
  let v: Record<string, unknown> = {};
  try {
    v = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {}
  return {
    category: isAgendaCategory(v.category) ? v.category : null,
    hue: isHue(v.hue) ? v.hue : null,
    done: Array.isArray(v.done) ? v.done.filter((d): d is string => typeof d === "string") : [],
  };
}

/** Couleur affichée d'un événement : la sienne, sinon celle de sa catégorie ; vide pour « Autre » (gris). */
export function hueOf(e: { type: CalendarEntryType | null; category?: string | null; color?: string | null }, colors: Record<AgendaCategory, Hue>): Hue | null {
  if (isHue(e.color)) return e.color;
  const c = categoryOf(e);
  return c ? colors[c] : null;
}

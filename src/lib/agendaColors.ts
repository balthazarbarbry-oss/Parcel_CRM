import type { CalendarEntryType } from "@/generated/prisma";

/**
 * Agenda : cinq catégories, chacune avec sa couleur (réglable pour toute l'équipe depuis la légende de l'agenda). Un événement peut aussi
 * avoir sa propre couleur, choisie à la création ou en le modifiant. La démo et l'Event se reconnaissent à leur type ; les trois autres sont
 * des rendez-vous « autre » avec leur catégorie.
 */
export const AGENDA_CATEGORIES = ["DEMO", "EVENT", "CLIENT", "PERSO", "SPORT"] as const;
export type AgendaCategory = (typeof AGENDA_CATEGORIES)[number];

export const AGENDA_CATEGORY_LABELS: Record<AgendaCategory, string> = {
  DEMO: "Call de démo",
  EVENT: "Événement",
  CLIENT: "Suivi de client",
  PERSO: "Perso",
  SPORT: "Sport",
};

/** Teintes proposées (le orange reste celui de la braise, le gris celui de « Autre »). */
export const HUES = ["emerald", "teal", "cyan", "sky", "blue", "indigo", "violet", "fuchsia", "pink", "rose", "amber", "lime"] as const;
export type Hue = (typeof HUES)[number];

export const DEFAULT_AGENDA_COLORS: Record<AgendaCategory, Hue> = { DEMO: "emerald", EVENT: "fuchsia", CLIENT: "indigo", PERSO: "cyan", SPORT: "lime" };

export const isHue = (v: unknown): v is Hue => HUES.includes(v as Hue);
export const isAgendaCategory = (v: unknown): v is AgendaCategory => AGENDA_CATEGORIES.includes(v as AgendaCategory);
/** Catégories rangées dans la colonne `category` (les rendez-vous « autre ») ; démo et Event viennent du type. */
export const OTHER_CATEGORIES = ["CLIENT", "PERSO", "SPORT"] as const;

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

/** Couleur affichée d'un événement : la sienne, sinon celle de sa catégorie ; vide pour « Autre » (gris). */
export function hueOf(e: { type: CalendarEntryType | null; category?: string | null; color?: string | null }, colors: Record<AgendaCategory, Hue>): Hue | null {
  if (isHue(e.color)) return e.color;
  const c = categoryOf(e);
  return c ? colors[c] : null;
}

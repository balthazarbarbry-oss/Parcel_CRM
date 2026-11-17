import type { AgendaEvent } from "@/lib/agendaData";
import type { Hue } from "@/lib/agendaColors";

/** Couleurs de l'agenda : une teinte par sorte d'événement, la même dans les vues Jour, Semaine, Mois, la légende et la fiche. */
export type Tone = { card: string; dot: string; chip: string; label: string };

const TONES = {
  DEMO: { card: "border-emerald-500 bg-emerald-50 text-emerald-950 hover:bg-emerald-100", dot: "bg-emerald-500", chip: "bg-emerald-100 text-emerald-900", label: "Démo" },
  VISIT: { card: "border-fuchsia-500 bg-fuchsia-50 text-fuchsia-950 hover:bg-fuchsia-100", dot: "bg-fuchsia-500", chip: "bg-fuchsia-100 text-fuchsia-900", label: "Event" },
  OTHER: { card: "border-slate-400 bg-slate-50 text-slate-800 hover:bg-slate-100", dot: "bg-slate-400", chip: "bg-slate-100 text-slate-800", label: "Autre rendez-vous" },
  callback: { card: "border-amber-500 bg-amber-50 text-amber-950 hover:bg-amber-100", dot: "bg-amber-500", chip: "bg-amber-100 text-amber-900", label: "Appel de Suivi" },
  external: { card: "border-slate-400 bg-slate-100 text-slate-700 hover:bg-slate-200", dot: "bg-slate-400", chip: "bg-slate-200 text-slate-700", label: "Google Agenda" },
} satisfies Record<string, Tone>;

/** Sessions de prospection posées dans l'agenda : la couleur de leur canal (comme les sessions d'Aujourd'hui et de Prospecter). */
const SESSION_CARD: Record<string, Tone> = {
  CALL: { card: "border-violet-500 bg-violet-50 text-violet-950 hover:bg-violet-100", dot: "bg-violet-500", chip: "bg-violet-100 text-violet-900", label: "Session de prospection" },
  EMAIL: { card: "border-rose-500 bg-rose-50 text-rose-950 hover:bg-rose-100", dot: "bg-rose-500", chip: "bg-rose-100 text-rose-900", label: "Session mailing" },
  LINKEDIN: { card: "border-sky-600 bg-sky-50 text-sky-950 hover:bg-sky-100", dot: "bg-sky-600", chip: "bg-sky-100 text-sky-900", label: "Session LinkedIn" },
  WHATSAPP: { card: "border-green-600 bg-green-50 text-green-950 hover:bg-green-100", dot: "bg-green-600", chip: "bg-green-100 text-green-900", label: "Session WhatsApp" },
};

/**
 * Événements Google Agenda : la couleur de l'agenda de leur personne (comme dans Google, chaque agenda a la sienne), dans l'ordre des
 * comptes. Teintes à part de celles des sortes d'événements du CRM (démo verte, event fuchsia…) pour ne pas les confondre.
 */
const GOOGLE_TONES: Tone[] = [
  { card: "border-blue-500 bg-blue-50 text-blue-950 hover:bg-blue-100", dot: "bg-blue-600", chip: "bg-blue-100 text-blue-900", label: "Google Agenda" },
  { card: "border-teal-500 bg-teal-50 text-teal-950 hover:bg-teal-100", dot: "bg-teal-600", chip: "bg-teal-100 text-teal-900", label: "Google Agenda" },
  { card: "border-pink-500 bg-pink-50 text-pink-950 hover:bg-pink-100", dot: "bg-pink-500", chip: "bg-pink-100 text-pink-900", label: "Google Agenda" },
  { card: "border-yellow-500 bg-yellow-50 text-yellow-950 hover:bg-yellow-100", dot: "bg-yellow-500", chip: "bg-yellow-100 text-yellow-900", label: "Google Agenda" },
  { card: "border-cyan-500 bg-cyan-50 text-cyan-950 hover:bg-cyan-100", dot: "bg-cyan-600", chip: "bg-cyan-100 text-cyan-900", label: "Google Agenda" },
  { card: "border-lime-500 bg-lime-50 text-lime-950 hover:bg-lime-100", dot: "bg-lime-600", chip: "bg-lime-100 text-lime-900", label: "Google Agenda" },
  { card: "border-red-500 bg-red-50 text-red-950 hover:bg-red-100", dot: "bg-red-500", chip: "bg-red-100 text-red-900", label: "Google Agenda" },
  { card: "border-stone-500 bg-stone-100 text-stone-900 hover:bg-stone-200", dot: "bg-stone-500", chip: "bg-stone-200 text-stone-800", label: "Google Agenda" },
];
/** Couleur de l'agenda d'une personne (n° dans l'ordre des comptes) ; inconnue : gris. */
export const googleTone = (slot: number | null | undefined) => (slot != null && slot >= 0 ? GOOGLE_TONES[slot % GOOGLE_TONES.length] : TONES.external);

/** Légende, en plus des cinq catégories (réglables) : ce qui garde une couleur fixe. */
export const LEGEND: Tone[] = [
  SESSION_CARD.CALL,
  TONES.callback,
  { ...TONES.external, dot: "bg-gradient-to-br from-blue-600 via-teal-600 to-pink-500", label: "Google Agenda (couleur de chaque agenda)" },
  TONES.OTHER,
];

/** Couleurs des catégories de l'agenda et des événements colorés à la main (classes complètes : Tailwind ne devine pas les noms construits). */
export const HUE_TONES: Record<Hue, Tone> = {
  emerald: { card: "border-emerald-500 bg-emerald-50 text-emerald-950 hover:bg-emerald-100", dot: "bg-emerald-500", chip: "bg-emerald-100 text-emerald-900", label: "" },
  teal: { card: "border-teal-500 bg-teal-50 text-teal-950 hover:bg-teal-100", dot: "bg-teal-500", chip: "bg-teal-100 text-teal-900", label: "" },
  cyan: { card: "border-cyan-500 bg-cyan-50 text-cyan-950 hover:bg-cyan-100", dot: "bg-cyan-500", chip: "bg-cyan-100 text-cyan-900", label: "" },
  sky: { card: "border-sky-500 bg-sky-50 text-sky-950 hover:bg-sky-100", dot: "bg-sky-500", chip: "bg-sky-100 text-sky-900", label: "" },
  blue: { card: "border-blue-500 bg-blue-50 text-blue-950 hover:bg-blue-100", dot: "bg-blue-500", chip: "bg-blue-100 text-blue-900", label: "" },
  indigo: { card: "border-indigo-500 bg-indigo-50 text-indigo-950 hover:bg-indigo-100", dot: "bg-indigo-500", chip: "bg-indigo-100 text-indigo-900", label: "" },
  violet: { card: "border-violet-500 bg-violet-50 text-violet-950 hover:bg-violet-100", dot: "bg-violet-500", chip: "bg-violet-100 text-violet-900", label: "" },
  fuchsia: { card: "border-fuchsia-500 bg-fuchsia-50 text-fuchsia-950 hover:bg-fuchsia-100", dot: "bg-fuchsia-500", chip: "bg-fuchsia-100 text-fuchsia-900", label: "" },
  pink: { card: "border-pink-500 bg-pink-50 text-pink-950 hover:bg-pink-100", dot: "bg-pink-500", chip: "bg-pink-100 text-pink-900", label: "" },
  rose: { card: "border-rose-500 bg-rose-50 text-rose-950 hover:bg-rose-100", dot: "bg-rose-500", chip: "bg-rose-100 text-rose-900", label: "" },
  amber: { card: "border-amber-500 bg-amber-50 text-amber-950 hover:bg-amber-100", dot: "bg-amber-500", chip: "bg-amber-100 text-amber-900", label: "" },
  lime: { card: "border-lime-500 bg-lime-50 text-lime-950 hover:bg-lime-100", dot: "bg-lime-500", chip: "bg-lime-100 text-lime-900", label: "" },
};
/** Pastille pleine d'une teinte (bouton de catégorie choisi, nuancier). */
export const HUE_SOLID: Record<Hue, string> = {
  emerald: "bg-emerald-600 text-white ring-emerald-600",
  teal: "bg-teal-600 text-white ring-teal-600",
  cyan: "bg-cyan-600 text-white ring-cyan-600",
  sky: "bg-sky-600 text-white ring-sky-600",
  blue: "bg-blue-600 text-white ring-blue-600",
  indigo: "bg-indigo-600 text-white ring-indigo-600",
  violet: "bg-violet-600 text-white ring-violet-600",
  fuchsia: "bg-fuchsia-600 text-white ring-fuchsia-600",
  pink: "bg-pink-600 text-white ring-pink-600",
  rose: "bg-rose-600 text-white ring-rose-600",
  amber: "bg-amber-500 text-white ring-amber-500",
  lime: "bg-lime-600 text-white ring-lime-600",
};

export function toneOf(e: Pick<AgendaEvent, "kind" | "type"> & { session?: string | null; slot?: number | null; hue?: Hue | null }): Tone {
  if (e.session && SESSION_CARD[e.session]) return SESSION_CARD[e.session];
  // Événement Google : la couleur choisie dans le CRM (ou celle de sa catégorie), sinon celle de l'agenda de sa personne.
  if (e.kind === "external") return e.hue ? HUE_TONES[e.hue] : googleTone(e.slot);
  if (e.kind === "callback") return TONES.callback;
  if (e.hue) return HUE_TONES[e.hue];
  if (e.type === "DEMO") return TONES.DEMO;
  if (e.type === "VISIT") return TONES.VISIT;
  return TONES.OTHER;
}

export const BLOCK_TONE: Record<string, { cls: string; btn: string; label: string }> = {
  CALL: { cls: "border-violet-300 bg-violet-50/70 text-violet-900", btn: "bg-violet-600 hover:bg-violet-700", label: "Session d'appels" },
  EMAIL: { cls: "border-rose-300 bg-rose-50/70 text-rose-900", btn: "bg-rose-600 hover:bg-rose-700", label: "Session de mails" },
  LINKEDIN: { cls: "border-sky-300 bg-sky-50/70 text-sky-900", btn: "bg-sky-600 hover:bg-sky-700", label: "Session LinkedIn" },
  WHATSAPP: { cls: "border-green-300 bg-green-50/70 text-green-900", btn: "bg-green-600 hover:bg-green-700", label: "Session WhatsApp" },
};

/** Couleur de chaque personne (pastille d'initiale, case de son agenda), dans l'ordre des comptes : celle de ses événements Google. */
export const PEOPLE_COLORS = GOOGLE_TONES.map((t) => t.dot);

export const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

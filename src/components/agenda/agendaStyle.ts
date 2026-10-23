import type { AgendaEvent } from "@/lib/agendaData";

/** Couleurs de l'agenda : une teinte par sorte d'événement, la même dans les vues Jour, Semaine, Mois, la légende et la fiche. */
export type Tone = { card: string; dot: string; chip: string; label: string };

const TONES = {
  DEMO: { card: "border-emerald-500 bg-emerald-50 text-emerald-950 hover:bg-emerald-100", dot: "bg-emerald-500", chip: "bg-emerald-100 text-emerald-900", label: "Démo" },
  VISIT: { card: "border-teal-500 bg-teal-50 text-teal-950 hover:bg-teal-100", dot: "bg-teal-500", chip: "bg-teal-100 text-teal-900", label: "Visite" },
  OTHER: { card: "border-indigo-500 bg-indigo-50 text-indigo-950 hover:bg-indigo-100", dot: "bg-indigo-500", chip: "bg-indigo-100 text-indigo-900", label: "Rendez-vous / tâche" },
  callback: { card: "border-amber-500 bg-amber-50 text-amber-950 hover:bg-amber-100", dot: "bg-amber-500", chip: "bg-amber-100 text-amber-900", label: "Rappel promis" },
  external: { card: "border-slate-400 bg-slate-100 text-slate-700 hover:bg-slate-200", dot: "bg-slate-400", chip: "bg-slate-200 text-slate-700", label: "Google Agenda" },
} satisfies Record<string, Tone>;

/** Sessions de prospection posées dans l'agenda : la couleur de leur canal (comme les sessions d'Aujourd'hui et de Prospecter). */
const SESSION_CARD: Record<string, Tone> = {
  CALL: { card: "border-violet-500 bg-violet-50 text-violet-950 hover:bg-violet-100", dot: "bg-violet-500", chip: "bg-violet-100 text-violet-900", label: "Session de prospection" },
  EMAIL: { card: "border-rose-500 bg-rose-50 text-rose-950 hover:bg-rose-100", dot: "bg-rose-500", chip: "bg-rose-100 text-rose-900", label: "Session mailing" },
  LINKEDIN: { card: "border-orange-500 bg-orange-50 text-orange-950 hover:bg-orange-100", dot: "bg-orange-500", chip: "bg-orange-100 text-orange-900", label: "Session LinkedIn" },
  WHATSAPP: { card: "border-green-600 bg-green-50 text-green-950 hover:bg-green-100", dot: "bg-green-600", chip: "bg-green-100 text-green-900", label: "Session WhatsApp" },
};

export const LEGEND: Tone[] = [TONES.DEMO, TONES.VISIT, TONES.OTHER, SESSION_CARD.CALL, TONES.callback, TONES.external];

export function toneOf(e: Pick<AgendaEvent, "kind" | "type"> & { session?: string | null }): Tone {
  if (e.session && SESSION_CARD[e.session]) return SESSION_CARD[e.session];
  if (e.kind === "external") return TONES.external;
  if (e.kind === "callback") return TONES.callback;
  if (e.type === "DEMO") return TONES.DEMO;
  if (e.type === "VISIT") return TONES.VISIT;
  return TONES.OTHER;
}

/** Sessions de prospection du jour (tâches sans heure) : mêmes couleurs que sur Aujourd'hui et Prospecter. */
export const SESSION_TONE: Record<string, { pill: string; bar: string; dot: string; canal: string; emoji: string }> = {
  call: { pill: "bg-violet-50 text-violet-900 ring-violet-200 hover:bg-violet-100", bar: "bg-violet-500", dot: "bg-violet-500", canal: "CALL", emoji: "📞" },
  mail: { pill: "bg-rose-50 text-rose-900 ring-rose-200 hover:bg-rose-100", bar: "bg-rose-500", dot: "bg-rose-500", canal: "EMAIL", emoji: "✉️" },
  linkedin: { pill: "bg-orange-50 text-orange-900 ring-orange-200 hover:bg-orange-100", bar: "bg-orange-500", dot: "bg-orange-500", canal: "LINKEDIN", emoji: "in" },
  whatsapp: { pill: "bg-green-50 text-green-900 ring-green-200 hover:bg-green-100", bar: "bg-green-600", dot: "bg-green-600", canal: "WHATSAPP", emoji: "🟢" },
};

export const BLOCK_TONE: Record<string, { cls: string; btn: string; label: string }> = {
  CALL: { cls: "border-violet-300 bg-violet-50/70 text-violet-900", btn: "bg-violet-600 hover:bg-violet-700", label: "Session d'appels" },
  EMAIL: { cls: "border-rose-300 bg-rose-50/70 text-rose-900", btn: "bg-rose-600 hover:bg-rose-700", label: "Session de mails" },
  LINKEDIN: { cls: "border-orange-300 bg-orange-50/70 text-orange-900", btn: "bg-orange-600 hover:bg-orange-700", label: "Session LinkedIn" },
  WHATSAPP: { cls: "border-green-300 bg-green-50/70 text-green-900", btn: "bg-green-600 hover:bg-green-700", label: "Session WhatsApp" },
};

/** Couleur de chaque personne (pastille d'initiale), dans l'ordre des comptes. */
export const PEOPLE_COLORS = ["bg-blue-600", "bg-emerald-600", "bg-rose-500", "bg-amber-500", "bg-violet-600", "bg-cyan-600", "bg-fuchsia-600", "bg-lime-600"];

export const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

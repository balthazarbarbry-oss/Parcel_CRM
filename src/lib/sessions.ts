import type { CalendarEntryType } from "@/generated/prisma";

export type SessionDef = {
  key: string;
  title: string;
  types: CalendarEntryType[];
  header: string;
  /** Carte sobre : filet et texte à la couleur du canal. */
  accent: string;
  minutesPerTask: number;
};

export const sessions: SessionDef[] = [
  { key: "mail", title: "Mail", types: ["EMAIL", "FOLLOW_UP"], header: "bg-red-500", accent: "border-l-red-500 [&_.ink]:text-red-700", minutesPerTask: 1 },
  { key: "call", title: "Cold call", types: ["CALL"], header: "bg-violet-500", accent: "border-l-violet-500 [&_.ink]:text-violet-700", minutesPerTask: 5 },
  { key: "linkedin", title: "LinkedIn", types: ["LINKEDIN"], header: "bg-sky-600", accent: "border-l-sky-600 [&_.ink]:text-sky-700", minutesPerTask: 1 },
  { key: "whatsapp", title: "WhatsApp", types: ["WHATSAPP"], header: "bg-green-600", accent: "border-l-green-600 [&_.ink]:text-green-700", minutesPerTask: 1 },
];

export function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

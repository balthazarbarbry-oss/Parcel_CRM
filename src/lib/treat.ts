import type { CalendarEntryType, PipelineStatus } from "@/generated/prisma";
import { isFollowStatus } from "@/lib/followUp";

/** Tâches qui se traitent dans le cockpit (un résultat à noter, avec son automatisation) ; les autres se cochent simplement « Fait ». */
export const COCKPIT_TYPES: CalendarEntryType[] = ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"];

export const channelOf = (type: CalendarEntryType): "CALL" | "EMAIL" | "LINKEDIN" | "WHATSAPP" =>
  type === "EMAIL" || type === "FOLLOW_UP" ? "EMAIL" : type === "LINKEDIN" ? "LINKEDIN" : type === "WHATSAPP" ? "WHATSAPP" : "CALL";

/**
 * Lien « Traiter » d'une tâche : le cockpit (Prospecter, ou Clients pour un client en suivi) ouvert sur cette tâche, avec les mêmes résultats
 * et la même automatisation partout. `null` pour une tâche qui se coche simplement.
 */
export function treatHref(entry: { id: string; type: CalendarEntryType; companyId: string | null; company?: { status?: PipelineStatus } | null }): string | null {
  if (!entry.companyId || !COCKPIT_TYPES.includes(entry.type)) return null;
  const base = entry.company?.status && isFollowStatus(entry.company.status) ? "/suivre" : "/prospecter";
  return `${base}?${new URLSearchParams({ canal: channelOf(entry.type), focus: entry.id, who: "all" }).toString()}`;
}

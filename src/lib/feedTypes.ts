import type { Change } from "@/lib/activity";

/** Types de l'historique (sans accès à la base : utilisables dans le navigateur). Voir lib/activityFeed. */
export type FeedCategory = "exchange" | "note" | "status" | "task" | "record";
export const FEED_CATEGORIES: { key: FeedCategory; label: string }[] = [
  { key: "exchange", label: "Échanges" },
  { key: "note", label: "Notes" },
  { key: "status", label: "Statuts" },
  { key: "task", label: "Tâches" },
  { key: "record", label: "Fiches & contacts" },
];

/** Canal d'un échange : donne sa couleur (rouge mail, bleu LinkedIn, violet appel, vert WhatsApp). */
export type FeedChannel = "mail" | "linkedin" | "call" | "whatsapp";

export type FeedItem = {
  id: string;
  at: string;
  category: FeedCategory;
  channel: FeedChannel | null;
  title: string;
  detail: string | null;
  changes: Change[] | null;
  deleted: boolean;
  who: { id: string | null; name: string; kind: "team" | "prospect" | "auto" };
  company: { id: string | null; name: string } | null;
  contactName: string | null;
  /** Entrée d'historique (supprimable depuis la fiche). */
  interactionId: string | null;
  entryId: string | null;
};

/**
 * Qui a fait une entrée d'historique : la personne de l'équipe (reconnue aussi à son nom quand l'identifiant manque : anciens mails automatiques,
 * adresses invalides), sinon le prospect (mail reçu, rendez-vous pris), sinon le CRM tout seul. `team` : nom affiché → identifiant.
 */
export function interactionWho(i: { author?: { id: string; displayName: string } | null; authorName: string | null }, team: Map<string, string>): FeedItem["who"] {
  if (i.author) return { id: i.author.id, name: i.author.displayName, kind: "team" };
  const id = i.authorName ? team.get(i.authorName) : undefined;
  if (i.authorName) return id ? { id, name: i.authorName, kind: "team" } : { id: null, name: i.authorName, kind: "prospect" };
  return { id: null, name: "CRM (automatique)", kind: "auto" };
}
export const whoLabel = (w: FeedItem["who"]) => (w.kind === "prospect" ? `${w.name} (prospect)` : w.name);

/** Ce qui compte comme une action : les échanges et les modifications de fiche (ni les notes, ni les statuts, ni les tâches). */
export const countsAsAction = (i: Pick<FeedItem, "category">) => i.category === "exchange" || i.category === "record";


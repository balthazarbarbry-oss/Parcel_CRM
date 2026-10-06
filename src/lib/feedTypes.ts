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

export type FeedItem = {
  id: string;
  at: string;
  category: FeedCategory;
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


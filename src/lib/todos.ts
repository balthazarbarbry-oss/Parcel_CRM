import type { TaskPriority } from "@/generated/prisma";
import type { Hue } from "@/lib/agendaColors";

/**
 * Liste « À faire » de Ma journée : quatre catégories, chacune avec sa couleur et ses types de tâches (choix rapide dans le formulaire).
 * Couleurs à part de celles des canaux (appel violet, mail rouge…) et des statuts : sarcelle, indigo, rose, gris.
 */
export const TODO_CATEGORIES = ["ADMIN", "PROSPECTION", "PRODUCT", "OTHER"] as const;
export type TodoCategory = (typeof TODO_CATEGORIES)[number];

/** Couleur d'un créneau de l'agenda réservé à une tâche : celle de sa catégorie (gris pour « Autre »). */
export const TODO_HUES: Partial<Record<string, Hue>> = { ADMIN: "teal", PROSPECTION: "indigo", PRODUCT: "pink" };

export const TODO_META: Record<TodoCategory, { label: string; dot: string; ring: string; chip: string; kinds: string[] }> = {
  ADMIN: {
    label: "Administratif",
    dot: "bg-teal-500",
    ring: "ring-teal-500",
    chip: "bg-teal-50 text-teal-800 ring-teal-200",
    kinds: ["Facture", "Paiement", "Contrat", "Devis", "Compta", "Juridique", "Banque", "RH", "Assurance", "Document"],
  },
  PROSPECTION: {
    label: "Prospection",
    dot: "bg-indigo-500",
    ring: "ring-indigo-500",
    chip: "bg-indigo-50 text-indigo-800 ring-indigo-200",
    kinds: ["Appel", "Mail", "Relance", "LinkedIn", "Préparer une démo", "Proposition", "Compte rendu", "Rendez-vous", "Trouver des contacts", "Recherche"],
  },
  PRODUCT: {
    label: "Produit",
    dot: "bg-pink-500",
    ring: "ring-pink-500",
    chip: "bg-pink-50 text-pink-800 ring-pink-200",
    kinds: ["Bug", "Fonctionnalité", "Retour client", "Test", "Design", "Intégration", "Mise en ligne", "Documentation", "Onboarding client"],
  },
  OTHER: {
    label: "Autre",
    dot: "bg-slate-400",
    ring: "ring-slate-400",
    chip: "bg-slate-100 text-slate-700 ring-slate-200",
    kinds: ["Réunion", "Idée", "Lecture", "Achat", "Déplacement", "Recrutement", "Perso"],
  },
};

export const isTodoCategory = (v: unknown): v is TodoCategory => TODO_CATEGORIES.includes(v as TodoCategory);

/** Tâche telle que la liste la reçoit (dates en texte : le jour aaaa-mm-jj, le reste en ISO). */
export type TodoItem = {
  id: string;
  title: string;
  notes: string | null;
  category: TodoCategory;
  kind: string | null;
  priority: TaskPriority;
  day: string;
  time: string | null;
  company: { id: string; name: string; status: string } | null;
  assigneeIds: string[];
  createdBy: string | null;
  createdAt: string;
  doneAt: string | null;
  doneBy: string | null;
};

export type TodoInput = {
  id?: string;
  title: string;
  notes: string;
  category: string;
  kind: string | null;
  priority: string;
  day: string;
  time: string | null;
  companyId: string | null;
  assigneeIds: string[];
};

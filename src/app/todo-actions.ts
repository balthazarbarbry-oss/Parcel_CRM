"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { isTodoCategory, type TodoInput } from "@/lib/todos";
import type { TaskPriority } from "@/generated/prisma";

type Result = { ok: true } | { ok: false; error: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const PRIORITIES: TaskPriority[] = ["NORMAL", "IMPORTANT", "URGENT"];

/** Liste « À faire » : réservée aux comptes administrateurs (Ma journée d'un profil restreint ne l'affiche pas). */
async function me() {
  const user = await currentUser();
  if (!user || user.role === "RESTRICTED") throw new Error("Action réservée aux comptes administrateurs");
  return user;
}

/** Nouvelle tâche, ou tâche modifiée depuis son panneau. Au moins une personne ; une entreprise ou une personne inconnue est ignorée. */
export async function saveTodo(input: TodoInput): Promise<Result> {
  const user = await me();
  const title = input.title.trim().slice(0, 200);
  if (!title) return { ok: false, error: "Donne un titre à la tâche." };
  if (!DAY.test(input.day)) return { ok: false, error: "Choisis un jour." };
  const time = input.time && TIME.test(input.time) ? input.time : null;
  const people = await prisma.user.findMany({ where: { id: { in: input.assigneeIds } }, select: { id: true } });
  if (!people.length) return { ok: false, error: "Choisis au moins une personne." };
  const company = input.companyId ? await prisma.company.findUnique({ where: { id: input.companyId }, select: { id: true } }) : null;
  const data = {
    title,
    notes: input.notes.trim().slice(0, 5000) || null,
    category: isTodoCategory(input.category) ? input.category : "OTHER",
    kind: input.kind?.trim().slice(0, 60) || null,
    priority: PRIORITIES.includes(input.priority as TaskPriority) ? (input.priority as TaskPriority) : "NORMAL",
    day: input.day,
    time,
    companyId: company?.id ?? null,
  };
  const assignees = people.map((p) => ({ id: p.id }));
  if (input.id) await prisma.todo.update({ where: { id: input.id }, data: { ...data, assignees: { set: assignees } } });
  else await prisma.todo.create({ data: { ...data, createdById: user.uid, assignees: { connect: assignees } } });
  revalidatePath("/");
  return { ok: true };
}

/** Cochée (faite, pour toutes les personnes de la tâche) ou décochée. */
export async function setTodoDone(id: string, done: boolean): Promise<Result> {
  const user = await me();
  await prisma.todo.update({ where: { id }, data: done ? { doneAt: new Date(), doneById: user.uid } : { doneAt: null, doneById: null } });
  revalidatePath("/");
  return { ok: true };
}

/** Reportée à un autre jour (« Demain »…). */
export async function moveTodo(id: string, day: string): Promise<Result> {
  await me();
  if (!DAY.test(day)) return { ok: false, error: "Jour invalide." };
  await prisma.todo.update({ where: { id }, data: { day } });
  revalidatePath("/");
  return { ok: true };
}

export async function deleteTodo(id: string): Promise<Result> {
  await me();
  await prisma.todo.delete({ where: { id } }).catch(() => null);
  revalidatePath("/");
  return { ok: true };
}

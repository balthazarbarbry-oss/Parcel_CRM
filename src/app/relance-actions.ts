"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";

type Result = { ok: true } | { ok: false; error: string };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function me() {
  const user = await currentUser();
  if (!user) throw new Error("Non connecté");
  return user;
}

/** Une relance n'est modifiable que par la personne qui l'a créée (ou un administrateur). */
async function mine(id: string) {
  const user = await me();
  const r = await prisma.relance.findUnique({ where: { id }, select: { createdById: true } });
  if (!r || (r.createdById !== user.uid && user.role === "RESTRICTED")) throw new Error("Relance introuvable");
  return user;
}

/** Nouvelle relance : une entreprise, une ou plusieurs de ses personnes, un jour. Les personnes d'une autre entreprise sont ignorées. */
export async function saveRelance(input: { companyId: string; contactIds: string[]; day: string; note: string }): Promise<Result> {
  const user = await me();
  if (!DAY.test(input.day)) return { ok: false, error: "Choisis un jour." };
  const contacts = await prisma.contact.findMany({ where: { companyId: input.companyId, id: { in: input.contactIds } }, select: { id: true } });
  if (!contacts.length) return { ok: false, error: "Choisis au moins une personne à relancer." };
  await prisma.relance.create({
    data: { companyId: input.companyId, day: input.day, note: input.note.trim().slice(0, 500) || null, createdById: user.uid, contacts: { connect: contacts } },
  });
  revalidatePath("/");
  return { ok: true };
}

export async function setRelanceDone(id: string, done: boolean): Promise<Result> {
  await mine(id);
  await prisma.relance.update({ where: { id }, data: { doneAt: done ? new Date() : null } });
  revalidatePath("/");
  return { ok: true };
}

export async function deleteRelance(id: string): Promise<Result> {
  await mine(id);
  await prisma.relance.delete({ where: { id } }).catch(() => null);
  revalidatePath("/");
  return { ok: true };
}

import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

/** Durée de conservation d'une fiche dans la corbeille. */
export const TRASH_DAYS = 30;

const DATES = new Set(["createdAt", "updatedAt", "firstContactDate", "date", "completedAt"]);

type Snapshot = {
  company: Prisma.CompanyUncheckedCreateInput;
  contacts: Prisma.ContactCreateManyInput[];
  interactions?: Prisma.InteractionCreateManyInput[];
  entries: Prisma.CalendarEntryCreateManyInput[];
  statusChanges: Prisma.StatusChangeCreateManyInput[];
};

const full = { contacts: true, interactions: true, calendarEntries: true, statusChanges: true } as const;

/** Met des fiches à la corbeille (instantané complet), puis les supprime. Renvoie l'identifiant de corbeille de chacune. */
export async function trashCompanies(ids: string[], deletedById: string | null): Promise<string[]> {
  const companies = await prisma.company.findMany({ where: { id: { in: ids } }, include: full });
  const trashIds: string[] = [];
  for (const { contacts, interactions, calendarEntries, statusChanges, ...company } of companies) {
    // Champ JSON vide : absent de l'instantané (Prisma refuse null pour un champ JSON à la restauration).
    const snapshot: Snapshot = { company: { ...company, pitch: company.pitch ?? undefined, painPoints: company.painPoints ?? undefined, clientPlan: company.clientPlan ?? undefined }, contacts, interactions, entries: calendarEntries, statusChanges };
    const [row] = await prisma.$transaction([
      prisma.deletedCompany.create({ data: { companyId: company.id, name: company.name, snapshot: JSON.parse(JSON.stringify(snapshot)), deletedById } }),
      prisma.company.delete({ where: { id: company.id } }),
    ]);
    trashIds.push(row.id);
  }
  return trashIds;
}

/** Remet une fiche en place depuis un instantané : même identifiant, contacts, historique, tâches (et leur chaînage) et statuts. */
export async function restoreSnapshot(raw: unknown) {
  const data = JSON.parse(typeof raw === "string" ? raw : JSON.stringify(raw), (k, v) => (DATES.has(k) && typeof v === "string" ? new Date(v) : v)) as Snapshot;
  if (data.company.pitch === null) delete data.company.pitch;
  const id = String(data.company.id ?? "");
  if (!id) throw new Error("Sauvegarde illisible");
  if (await prisma.company.findUnique({ where: { id }, select: { id: true } })) return id;
  // Le responsable ou le propriétaire d'une tâche a pu être supprimé entre-temps.
  const userIds = new Set((await prisma.user.findMany({ select: { id: true } })).map((u) => u.id));
  const known = (u: string | null | undefined) => (u && userIds.has(u) ? u : null);
  data.company.assignedToId = known(data.company.assignedToId);
  // Son groupe a pu être supprimé entre-temps : la fiche revient sans groupe.
  if (data.company.groupId && !(await prisma.company.findUnique({ where: { id: data.company.groupId }, select: { id: true } }))) data.company.groupId = null;
  const entryIds = new Set(data.entries.map((e) => e.id));
  await prisma.$transaction([
    prisma.company.create({ data: data.company }),
    prisma.contact.createMany({ data: data.contacts }),
    // Une note reste reliée à sa tâche si celle-ci revient avec la fiche (créées juste après : on relie en dernier).
    prisma.interaction.createMany({ data: (data.interactions ?? []).map((i) => ({ ...i, authorId: known(i.authorId), calendarEntryId: null })) }),
    prisma.calendarEntry.createMany({ data: data.entries.map((e) => ({ ...e, parentId: null, assignedTaskId: null, ownerId: known(e.ownerId) })) }),
    // Chaînage des relances : seulement vers une tâche remise en place avec la fiche.
    ...data.entries
      .filter((e) => e.parentId && entryIds.has(e.parentId))
      .map((e) => prisma.calendarEntry.update({ where: { id: e.id! }, data: { parentId: e.parentId } })),
    ...(data.interactions ?? [])
      .filter((i) => i.calendarEntryId && entryIds.has(i.calendarEntryId))
      .map((i) => prisma.interaction.update({ where: { id: i.id! }, data: { calendarEntryId: i.calendarEntryId } })),
    prisma.statusChange.createMany({ data: data.statusChanges.map((c) => ({ ...c, userId: known(c.userId) })) }),
  ]);
  return id;
}

/** Restaure une fiche de la corbeille et l'en retire. */
export async function restoreFromTrash(trashId: string) {
  const row = await prisma.deletedCompany.findUnique({ where: { id: trashId } });
  if (!row) throw new Error("Cette fiche n'est plus dans la corbeille");
  const id = await restoreSnapshot(row.snapshot);
  await prisma.deletedCompany.delete({ where: { id: trashId } });
  return id;
}

/** Vide la corbeille de ce qui a plus de 30 jours. */
export const purgeTrash = () => prisma.deletedCompany.deleteMany({ where: { deletedAt: { lt: new Date(Date.now() - TRASH_DAYS * 86_400_000) } } });

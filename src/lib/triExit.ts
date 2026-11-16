import { prisma, logActivity } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { ENOUGH_CONTACTS, NEVER_CONTACTED, base } from "@/lib/triQueue";
import { PROSPECTING_TYPES, fillRunningLanes, startSchema } from "@/lib/cycleEngine";

/** Prospect classé (hors « Peu ») jamais prospecté : aucune tâche de prospection prévue ni faite. */
const NEVER_STARTED: Prisma.CompanyWhereInput = {
  status: { in: ["TO_CONTACT", "TO_CALL"] },
  relevance: { in: ["EXTREMELY", "VERY", "MEDIUM"] },
  calendarEntries: { none: { type: { in: PROSPECTING_TYPES }, status: { in: ["PLANNED", "DONE"] } } },
};

/**
 * Fiche qui vient de quitter Tri › À contacter (« Terminé », ou 2 emails et 1 mobile trouvés) : notée arrivée (readyAt, liste « Nouvelles »)
 * et son cycle démarre aussitôt, sans attendre le plan du matin. Toujours dans « À contacter » : rien ne change.
 * Appelée à chaque contact ajouté ou complété (Tri, import).
 */
export async function leaveTri(companyId: string, ownerId: string) {
  const still = await prisma.$queryRawUnsafe<unknown[]>(`SELECT 1 FROM "Company" c WHERE c."id" = $1 AND ${base("contacts", "any")}`, companyId);
  if (still.length) return;
  await prisma.company.updateMany({ where: { AND: [{ id: companyId, readyAt: null }, NEVER_STARTED] }, data: { readyAt: new Date() } });
  await startReady({ id: companyId }, ownerId);
  // Fiche déjà en prospection : le contact qu'on vient d'ajouter ou de compléter démarre sa propre séquence aujourd'hui.
  await fillRunningLanes({ id: companyId }, ownerId);
}

/**
 * Fiches sorties du Tri dont le cycle n'a jamais démarré : J0 aujourd'hui sur chaque canal joignable.
 * Le surplus de la journée passe aux jours suivants au plan du matin (balanceDay). Renvoie le nombre de cycles démarrés.
 */
export async function startReady(where: Prisma.CompanyWhereInput, ownerId: string) {
  const ready = await prisma.company.findMany({ where: { AND: [where, { readyAt: { not: null } }, NEVER_STARTED] }, include: { contacts: true } });
  let started = 0;
  for (const c of ready) {
    const stages = await startSchema(c, { companyId: c.id, ownerId: c.assignedToId ?? ownerId, volet: "SALES" }, new Date());
    if (!stages.length) continue;
    started++;
    await logActivity({ kind: "company", action: "update", companyId: c.id, summary: "Sortie du Tri : cycle de prospection démarré (J0 aujourd'hui)" });
  }
  return started;
}

/**
 * Fiches sans Tier (CA non indiqué) qui ont assez de contacts (2 emails et 1 mobile, comme pour sortir de Tri › À contacter), classées et
 * jamais prospectées : notées arrivées (readyAt) pour que startReady démarre leur cycle, sans attendre qu'on leur trouve un CA.
 * Leurs contacts sont souvent arrivés hors Tri (import, extension LinkedIn). Renvoie le nombre de fiches notées.
 */
export async function markNoTierReady(where: Prisma.CompanyWhereInput) {
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT c."id" FROM "Company" c WHERE c."tier" IS NULL AND COALESCE(c."revenue", 0) <= 0 AND c."readyAt" IS NULL
       AND c."relevance" IN ('EXTREMELY', 'VERY', 'MEDIUM') AND ${NEVER_CONTACTED} AND ${ENOUGH_CONTACTS}`
  );
  if (!rows.length) return 0;
  const { count } = await prisma.company.updateMany({ where: { AND: [{ id: { in: rows.map((r) => r.id) } }, where, NEVER_STARTED] }, data: { readyAt: new Date() } });
  return count;
}

/** « Annuler » juste après « Terminé » : la fiche revient dans « À contacter », sans les étapes posées à sa sortie (rien n'a encore été fait). */
export async function backToTri(companyId: string) {
  const c = await prisma.company.findUnique({ where: { id: companyId }, select: { readyAt: true } });
  if (!c?.readyAt) return;
  if (await prisma.calendarEntry.count({ where: { companyId, type: { in: PROSPECTING_TYPES }, status: "DONE" } })) return;
  await prisma.calendarEntry.deleteMany({ where: { companyId, type: { in: PROSPECTING_TYPES }, status: "PLANNED", createdAt: { gte: c.readyAt } } });
  await prisma.company.update({ where: { id: companyId }, data: { readyAt: null, cycleStartedAt: null } });
}

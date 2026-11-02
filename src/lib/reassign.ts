import { endOfDay, subBusinessDays } from "date-fns";
import { logActivity, prisma } from "@/lib/prisma";

/**
 * Fiches de Vianney laissées sans contact : chaque jour, une fiche à contacter qu'il n'a pas contactée depuis 3 jours ouvrés passe à Balthazar,
 * avec ses tâches de prospection prévues (elle entre alors dans ses files). Reste chez Vianney une fiche qu'il a contactée depuis (appel, mail,
 * LinkedIn, WhatsApp, rendez-vous), qu'il a reçue dans sa file depuis moins de 3 jours ouvrés, ou dont l'étape suivante est prévue un jour
 * suivant (cycle qui attend son J+n). Les fiches plus avancées (en attente, démo, client) ne bougent jamais.
 */
export const IDLE_REASSIGN = { from: "vianney", to: "balthazar", days: 3 };
const PROSPECT_TYPES = ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] as const;

export async function reassignIdle(now = new Date()): Promise<number> {
  const [from, to] = await Promise.all(
    [IDLE_REASSIGN.from, IDLE_REASSIGN.to].map((name) => prisma.user.findUnique({ where: { name }, select: { id: true, displayName: true } }))
  );
  if (!from || !to) return 0;
  const since = subBusinessDays(now, IDLE_REASSIGN.days);
  const idle = await prisma.company.findMany({
    where: {
      assignedToId: from.id,
      status: { in: ["TO_CONTACT", "TO_CALL"] },
      // Contact de Vianney (ou action automatique, sans auteur) depuis : la fiche reste chez lui.
      interactions: {
        none: {
          date: { gte: since },
          AND: [{ OR: [{ authorId: from.id }, { authorId: null }] }, { OR: [{ type: { in: ["CALL", "EMAIL", "MEETING"] } }, { subject: { in: ["LinkedIn", "WhatsApp"] } }] }],
        },
      },
      calendarEntries: {
        none: {
          type: { in: [...PROSPECT_TYPES] },
          OR: [
            { status: "DONE", AND: [{ OR: [{ ownerId: from.id }, { ownerId: null }] }, { OR: [{ completedAt: { gte: since } }, { completedAt: null, date: { gte: since } }] }] },
            { status: "PLANNED", ownerId: from.id, OR: [{ createdAt: { gte: since } }, { date: { gt: endOfDay(now) } }] },
          ],
        },
      },
    },
    select: { id: true },
  });
  if (!idle.length) return 0;
  const ids = idle.map((c) => c.id);
  const moved = await prisma.company.updateMany({ where: { id: { in: ids }, assignedToId: from.id }, data: { assignedToId: to.id } });
  await prisma.calendarEntry.updateMany({
    where: { companyId: { in: ids }, status: "PLANNED", ownerId: from.id, type: { in: [...PROSPECT_TYPES] } },
    data: { ownerId: to.id },
  });
  await logActivity(
    ids.map((companyId) => ({
      kind: "company" as const,
      action: "update" as const,
      companyId,
      summary: `Fiche réattribuée à ${to.displayName} : aucun contact de ${from.displayName} depuis ${IDLE_REASSIGN.days} jours ouvrés`,
    }))
  );
  return moved.count;
}

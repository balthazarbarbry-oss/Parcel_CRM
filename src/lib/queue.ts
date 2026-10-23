import type { CalendarEntryType, Prisma } from "@/generated/prisma";
import { format } from "date-fns";
import { logActivity, prisma } from "@/lib/prisma";
import { calendarEntryTypeLabels } from "@/lib/labels";
import { queueWhere } from "@/lib/companyFilters";
import { mailRank } from "@/lib/mailKind";
import { pickForChannel } from "@/lib/contactPlan";
import type { Channel } from "@/lib/outcomes";
import { startSchema } from "@/lib/cycleEngine";
import { workday } from "@/lib/dates";

const QUEUE_TYPE: Record<Channel, CalendarEntryType> = { EMAIL: "EMAIL", LINKEDIN: "LINKEDIN", CALL: "CALL", WHATSAPP: "WHATSAPP" };

/**
 * Met en file les meilleurs prospects (pertinence puis score) d'un canal pour un utilisateur, à la date donnée. Renvoie le nombre ajouté.
 * `only` : conditions en plus (plateforme, pertinence choisies dans la session de prospection).
 */
export async function enqueueCandidates(channel: Channel, userId: string, count: number, date: Date, only: Prisma.CompanyWhereInput[] = []) {
  // LinkedIn et WhatsApp ne font pas entrer de nouveaux prospects (WhatsApp est l'étape J+1 du schéma des fiches A).
  if (count <= 0 || channel === "LINKEDIN" || channel === "WHATSAPP") return 0;
  date = workday(date); // jamais de prospection posée un samedi ou un dimanche
  const type = QUEUE_TYPE[channel];
  const where = only.length ? { AND: [queueWhere(channel, userId), ...only] } : queueWhere(channel, userId);
  // File de mails : on regarde plus large que le nombre demandé pour y choisir d'abord les adresses de personnes (prenom.nom@…) avant les boîtes
  // génériques (contact@, info@…) ; à égalité, l'ordre habituel (pertinence puis score) est conservé.
  const found = await prisma.company.findMany({
    where,
    orderBy: [{ relevance: { sort: "asc", nulls: "last" } }, { score: { sort: "desc", nulls: "last" } }, { name: "asc" }],
    take: channel === "EMAIL" ? Math.min(2000, count * 20) : count,
    include: { contacts: true },
  });
  const mailScore = (c: (typeof found)[number]) => {
    const to = pickForChannel(c.contacts, "EMAIL");
    return mailRank(to?.email ?? to?.email2, { contactName: to?.name, companyName: c.name });
  };
  const candidates = channel === "EMAIL" ? [...found].sort((a, b) => mailScore(b) - mailScore(a)).slice(0, count) : found;
  if (candidates.length) {
    const owner = await prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    await logActivity(
      candidates.map((c) => ({
        kind: "task" as const,
        action: "create" as const,
        companyId: c.id,
        summary: `Nouveau prospect mis dans la file ${calendarEntryTypeLabels[type]} de ${owner?.displayName ?? "quelqu'un"} pour le ${format(date, "dd/MM")}`,
      }))
    );
    // Départ du schéma (J0) : appel 1, LinkedIn 1 et mail 1 le même jour, sur chaque canal joignable de l'entreprise.
    for (const c of candidates) await startSchema(c, { companyId: c.id, ownerId: userId, volet: "SALES" }, date);
  }
  return candidates.length;
}


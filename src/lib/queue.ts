import type { CalendarEntryType, Prisma } from "@/generated/prisma";
import { format } from "date-fns";
import { logActivity, prisma } from "@/lib/prisma";
import { calendarEntryTypeLabels } from "@/lib/labels";
import { queueWhere } from "@/lib/companyFilters";
import { mailRank } from "@/lib/mailKind";
import { pickForChannel, sortContacts } from "@/lib/contactPlan";
import { LINKEDIN_REQUEST_NOTE, type Channel } from "@/lib/outcomes";
import { workday } from "@/lib/dates";

const QUEUE_TYPE: Record<Channel, CalendarEntryType> = { EMAIL: "EMAIL", LINKEDIN: "LINKEDIN", CALL: "CALL" };

/**
 * Met en file les meilleurs prospects (pertinence puis score) d'un canal pour un utilisateur, à la date donnée. Renvoie le nombre ajouté.
 * `only` : conditions en plus (plateforme, pertinence choisies dans la session de prospection).
 */
export async function enqueueCandidates(channel: Channel, userId: string, count: number, date: Date, only: Prisma.CompanyWhereInput[] = []) {
  // LinkedIn ne fait plus partie du cycle de vente : pas de nouveaux prospects posés tout seuls (toujours possible à la main).
  if (count <= 0 || channel === "LINKEDIN") return 0;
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
    const notes = type === "LINKEDIN" ? LINKEDIN_REQUEST_NOTE : null;
    await prisma.calendarEntry.createMany({
      data: candidates.map((c) => ({
        companyId: c.id,
        contactId: (pickForChannel(c.contacts, channel) ?? sortContacts(c.contacts).find((k) => !k.stoppedChannels.includes(channel)))?.id,
        type,
        date,
        ownerId: userId,
        notes,
        // Première étape du cycle : Cold call, ou Mail 1 pour une entreprise sans numéro.
        cycleStage: channel === "CALL" ? "COLD_CALL" : "MAIL_1",
      })),
    });
  }
  return candidates.length;
}


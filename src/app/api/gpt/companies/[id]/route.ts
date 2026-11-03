import { prisma } from "@/lib/prisma";
import { gptDenied, gptUser } from "@/lib/extensionAuth";
import { calendarEntryTypeLabels, interactionTypeLabels, pipelineStatusLabels, reachOf, statusKey, statusLabel } from "@/lib/labels";

export const dynamic = "force-dynamic";

/** ChatGPT : la fiche d'une entreprise (infos, contacts, 25 derniers échanges, actions prévues, historique des statuts). */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await gptUser(request))) return gptDenied();
  const { id } = await params;
  const c = await prisma.company.findUnique({
    where: { id },
    include: {
      assignedTo: { select: { displayName: true } },
      contacts: { orderBy: [{ isPrimary: "desc" }, { isDecisionMaker: "desc" }] },
      interactions: { orderBy: { date: "desc" }, take: 25, include: { contact: { select: { name: true } } } },
      calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 10, include: { contact: { select: { name: true } }, owner: { select: { displayName: true } } } },
      statusChanges: { orderBy: { createdAt: "desc" }, take: 10, include: { user: { select: { displayName: true } } } },
    },
  });
  if (!c) return Response.json({ error: "Entreprise introuvable" }, { status: 404 });
  return Response.json({
    id: c.id,
    name: c.name,
    url: `${new URL(request.url).origin}/companies/${c.id}`,
    status: statusLabel(statusKey(c, reachOf(c.contacts))),
    owner: c.assignedTo?.displayName ?? null,
    sector: c.sector,
    tier: c.tier,
    cms: c.cms,
    relevance: c.relevance,
    city: c.city,
    website: c.website,
    linkedin: c.linkedin,
    legalName: c.legalName,
    revenue: c.revenue,
    revenueYear: c.revenueYear,
    productCount: c.productCount,
    monthlyVisits: c.monthlyVisits,
    firstContactDate: c.firstContactDate,
    tags: c.tags,
    notes: c.notes,
    contacts: c.contacts.map((k) => ({
      name: k.name,
      role: k.role,
      email: k.email ?? k.email2,
      phone: k.phone ?? k.phone2,
      linkedin: k.linkedin,
      primary: k.isPrimary,
      decisionMaker: k.isDecisionMaker,
      stoppedChannels: k.stoppedChannels,
    })),
    history: c.interactions.map((i) => ({
      date: i.date,
      type: interactionTypeLabels[i.type],
      subject: i.subject,
      content: i.content.slice(0, 800),
      contact: i.contact?.name ?? null,
      author: i.authorName,
    })),
    planned: c.calendarEntries.map((e) => ({ date: e.date, type: calendarEntryTypeLabels[e.type], contact: e.contact?.name ?? null, owner: e.owner?.displayName ?? null, notes: e.notes })),
    statusChanges: c.statusChanges.map((s) => ({ date: s.createdAt, status: pipelineStatusLabels[s.status], by: s.user?.displayName ?? null })),
  });
}

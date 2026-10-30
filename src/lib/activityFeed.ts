import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { calendarEntryTypeLabels, interactionTypeLabels, pipelineStatusLabels } from "@/lib/labels";
import type { Change } from "@/lib/activity";
import type { FeedCategory, FeedChannel, FeedItem } from "@/lib/feedTypes";

/**
 * Historique complet, tout le monde confondu : échanges (appels, mails, rendez-vous, LinkedIn, WhatsApp…), notes, changements de statut,
 * tâches (créées, déplacées, réassignées, annulées, faites, supprimées) et modifications des fiches et des contacts (avant → après).
 * Quatre sources fusionnées par date : Interaction, StatusChange, Activity (journal automatique) et les tâches faites sans entrée
 * d'historique (cochées « Fait » dans l'agenda).
 */
export { FEED_CATEGORIES, type FeedCategory, type FeedChannel, type FeedItem } from "@/lib/feedTypes";

export type FeedFilters = {
  userId?: string | null;
  companyId?: string | null;
  q?: string | null;
  categories?: FeedCategory[];
  from?: Date | null;
  to?: Date | null;
  /** Inclure ce que le CRM a fait tout seul (préparation des journées, reports, synchro). */
  auto?: boolean;
  before?: Date | null;
  limit?: number;
};

const EXCHANGE_SUBJECTS = ["LinkedIn", "WhatsApp", "SMS"];

const dateFilter = (f: FeedFilters): Prisma.DateTimeFilter | undefined => {
  const d: Prisma.DateTimeFilter = {};
  if (f.from) d.gte = f.from;
  if (f.to) d.lte = f.to;
  if (f.before) d.lt = f.before;
  return Object.keys(d).length ? d : undefined;
};

export async function activityFeed(f: FeedFilters): Promise<{ items: FeedItem[]; next: string | null }> {
  const limit = Math.min(200, f.limit ?? 60);
  const take = limit + 1;
  const want = (c: FeedCategory) => !f.categories?.length || f.categories.includes(c);
  const date = dateFilter(f);
  const companyName = f.q?.trim() ? { contains: f.q.trim(), mode: "insensitive" as const } : undefined;
  const companyRel = companyName ? { company: { is: { name: companyName } } } : {};

  const interactionWhere: Prisma.InteractionWhereInput = {
    ...(date ? { date } : {}),
    ...(f.companyId ? { companyId: f.companyId } : {}),
    ...companyRel,
    ...(f.userId ? { authorId: f.userId } : {}),
  };
  // Échanges ou notes seulement : le partage se fait sur le type (et le canal noté dans l'objet pour LinkedIn, WhatsApp, SMS).
  const isExchange: Prisma.InteractionWhereInput = { OR: [{ type: { in: ["CALL", "EMAIL", "MEETING"] } }, { subject: { in: EXCHANGE_SUBJECTS } }] };
  const interactionKind: Prisma.InteractionWhereInput | null = want("exchange") && want("note") ? {} : want("exchange") ? isExchange : want("note") ? { NOT: isExchange } : null;

  const activityKinds = [...(want("task") ? ["task"] : []), ...(want("record") ? ["company", "contact", "history"] : [])];

  const [interactions, statuses, activities, doneTasks] = await Promise.all([
    interactionKind
      ? prisma.interaction.findMany({
          where: { AND: [interactionWhere, interactionKind] },
          orderBy: { date: "desc" },
          take,
          include: { company: { select: { id: true, name: true } }, contact: { select: { name: true } }, author: { select: { id: true, displayName: true } } },
        })
      : [],
    want("status")
      ? prisma.statusChange.findMany({
          where: {
            ...(date ? { createdAt: date } : {}),
            ...(f.companyId ? { companyId: f.companyId } : {}),
            ...companyRel,
            ...(f.userId ? { userId: f.userId } : f.auto === false ? { userId: { not: null } } : {}),
          },
          orderBy: { createdAt: "desc" },
          take,
          include: { company: { select: { id: true, name: true } }, user: { select: { id: true, displayName: true } } },
        })
      : [],
    activityKinds.length
      ? prisma.activity.findMany({
          where: {
            kind: { in: activityKinds },
            ...(date ? { at: date } : {}),
            ...(f.companyId ? { companyId: f.companyId } : {}),
            ...(companyName ? { companyName } : {}),
            ...(f.userId ? { userId: f.userId } : f.auto === false ? { userId: { not: null } } : {}),
          },
          orderBy: { at: "desc" },
          take,
          include: { user: { select: { id: true, displayName: true } } },
        })
      : [],
    want("task")
      ? prisma.calendarEntry.findMany({
          where: {
            status: "DONE",
            interactions: { none: {} },
            ...(date ? { completedAt: date } : { completedAt: { not: null } }),
            ...(f.companyId ? { companyId: f.companyId } : {}),
            ...companyRel,
            ...(f.userId ? { ownerId: f.userId } : {}),
          },
          orderBy: { completedAt: "desc" },
          take,
          include: { company: { select: { id: true, name: true } }, contact: { select: { name: true } }, owner: { select: { id: true, displayName: true } } },
        })
      : [],
  ]);

  const items: FeedItem[] = [
    ...interactions.map((i): FeedItem => {
      const exchange = ["CALL", "EMAIL", "MEETING"].includes(i.type) || EXCHANGE_SUBJECTS.includes(i.subject ?? "");
      const channel = EXCHANGE_SUBJECTS.includes(i.subject ?? "") ? i.subject! : interactionTypeLabels[i.type];
      const tone: FeedChannel | null = i.subject === "LinkedIn" ? "linkedin" : i.subject === "WhatsApp" ? "whatsapp" : i.type === "EMAIL" ? "mail" : i.type === "CALL" ? "call" : null;
      return {
        id: `i:${i.id}`,
        at: i.date.toISOString(),
        category: exchange ? "exchange" : "note",
        channel: tone,
        title: i.subject && !EXCHANGE_SUBJECTS.includes(i.subject) ? `${channel} · ${i.subject}` : channel,
        detail: i.content,
        changes: null,
        deleted: false,
        who: i.author ? { id: i.author.id, name: i.author.displayName, kind: "team" } : i.authorName ? { id: null, name: i.authorName, kind: "prospect" } : { id: null, name: "CRM (automatique)", kind: "auto" },
        company: { id: i.company.id, name: i.company.name },
        contactName: i.contact?.name ?? null,
        interactionId: i.id,
        entryId: i.calendarEntryId,
      };
    }),
    ...statuses.map(
      (s): FeedItem => ({
        id: `s:${s.id}`,
        at: s.createdAt.toISOString(),
        category: "status",
        channel: null,
        title: `Statut → ${pipelineStatusLabels[s.status]}`,
        detail: null,
        changes: null,
        deleted: false,
        who: s.user ? { id: s.user.id, name: s.user.displayName, kind: "team" } : { id: null, name: "CRM (automatique)", kind: "auto" },
        company: { id: s.company.id, name: s.company.name },
        contactName: null,
        interactionId: null,
        entryId: null,
      })
    ),
    ...activities.map(
      (a): FeedItem => ({
        id: `a:${a.id}`,
        at: a.at.toISOString(),
        category: a.kind === "task" ? "task" : "record",
        channel: null,
        title: a.summary,
        detail: null,
        changes: (a.changes as Change[] | null) ?? null,
        deleted: a.action === "delete",
        who: a.user ? { id: a.user.id, name: a.user.displayName, kind: "team" } : { id: null, name: "CRM (automatique)", kind: "auto" },
        company: a.companyName ? { id: a.companyId, name: a.companyName } : null,
        contactName: null,
        interactionId: null,
        entryId: a.entryId,
      })
    ),
    ...doneTasks.map(
      (t): FeedItem => ({
        id: `t:${t.id}`,
        at: (t.completedAt ?? t.date).toISOString(),
        category: "task",
        channel: null,
        title: `${calendarEntryTypeLabels[t.type]} fait${t.type === "FOLLOW_UP" ? "e" : ""}${t.title ? ` : ${t.title}` : ""}`,
        detail: t.notes,
        changes: null,
        deleted: false,
        who: t.owner ? { id: t.owner.id, name: t.owner.displayName, kind: "team" } : { id: null, name: "Quelqu'un de l'équipe", kind: "team" },
        company: t.company ? { id: t.company.id, name: t.company.name } : null,
        contactName: t.contact?.name ?? null,
        interactionId: null,
        entryId: t.id,
      })
    ),
  ]
    // Le CRM tout seul : masqué si demandé (les échanges restent : mails reçus, mails partis d'une séquence automatique).
    .filter((i) => f.auto !== false || i.who.kind !== "auto" || i.category === "exchange")
    .sort((a, b) => b.at.localeCompare(a.at));

  const more = interactions.length > limit || statuses.length > limit || activities.length > limit || doneTasks.length > limit || items.length > limit;
  const page = items.slice(0, limit);
  return { items: page, next: more && page.length ? page[page.length - 1].at : null };
}

/** Qui a fait quoi sur la période : seuls les échanges (par canal) et les modifications de fiche comptent, jamais les tâches, les notes ni les statuts. */
export async function teamSummary(from: Date, to: Date) {
  const range = { gte: from, lte: to };
  const exchanges = (where: Prisma.InteractionWhereInput) => prisma.interaction.groupBy({ by: ["authorId"], where: { date: range, authorId: { not: null }, ...where }, _count: true });
  const [users, mails, linkedin, calls, whatsapp, meetings, changes] = await Promise.all([
    prisma.user.findMany({ select: { id: true, displayName: true }, orderBy: { createdAt: "asc" } }),
    exchanges({ type: "EMAIL" }),
    exchanges({ subject: "LinkedIn" }),
    exchanges({ type: "CALL" }),
    exchanges({ subject: "WhatsApp" }),
    exchanges({ type: "MEETING" }),
    prisma.activity.groupBy({ by: ["userId"], where: { at: range, userId: { not: null }, kind: { in: ["company", "contact"] } }, _count: true }),
  ]);
  const count = (rows: { _count: number; [k: string]: unknown }[], key: string, id: string) => rows.find((r) => r[key] === id)?._count ?? 0;
  return users
    .map((u) => ({
      id: u.id,
      name: u.displayName,
      mails: count(mails, "authorId", u.id),
      linkedin: count(linkedin, "authorId", u.id),
      calls: count(calls, "authorId", u.id),
      whatsapp: count(whatsapp, "authorId", u.id),
      meetings: count(meetings, "authorId", u.id),
      changes: count(changes, "userId", u.id),
    }))
    .map((r) => ({ ...r, total: r.mails + r.linkedin + r.calls + r.whatsapp + r.meetings + r.changes }));
}

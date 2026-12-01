import { endOfDay, format, startOfDay, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { weekOf } from "@/lib/weekly";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { CHANNEL_LABELS, REFUSAL_REASONS, type Channel } from "@/lib/outcomes";
import { calendarEntryTypeLabels, pipelineStatusLabels, reachOf, statusKey, statusLabel } from "@/lib/labels";
import { isCycleStage, stageLabel } from "@/lib/salesCycle";
import { isMobileNumber } from "@/lib/contactPlan";
import { triOverview, triTotals } from "@/lib/triQueue";
import { CONTACTS_OK_PREFIX } from "@/lib/triQueueShared";
import type { PipelineStatus } from "@/generated/prisma";

/**
 * Compte rendu de la semaine (Pilotage › Semaine › Compte rendu), pour toute l'équipe (jamais par personne) :
 * - Tri : fiches classées, contacts trouvés, ce qui reste à trier et à compléter ;
 * - Prospection : volumes et réponses par canal, étapes du cycle, secteurs, objections, comparés à la semaine précédente ;
 * - Clients : avancées, calls de démo (faits, reportés), appels décrochés, tâches en retard.
 * Le rapport est une suite de blocs (chiffres, tableaux, listes) : la page et le PDF les affichent de la même façon.
 * S'y ajoutent ce qui est écrit à la main (notes par partie, liste d'améliorations), enregistré par semaine (Setting).
 */

export type Kpi = { label: string; value: number | string; /** Semaine précédente (évolution affichée). */ before?: number };
export type Block =
  | { kind: "kpis"; items: Kpi[] }
  | { kind: "table"; title: string; head: string[]; rows: (string | number)[][]; empty: string }
  | { kind: "bullets"; title: string; items: string[]; empty: string };
export type SectionId = "tri" | "prospection" | "clients";
export type Section = { id: SectionId; title: string; blocks: Block[] };
export type WeekReport = { start: Date; end: Date; sections: Section[]; /** Pistes d'amélioration déduites des chiffres. */ suggestions: string[] };

export type Improvement = { id: string; text: string; by: string; at: string };
export type ReportExtras = {
  notes: Partial<Record<SectionId | "general", string>>;
  improvements: Improvement[];
  sent?: { to: string; at: string; by: string };
};

export const REPORT_TO = "vianney@parcel-ia.com";
export const SECTION_TITLES: Record<SectionId | "general", string> = { tri: "Tri", prospection: "Prospection", clients: "Clients", general: "Notes générales" };
export const weekKey = (start: Date) => format(start, "yyyy-MM-dd");
const extrasKey = (start: Date) => `compte-rendu:${weekKey(start)}`;

export async function getExtras(start: Date): Promise<ReportExtras> {
  const row = await prisma.setting.findUnique({ where: { key: extrasKey(start) } });
  const v = row ? (JSON.parse(row.value) as Partial<ReportExtras>) : {};
  return { notes: v.notes ?? {}, improvements: v.improvements ?? [], sent: v.sent };
}

export async function updateExtras(start: Date, fn: (e: ReportExtras) => ReportExtras) {
  const value = JSON.stringify(fn(await getExtras(start)));
  await prisma.setting.upsert({ where: { key: extrasKey(start) }, create: { key: extrasKey(start), value }, update: { value } });
}

export const reportTitle = (start: Date, end: Date) => `Compte rendu de la semaine du ${format(start, "d MMMM", { locale: fr })} au ${format(end, "d MMMM yyyy", { locale: fr })}`;

// ---------- Outils ----------

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const rate = (a: number, b: number) => (b > 0 ? `${pct(a, b)} %` : "—");
/** Évolution en pourcentage, ou en points pour un taux. */
const trend = (now: number, before: number) => (before === 0 ? (now > 0 ? "nouveau" : "stable") : `${now >= before ? "+" : ""}${Math.round(((now - before) / before) * 100)} %`);
const points = (now: number, before: number) => `${now >= before ? "+" : ""}${now - before} pt${Math.abs(now - before) > 1 ? "s" : ""}`;
const day = (d: Date) => format(d, "EEE d MMM", { locale: fr });
const dayTime = (d: Date) => format(d, "EEE d MMM HH:mm", { locale: fr });
const count = <K extends string>(list: K[]) => list.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<K, number>());

const channelOf = (type: string): Channel | null =>
  type === "CALL" ? "CALL" : type === "EMAIL" || type === "FOLLOW_UP" ? "EMAIL" : type === "LINKEDIN" ? "LINKEDIN" : type === "WHATSAPP" ? "WHATSAPP" : null;
/** Appel où l'on a parlé à quelqu'un. */
const REACHED = new Set(["INTERESTED", "WANTS_MAIL", "CALLBACK", "TALKED", "NOT_INTERESTED", "CLIENT", "PAUSED"]);
const NO_ANSWER = new Set(["NO_ANSWER", "VOICEMAIL", "GATEKEEPER"]);
/** Message (LinkedIn, WhatsApp, mail noté) qui a reçu une réponse. */
const ANSWERED = new Set(["INTERESTED", "TALKED", "NOT_INTERESTED"]);
const isClient = (status: PipelineStatus) => FOLLOW_STATUSES.includes(status);

type Stats = { done: number; sent: number; reached: number; noAnswer: number; answered: number; interested: number; refused: number; invalid: number; pending: number };
const emptyStats = (): Stats => ({ done: 0, sent: 0, reached: 0, noAnswer: 0, answered: 0, interested: 0, refused: 0, invalid: 0, pending: 0 });
const CHANNELS: Channel[] = ["CALL", "EMAIL", "LINKEDIN", "WHATSAPP"];

// ---------- Rapport ----------

export async function buildWeekReport(anchor: Date): Promise<WeekReport> {
  const { start, end } = weekOf(anchor);
  const prevStart = subWeeks(start, 1);
  const inWeek = (d: Date) => d >= start && d <= end;
  const range = { gte: prevStart, lte: end };

  const [tasks, replies, statusChanges, relevanceLogs, contacts, contactLogs, pushed, deleted, registry, totals, overview, demoCalls, dateLogs, clientsNow, lateClientTasks] =
    await Promise.all([
      prisma.calendarEntry.findMany({
        where: { status: "DONE", completedAt: range, type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] }, companyId: { not: null } },
        select: { type: true, outcome: true, reason: true, cycleStage: true, completedAt: true, company: { select: { status: true, sector: true } } },
      }),
      prisma.interaction.findMany({ where: { subject: "Réponse reçue", date: range }, select: { date: true, company: { select: { status: true, sector: true } } } }),
      prisma.statusChange.findMany({ where: { createdAt: range }, orderBy: { createdAt: "asc" }, select: { companyId: true, status: true, createdAt: true, user: { select: { displayName: true } }, company: { select: { name: true, sector: true } } } }),
      prisma.activity.findMany({ where: { kind: "company", action: "update", at: range, summary: { contains: "Pertinence" } }, select: { at: true, companyId: true, changes: true } }),
      prisma.contact.findMany({ where: { createdAt: range }, select: { createdAt: true, email: true, email2: true, phone: true, phone2: true } }),
      // « Contact X modifié : Email, Téléphone… » (pas les arrêts de canal : « arrêté pour mails »).
      prisma.activity.findMany({ where: { kind: "contact", action: "update", at: range, summary: { contains: "modifié" }, OR: [{ summary: { contains: "mail" } }, { summary: { contains: "éléphone" } }] }, select: { at: true } }),
      prisma.setting.findMany({ where: { key: { startsWith: CONTACTS_OK_PREFIX } }, select: { value: true } }),
      prisma.activity.count({ where: { kind: "company", action: "delete", at: { gte: start, lte: end } } }),
      prisma.company.findMany({ where: { registryCheckedAt: { gte: start, lte: end } }, select: { siren: true } }),
      triTotals(),
      triOverview(),
      prisma.calendarEntry.findMany({ where: { type: "DEMO", date: range }, orderBy: { date: "asc" }, select: { date: true, status: true, company: { select: { name: true } } } }),
      // Calls de démo déplacés (journal des tâches : « Call de démo déplacé : … → … », ou date modifiée avec d'autres champs).
      prisma.activity.findMany({
        where: { kind: "task", action: "update", at: range, summary: { startsWith: calendarEntryTypeLabels.DEMO }, OR: [{ summary: { contains: "déplacé" } }, { summary: { contains: "Date" } }] },
        select: { at: true, companyName: true, changes: true },
      }),
      prisma.company.groupBy({ by: ["status"], where: { status: { in: FOLLOW_STATUSES } }, _count: true }),
      prisma.calendarEntry.findMany({
        where: { status: "PLANNED", date: { lt: startOfDay(new Date() < end ? new Date() : endOfDay(end)) }, company: { is: { status: { in: FOLLOW_STATUSES } } } },
        orderBy: { date: "asc" },
        take: 50,
        select: { date: true, type: true, company: { select: { name: true } } },
      }),
    ]);

  // ----- Tri -----
  type Change = { field: string; after: string | null };
  const sortedIn = (from: Date, to: Date) => {
    const latest = new Map<string, string>();
    for (const a of relevanceLogs) {
      const after = ((a.changes as Change[] | null) ?? []).find((c) => c.field === "Pertinence")?.after;
      if (a.companyId && after && a.at >= from && a.at <= to) latest.set(a.companyId, after);
    }
    return latest;
  };
  const sorted = sortedIn(start, end);
  const sortedBefore = sortedIn(prevStart, start).size;
  const sortedCompanies = sorted.size
    ? await prisma.company.findMany({ where: { id: { in: [...sorted.keys()] } }, select: { status: true, relevance: true, contacts: { select: { email: true, email2: true, phone: true, phone2: true, stoppedChannels: true } } } })
    : [];
  const byStatus = count(sortedCompanies.map((c) => statusLabel(statusKey(c, reachOf(c.contacts)))));
  const newContacts = contacts.filter((c) => inWeek(c.createdAt));
  const pushedThisWeek = pushed.filter((s) => {
    try {
      return inWeek(new Date((JSON.parse(s.value) as { at: string }).at));
    } catch {
      return false;
    }
  }).length;
  const toSort = totals.shopify + totals.presta + totals.autres;
  const tri: Section = {
    id: "tri",
    title: "Tri",
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Fiches classées", value: sorted.size, before: sortedBefore },
          { label: "Contacts ajoutés", value: newContacts.length, before: contacts.length - newContacts.length },
          { label: "Coordonnées complétées", value: contactLogs.filter((a) => inWeek(a.at)).length, before: contactLogs.filter((a) => !inWeek(a.at)).length },
          { label: "Poussées sans autre contact", value: pushedThisWeek },
        ],
      },
      {
        kind: "table",
        title: "Pertinence donnée cette semaine",
        head: ["Pertinence", "Fiches"],
        rows: [...count([...sorted.values()])].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v]),
        empty: "Aucune fiche classée cette semaine.",
      },
      {
        kind: "table",
        title: "Statut des fiches classées cette semaine",
        head: ["Statut", "Fiches"],
        rows: [...byStatus].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v]),
        empty: "Aucune fiche classée cette semaine.",
      },
      {
        kind: "bullets",
        title: "Contacts et fiches",
        items: [
          `${newContacts.length} contact(s) ajouté(s) : ${newContacts.filter((c) => c.email?.trim() || c.email2?.trim()).length} avec un email, ${newContacts.filter((c) => isMobileNumber(c.phone) || isMobileNumber(c.phone2)).length} avec un mobile 06/07.`,
          `Recherche Pappers / annuaire : ${registry.length} fiche(s) cherchée(s), ${registry.filter((r) => r.siren).length} trouvée(s), ${registry.filter((r) => !r.siren).length} à compléter à la main.`,
          `${deleted} fiche(s) supprimée(s) (site inexistant, doublons…).`,
        ],
        empty: "",
      },
      {
        kind: "bullets",
        title: "Ce qu'il reste",
        items: [
          `${toSort.toLocaleString("fr-FR")} fiche(s) à trier en pertinence (Shopify ${totals.shopify}, PrestaShop ${totals.presta}, autres ${totals.autres}).`,
          `${totals.contacts.toLocaleString("fr-FR")} fiche(s) « À contacter » à compléter : ${overview.email.toLocaleString("fr-FR")} sans assez d'emails, ${overview.phone.toLocaleString("fr-FR")} sans mobile.`,
          sorted.size > 0
            ? `À ce rythme (${sorted.size} par semaine), le tri est fini dans ${Math.ceil(toSort / sorted.size)} semaine(s).`
            : "Aucune fiche classée cette semaine : le tri n'avance pas.",
        ],
        empty: "",
      },
    ],
  };

  // ----- Prospection (toute l'équipe) -----
  const prospectTasks = tasks.filter((t) => !!t.cycleStage || !isClient(t.company!.status));
  const clientTasks = tasks.filter((t) => !t.cycleStage && isClient(t.company!.status));
  const statsOf = (list: typeof tasks, from: Date, to: Date, mailReplies: number) => {
    const out = Object.fromEntries(CHANNELS.map((c) => [c, emptyStats()])) as Record<Channel, Stats>;
    for (const t of list) {
      const ch = channelOf(t.type);
      if (!ch || t.completedAt! < from || t.completedAt! > to) continue;
      const s = out[ch];
      const o = t.outcome ?? "";
      s.done++;
      if (o === "SENT") s.sent++;
      if (ch === "CALL" && REACHED.has(o)) s.reached++;
      if (ch === "CALL" && NO_ANSWER.has(o)) s.noAnswer++;
      if (ch !== "CALL" && ch !== "EMAIL" && ANSWERED.has(o)) s.answered++;
      if (o === "INTERESTED") s.interested++;
      if (o === "NOT_INTERESTED") s.refused++;
      if (o === "BOUNCED" || o === "NOT_FOUND" || o === "WRONG_NUMBER") s.invalid++;
      if (o === "INVITE_SENT" || o === "PENDING_ACCEPT") s.pending++;
    }
    out.EMAIL.answered = mailReplies;
    return out;
  };
  const prospectReplies = replies.filter((r) => !isClient(r.company.status));
  const now = statsOf(prospectTasks, start, end, prospectReplies.filter((r) => inWeek(r.date)).length);
  const prev = statsOf(prospectTasks, prevStart, start, prospectReplies.filter((r) => !inWeek(r.date)).length);
  /** Actions faites : appels passés, mails / messages envoyés, invitations LinkedIn. */
  const actions = (s: Record<Channel, Stats>, c: Channel) => (c === "CALL" ? s.CALL.done : c === "LINKEDIN" ? s.LINKEDIN.sent + s.LINKEDIN.pending : s[c].sent);
  /** Réponses : appels décrochés, réponses aux mails et messages. */
  const answers = (s: Record<Channel, Stats>, c: Channel) => (c === "CALL" ? s.CALL.reached : s[c].answered);
  const total = (s: Record<Channel, Stats>, f: (s: Record<Channel, Stats>, c: Channel) => number) => CHANNELS.reduce((n, c) => n + f(s, c), 0);
  const demos = statusChanges.filter((s) => s.status === "DEMO_SCHEDULED");
  const demosNow = demos.filter((d) => inWeek(d.createdAt));
  const refusals = prospectTasks.filter((t) => t.outcome === "NOT_INTERESTED" && inWeek(t.completedAt!));
  const refusalCount = count(refusals.map((t) => REFUSAL_REASONS.find((r) => r.key === t.reason)?.label ?? "Autre"));
  const stages = count(prospectTasks.filter((t) => inWeek(t.completedAt!) && isCycleStage(t.cycleStage)).map((t) => t.cycleStage!));
  const stagesBefore = count(prospectTasks.filter((t) => !inWeek(t.completedAt!) && isCycleStage(t.cycleStage)).map((t) => t.cycleStage!));

  // Par secteur : actions faites, réponses (décrochés, réponses), démos.
  const sectors = new Map<string, { actions: number; answers: number; demos: number }>();
  const sector = (name: string | null | undefined) => {
    const k = name?.trim() || "Sans secteur";
    const s = sectors.get(k) ?? { actions: 0, answers: 0, demos: 0 };
    sectors.set(k, s);
    return s;
  };
  for (const t of prospectTasks) {
    if (!inWeek(t.completedAt!)) continue;
    const o = t.outcome ?? "";
    if (t.type === "CALL" || o === "SENT" || o === "INVITE_SENT" || o === "PENDING_ACCEPT") sector(t.company!.sector).actions++;
    if ((t.type === "CALL" && REACHED.has(o)) || (t.type !== "CALL" && ANSWERED.has(o))) sector(t.company!.sector).answers++;
  }
  for (const r of prospectReplies) if (inWeek(r.date)) sector(r.company.sector).answers++;
  for (const d of demosNow) sector(d.company.sector).demos++;
  const sectorRows = [...sectors].filter(([, s]) => s.actions > 0 || s.demos > 0).sort((a, b) => b[1].actions - a[1].actions).slice(0, 10);

  const nowActions = total(now, actions);
  const prevActions = total(prev, actions);
  const reachNow = pct(now.CALL.reached, now.CALL.done);
  const reachPrev = pct(prev.CALL.reached, prev.CALL.done);
  const replyNow = pct(now.EMAIL.answered, now.EMAIL.sent);
  const replyPrev = pct(prev.EMAIL.answered, prev.EMAIL.sent);
  const insights: string[] = [];
  insights.push(`${nowActions} action(s) de prospection (${trend(nowActions, prevActions)} par rapport à la semaine précédente), ${total(now, answers)} réponse(s) ou décroché(s), ${demosNow.length} démo(s) planifiée(s) (semaine précédente : ${demos.length - demosNow.length}).`);
  if (now.CALL.done) insights.push(`Appels : ${reachNow} % décrochés (${points(reachNow, reachPrev)}), ${now.CALL.interested} intéressé(s) sur ${now.CALL.done} appel(s).`);
  if (now.EMAIL.sent) insights.push(`Mails : ${replyNow} % de réponses (${points(replyNow, replyPrev)}), ${now.EMAIL.invalid} adresse(s) invalide(s) sur ${now.EMAIL.sent} envoi(s).`);
  const ranked = CHANNELS.filter((c) => actions(now, c) >= 5).sort((a, b) => answers(now, b) / actions(now, b) - answers(now, a) / actions(now, a));
  if (ranked.length > 1) insights.push(`Canal qui répond le mieux : ${CHANNEL_LABELS[ranked[0]]} (${rate(answers(now, ranked[0]), actions(now, ranked[0]))} de réponses), le moins : ${CHANNEL_LABELS[ranked[ranked.length - 1]]} (${rate(answers(now, ranked[ranked.length - 1]), actions(now, ranked[ranked.length - 1]))}).`);
  const bestSector = sectorRows.filter(([, s]) => s.actions >= 5).sort((a, b) => b[1].answers / b[1].actions - a[1].answers / a[1].actions)[0];
  if (bestSector) insights.push(`Secteur le plus réceptif : ${bestSector[0]} (${bestSector[1].answers} réponse(s) pour ${bestSector[1].actions} action(s), ${rate(bestSector[1].answers, bestSector[1].actions)}).`);
  const topRefusal = [...refusalCount].sort((a, b) => b[1] - a[1])[0];
  if (topRefusal) insights.push(`Objection n°1 : « ${topRefusal[0]} » (${topRefusal[1]} sur ${refusals.length} refus).`);

  const prospection: Section = {
    id: "prospection",
    title: "Prospection",
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Appels", value: now.CALL.done, before: prev.CALL.done },
          { label: "Décrochés", value: now.CALL.reached, before: prev.CALL.reached },
          { label: "Mails envoyés", value: now.EMAIL.sent, before: prev.EMAIL.sent },
          { label: "Réponses aux mails", value: now.EMAIL.answered, before: prev.EMAIL.answered },
          { label: "LinkedIn envoyés", value: actions(now, "LINKEDIN"), before: actions(prev, "LINKEDIN") },
          { label: "Réponses LinkedIn", value: now.LINKEDIN.answered, before: prev.LINKEDIN.answered },
          { label: "WhatsApp envoyés", value: now.WHATSAPP.sent, before: prev.WHATSAPP.sent },
          { label: "Réponses WhatsApp", value: now.WHATSAPP.answered, before: prev.WHATSAPP.answered },
          { label: "Démos planifiées", value: demosNow.length, before: demos.length - demosNow.length },
          { label: "Pas intéressés", value: refusals.length, before: prospectTasks.filter((t) => t.outcome === "NOT_INTERESTED" && !inWeek(t.completedAt!)).length },
        ],
      },
      { kind: "bullets", title: "À retenir", items: insights, empty: "Pas encore d'activité cette semaine." },
      {
        kind: "table",
        title: "Par canal",
        head: ["Canal", "Actions", "Réponses", "Taux", "Sans rép.", "Intéressés", "Refus", "Invalides", "Sem. préc."],
        rows: CHANNELS.map((c) => [
          CHANNEL_LABELS[c],
          actions(now, c),
          answers(now, c),
          rate(answers(now, c), actions(now, c)),
          c === "CALL" ? now.CALL.noAnswer : Math.max(0, actions(now, c) - answers(now, c)),
          now[c].interested,
          now[c].refused,
          now[c].invalid,
          `${actions(prev, c)} (${rate(answers(prev, c), actions(prev, c))})`,
        ]),
        empty: "",
      },
      {
        kind: "table",
        title: "Étapes du cycle",
        head: ["Étape", "Faites", "Sem. préc."],
        rows: [...new Set([...stages.keys(), ...stagesBefore.keys()])].map((k) => [stageLabel(k as never) ?? k, stages.get(k) ?? 0, stagesBefore.get(k) ?? 0]),
        empty: "Aucune étape du cycle faite cette semaine.",
      },
      {
        kind: "table",
        title: "Par secteur",
        head: ["Secteur", "Actions", "Réponses", "Taux", "Démos"],
        rows: sectorRows.map(([k, s]) => [k, s.actions, s.answers, rate(s.answers, s.actions), s.demos]),
        empty: "Aucune action par secteur cette semaine.",
      },
      {
        kind: "table",
        title: "Objections",
        head: ["Motif", "Refus", "Part"],
        rows: [...refusalCount].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v, rate(v, refusals.length)]),
        empty: "Aucun refus noté cette semaine.",
      },
    ],
  };

  // ----- Clients -----
  // Statut d'avant chaque changement : le changement précédent de la même fiche (tout l'historique), sinon inconnu.
  const movedIds = [...new Set(statusChanges.filter((s) => inWeek(s.createdAt)).map((s) => s.companyId))];
  const history = movedIds.length
    ? await prisma.statusChange.findMany({
        where: { companyId: { in: movedIds }, createdAt: { lte: end } },
        orderBy: { createdAt: "asc" },
        select: { companyId: true, status: true, createdAt: true, user: { select: { displayName: true } }, company: { select: { name: true, sector: true } } },
      })
    : [];
  const lastStatus = new Map<string, PipelineStatus>();
  const moves: { name: string; from: PipelineStatus | null; to: PipelineStatus; at: Date; by: string }[] = [];
  for (const s of history) {
    const from = lastStatus.get(s.companyId) ?? null;
    lastStatus.set(s.companyId, s.status);
    if (inWeek(s.createdAt) && (isClient(s.status) || (s.status === "LOST" && from && isClient(from)))) moves.push({ name: s.company.name, from, to: s.status, at: s.createdAt, by: s.user?.displayName ?? "CRM" });
  }
  const STEP = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT"];
  const forward = moves.filter((m) => STEP.includes(m.to) && (!m.from || !STEP.includes(m.from) || STEP.indexOf(m.to) > STEP.indexOf(m.from)));
  const setbacks = moves.filter((m) => m.to === "LOST" || m.to === "STANDBY" || m.to === "DORMANT");
  const moved = dateLogs
    .map((a) => ({ at: a.at, name: a.companyName ?? "—", change: ((a.changes as { field: string; before: string | null; after: string | null }[] | null) ?? []).find((c) => c.field === "Date") }))
    .filter((r) => r.change);
  const reschedules = moved.filter((r) => inWeek(r.at));
  const reschedulesBefore = moved.length - reschedules.length;
  const weekDemos = demoCalls.filter((d) => inWeek(d.date));
  const demoState = (d: (typeof demoCalls)[number]) => (d.status === "DONE" ? "Fait" : d.status === "CANCELLED" ? "Annulé" : d.date < new Date() ? "Pas encore noté fait" : "Prévu");
  const clientNow = statsOf(clientTasks, start, end, replies.filter((r) => isClient(r.company.status) && inWeek(r.date)).length);
  const clientPrev = statsOf(clientTasks, prevStart, start, replies.filter((r) => isClient(r.company.status) && !inWeek(r.date)).length);
  const stageCount = (s: PipelineStatus) => clientsNow.find((c) => c.status === s)?._count ?? 0;

  const clients: Section = {
    id: "clients",
    title: "Clients",
    blocks: [
      {
        kind: "kpis",
        items: [
          { label: "Avancées", value: forward.length, before: undefined },
          { label: "Calls de démo faits", value: weekDemos.filter((d) => d.status === "DONE").length, before: demoCalls.filter((d) => !inWeek(d.date) && d.status === "DONE").length },
          { label: "Calls de démo reportés", value: reschedules.length, before: reschedulesBefore },
          { label: "Appels clients décrochés", value: clientNow.CALL.reached, before: clientPrev.CALL.reached },
          { label: "Appels clients sans réponse", value: clientNow.CALL.noAnswer, before: clientPrev.CALL.noAnswer },
          { label: "Mails aux clients", value: clientNow.EMAIL.sent, before: clientPrev.EMAIL.sent },
          { label: "Réponses de clients", value: clientNow.EMAIL.answered, before: clientPrev.EMAIL.answered },
          { label: "Tâches clients en retard", value: lateClientTasks.length },
        ],
      },
      {
        kind: "table",
        title: "Grandes avancées",
        head: ["Entreprise", "Avant", "Après", "Le", "Par"],
        rows: forward.map((m) => [m.name, m.from ? pipelineStatusLabels[m.from] : "—", pipelineStatusLabels[m.to], day(m.at), m.by]),
        empty: "Aucune avancée client cette semaine.",
      },
      {
        kind: "table",
        title: "Calls de démo de la semaine",
        head: ["Entreprise", "Date", "État"],
        rows: weekDemos.map((d) => [d.company?.name ?? "—", dayTime(d.date), demoState(d)]),
        empty: "Aucun call de démo cette semaine.",
      },
      {
        kind: "table",
        title: "Calls reportés",
        head: ["Entreprise", "Prévu le", "Reporté au"],
        rows: reschedules.map((r) => [r.name, r.change!.before ?? "—", r.change!.after ?? "—"]),
        empty: "Aucun call reporté cette semaine.",
      },
      {
        kind: "table",
        title: "Reculs (perdus, à recontacter, en veille)",
        head: ["Entreprise", "Avant", "Après", "Le"],
        rows: setbacks.map((m) => [m.name, m.from ? pipelineStatusLabels[m.from] : "—", pipelineStatusLabels[m.to], day(m.at)]),
        empty: "Aucun client perdu, à recontacter ou en veille cette semaine.",
      },
      {
        kind: "table",
        title: "Clients par étape (aujourd'hui)",
        head: ["Étape", "Clients"],
        rows: FOLLOW_STATUSES.map((s) => [pipelineStatusLabels[s], stageCount(s)]),
        empty: "",
      },
      {
        kind: "table",
        title: "Tâches clients en retard",
        head: ["Entreprise", "Tâche", "Prévue le"],
        rows: lateClientTasks.slice(0, 15).map((t) => [t.company?.name ?? "—", t.type === "DEMO" ? "Call de démo" : (CHANNEL_LABELS[channelOf(t.type) ?? "CALL"] ?? t.type), day(t.date)]),
        empty: "Aucune tâche client en retard.",
      },
    ],
  };

  // ----- Pistes d'amélioration -----
  const suggestions: string[] = [];
  if (now.CALL.done >= 10 && reachNow < 15) suggestions.push(`Taux de décroché bas (${reachNow} %) : appeler à d'autres heures (11 h-12 h, 17 h-18 h30) et viser les mobiles.`);
  if (now.EMAIL.sent >= 20 && replyNow < 2) suggestions.push(`Peu de réponses aux mails (${replyNow} %) : retravailler l'objet et la première phrase du Mail 1.`);
  if (now.EMAIL.sent >= 10 && pct(now.EMAIL.invalid, now.EMAIL.sent) >= 5) suggestions.push(`${pct(now.EMAIL.invalid, now.EMAIL.sent)} % d'adresses invalides : vérifier les emails pendant le Tri.`);
  if (prevActions > 0 && nowActions < prevActions * 0.8) suggestions.push(`Volume de prospection en baisse (${trend(nowActions, prevActions)}) : bloquer des créneaux fixes dans l'agenda.`);
  if (topRefusal && refusals.length >= 3) suggestions.push(`Préparer la réponse à l'objection « ${topRefusal[0]} » (n°1 cette semaine).`);
  if (bestSector) suggestions.push(`Concentrer la semaine prochaine sur le secteur ${bestSector[0]}, le plus réceptif.`);
  if (reschedules.length >= 2) suggestions.push(`${reschedules.length} calls de démo reportés : confirmer chaque démo la veille (mail ou WhatsApp).`);
  if (lateClientTasks.length) suggestions.push(`Rattraper les ${lateClientTasks.length} tâche(s) clients en retard.`);
  if (sorted.size > 0 && toSort / sorted.size > 8) suggestions.push(`Tri : à ce rythme il faut ${Math.ceil(toSort / sorted.size)} semaines pour finir, prévoir un créneau de tri quotidien.`);
  if (totals.contacts > 0 && newContacts.length < 10) suggestions.push(`Seulement ${newContacts.length} contact(s) trouvé(s) : avancer sur « À contacter » (${totals.contacts} fiches à compléter).`);

  return { start, end, sections: [tri, prospection, clients], suggestions };
}

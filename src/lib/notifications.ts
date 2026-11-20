import { endOfDay, format, startOfDay } from "date-fns";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { entrySubject, statusName } from "@/lib/labels";
import { staleDaysOf, staleDeals, trialsToDecide } from "@/lib/staleDeals";
import { isOffDay } from "@/lib/dates";
import { leaveOn } from "@/lib/leaves";
import { MINUTES_PER_TASK } from "@/lib/agendaPlan";
import { FIXED_TIME_MS, REPLY_NOTE_PREFIX, isFixedTime } from "@/lib/outcomes";
import { treatHref } from "@/lib/treat";
import { ENTRY_IN_PIPELINE } from "@/lib/companyFilters";
import { dueByChannel, getCapacity, readDayPlan } from "@/lib/dayPlan";
import { unreadMessages } from "@/lib/messages";
import { REPLY_CATEGORIES, replyCategoryLabels, replyTone } from "@/lib/aiAssist";

/**
 * Notifications de la personne connectée (jamais celles des autres) : ce qui demande d'agir maintenant, et de quoi garder le rythme.
 * - urgent : apparaît à l'écran et en notification du navigateur (rappel promis, démo, réponse d'un prospect) ;
 * - les autres : dans la cloche, et une fois à l'écran (journée prête, coup de pouce, bilan).
 * Chaque notification a un identifiant stable : le serveur retient celles déjà apparues (SeenNotice), chacune ne surgit qu'une fois.
 */
export type Notice = {
  id: string;
  kind: "soon" | "missed" | "reply" | "message" | "stale" | "brief" | "nudge" | "recap";
  title: string;
  body: string;
  href: string | null;
  at: string;
  urgent: boolean;
  /** Réponse d'un prospect selon l'IA : positive (vert), négative (rouge), ou on ne sait pas (gris). */
  tone?: "positive" | "negative" | "unknown";
  /** Jamais encore apparue pour cette personne (rempli par /api/notifications) : elle surgit à l'écran, une seule fois. */
  fresh?: boolean;
};

const SOON_MS = 15 * 60_000;

export async function buildNotifications(user: { uid: string; role?: string }, now = new Date()): Promise<Notice[]> {
  const restricted = user.role === "RESTRICTED";
  const mine: Prisma.CalendarEntryWhereInput = restricted ? { ownerId: user.uid } : { OR: [{ ownerId: user.uid }, { ownerId: null }] };
  const dayStart = startOfDay(now);
  const include = { company: { select: { name: true, status: true } }, contact: { select: { name: true } } } as const;

  // Lu chaque minute par chaque onglet ouvert : seules les tâches du jour qui peuvent donner une alerte (rendez-vous, tâches à heure fixe
  // repérées à leur marque, anciens rappels) sont relues, jamais toute la file de prospection du jour (des centaines de lignes).
  const alertable = (
    await prisma.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "CalendarEntry" WHERE "status" = 'PLANNED' AND "date" >= ${dayStart} AND "date" <= ${endOfDay(now)}
        AND ("type" IN ('DEMO', 'VISIT', 'OTHER') OR (EXTRACT(MILLISECONDS FROM "date")::int % 1000) = ${FIXED_TIME_MS} OR ("type" = 'CALL' AND "notes" ILIKE 'rappel%'))`
  ).map((r) => r.id);
  const [timed, replies] = await Promise.all([
    alertable.length
      ? prisma.calendarEntry.findMany({ where: { id: { in: alertable }, ...mine, AND: [ENTRY_IN_PIPELINE] }, orderBy: { date: "asc" }, include })
      : [],
    prisma.calendarEntry.findMany({
      where: { status: "PLANNED", type: "EMAIL", notes: { startsWith: REPLY_NOTE_PREFIX }, createdAt: { gte: new Date(now.getTime() - 24 * 3600_000) }, ...mine },
      orderBy: { createdAt: "desc" },
      take: 10,
      include,
    }),
  ]);

  const out: Notice[] = [];
  const t = now.getTime();
  for (const e of timed) {
    const meeting = e.type === "DEMO" || e.type === "VISIT" || e.type === "OTHER";
    if (!meeting && !isFixedTime(e)) continue;
    const at = e.date.getTime();
    const hhmm = format(e.date, "HH:mm");
    const who = [entrySubject(e), e.contact?.name].filter(Boolean).join(" · ");
    const href = treatHref(e) ?? (e.companyId ? `/companies/${e.companyId}` : "/today");
    if (at >= t - 5 * 60_000 && at <= t + SOON_MS) {
      const label = e.type === "DEMO" ? "Démo" : e.type === "CALL" ? "Appel de Suivi" : e.type === "VISIT" ? "Event" : meeting ? "Rendez-vous" : "À faire";
      out.push({ id: `soon:${e.id}`, kind: "soon", title: `${label} à ${hhmm}`, body: who, href, at: e.date.toISOString(), urgent: true });
    } else if (!meeting && at < t - SOON_MS) {
      out.push({ id: `missed:${e.id}`, kind: "missed", title: `Appel de Suivi à ${hhmm} pas encore fait`, body: who, href, at: e.date.toISOString(), urgent: true });
    }
  }
  for (const r of replies) {
    // Verdict de l'IA écrit dans la tâche (« … — IA : intéressé (…) ») ; sans verdict, gris.
    const [head, ai] = (r.notes ?? "").split(" — IA : ");
    const from = head.replace(REPLY_NOTE_PREFIX, "").replace(/^ de /, "").replace(/ : « .*$/, "").trim();
    const label = ai?.replace(/ \(.*$/, "");
    const category = REPLY_CATEGORIES.find((c) => replyCategoryLabels[c] === label);
    out.push({
      id: `reply:${r.id}`,
      kind: "reply",
      title: `${from || "Un prospect"} a répondu`,
      body: [r.company?.name, category && replyCategoryLabels[category]].filter(Boolean).join(" · "),
      href: treatHref(r),
      at: r.createdAt.toISOString(),
      urgent: true,
      tone: category ? replyTone[category] : "unknown",
    });
  }

  // Messages des collègues pas encore lus (les plus récents).
  try {
    const { latest } = await unreadMessages(user.uid, 3);
    for (const m of latest) {
      const preview = m.text || (m.ref ? `${m.ref.label}` : "");
      out.push({
        id: `message:${m.key}`,
        kind: "message",
        title: `${m.fromName}${m.conv === "team" ? " (équipe)" : ""}`,
        body: preview.length > 120 ? `${preview.slice(0, 117)}…` : preview,
        href: `/messages?c=${encodeURIComponent(m.conv)}`,
        at: m.at,
        urgent: true,
      });
    }
  } catch (e) {
    console.error("Notifications : messages indisponibles", e);
  }

  // Deals qui stagnent : rien depuis 7 jours ouvrés (14 en test) et aucune tâche prévue ; essais à trancher après 21 jours.
  // Une seule alerte par deal et par étape (elle reste dans la cloche tant que le deal stagne, sans resurgir chaque jour).
  try {
    // Un essai qui dure depuis trop longtemps est annoncé à part (« à trancher ») : pas deux alertes pour le même deal.
    const decide = await trialsToDecide(user.uid);
    for (const d of decide) {
      const days = Math.floor((now.getTime() - d.since.getTime()) / 86_400_000);
      out.push({
        id: `decide:${d.id}`,
        kind: "stale",
        title: `${d.name} : en test depuis ${days} jours`,
        body: "À trancher : passe-le « En attente de pilote », relance, ou passe-le en « Perdu ».",
        href: `/companies/${d.id}#taches`,
        at: now.toISOString(),
        urgent: false,
      });
    }
    for (const d of (await staleDeals(user.uid)).filter((s) => !decide.some((x) => x.id === s.id))) {
      out.push({
        id: `stale:${d.id}:${d.status}`,
        kind: "stale",
        title: `${d.name} : rien depuis ${staleDaysOf(d.status)} jours ouvrés`,
        body: `${statusName(d.status)} — aucune tâche prévue. Planifie la suite avant que le deal refroidisse.`,
        href: `/companies/${d.id}#taches`,
        at: now.toISOString(),
        urgent: false,
      });
    }
  } catch (e) {
    console.error("Notifications : deals en attente indisponibles", e);
  }

  // Le rythme de la journée (jours ouvrés, pas pour un profil restreint).
  if (!restricted && !isOffDay(now) && !(await leaveOn(user.uid, now))) {
    const day = format(now, "yyyy-MM-dd");
    // Actions faites et démos décrochées aujourd'hui : deux simples comptes, comme dans dayStats, sans relire l'historique des 60 jours.
    const [cap, plan, due, actions, demos] = await Promise.all([
      getCapacity(user.uid),
      readDayPlan(user.uid, day),
      dueByChannel(user.uid, now),
      prisma.calendarEntry.count({ where: { ownerId: user.uid, status: "DONE", completedAt: { gte: dayStart }, type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN"] } } }),
      prisma.calendarEntry.count({ where: { ownerId: user.uid, type: "DEMO", createdAt: { gte: dayStart }, status: { not: "CANCELLED" } } }),
    ]);
    const stats = { actions, demos };
    const remaining = due.CALL + due.EMAIL + due.LINKEDIN;
    const minutes = due.CALL * MINUTES_PER_TASK.CALL + due.EMAIL * MINUTES_PER_TASK.EMAIL + due.LINKEDIN * MINUTES_PER_TASK.LINKEDIN;
    const hm = format(now, "HH:mm");
    const promised = out.filter((n) => n.kind === "soon" || n.kind === "missed").length;
    if (hm >= cap.dayStart && (plan || remaining > 0)) {
      out.push({
        id: `brief:${day}`,
        kind: "brief",
        title: "Ta journée est prête",
        body: `${remaining} tâche${remaining > 1 ? "s" : ""} de prospection${promised ? `, dont ${promised} à heure fixe` : ""}${replies.length ? `, ${replies.length} réponse${replies.length > 1 ? "s" : ""}` : ""}. ≈ ${Math.max(1, Math.round(minutes))} min.`,
        href: "/today",
        at: now.toISOString(),
        urgent: false,
      });
    }
    const total = stats.actions + remaining;
    if (hm >= "14:00" && hm < cap.dayEnd && remaining >= 5 && total > 0 && stats.actions / total < 0.4) {
      out.push({
        id: `nudge:${day}`,
        kind: "nudge",
        title: "Encore un effort",
        body: `Il te reste ${remaining} tâches (≈ ${Math.round(minutes)} min). Une session maintenant et la journée est pliée.`,
        href: "/today",
        at: now.toISOString(),
        urgent: false,
      });
    }
    if (hm >= "17:30" && stats.actions > 0) {
      out.push({
        id: `recap:${day}`,
        kind: "recap",
        title: "Bilan du jour",
        body: `${stats.actions} action${stats.actions > 1 ? "s" : ""}${stats.demos ? `, ${stats.demos} démo${stats.demos > 1 ? "s" : ""} décrochée${stats.demos > 1 ? "s" : ""}` : ""}`,
        href: "/today",
        at: now.toISOString(),
        urgent: false,
      });
    }
  }

  const rank = { soon: 0, missed: 1, reply: 2, message: 3, stale: 4, nudge: 5, brief: 6, recap: 7 } as const;
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.at.localeCompare(b.at));
}

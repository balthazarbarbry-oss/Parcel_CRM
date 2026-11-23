import { format, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { addWorkdays, workday } from "@/lib/dates";
import { loadCycleDays } from "@/lib/cycleDays";
import { PROSPECTING_TYPES, SEQUENCE_STATUSES, j0For, laneDate } from "@/lib/cycleEngine";
import { isCycleStage, nextInLane, stageDef } from "@/lib/salesCycle";
import { tierFor } from "@/lib/tierRules";
import { MINUTES_PER_TASK } from "@/lib/agendaPlan";
import type { ChannelKey } from "@/lib/marketShared";

/** `done` : étapes déjà faites aujourd'hui, comprises dans la colonne d'aujourd'hui (la journée entière, comme les départs). */
export type WorkloadSeries = { starts: number[]; CALL: number[]; EMAIL: number[]; LINKEDIN: number[]; WHATSAPP: number[]; hours: number[]; done: Record<ChannelKey, number> };
export type Workload = { days: { key: string; label: string; long: string }[]; people: { id: string; name: string }[]; byPerson: Record<string, WorkloadSeries>; team: WorkloadSeries };

const channelOf = (type: string): ChannelKey => (type === "CALL" ? "CALL" : type === "LINKEDIN" ? "LINKEDIN" : type === "WHATSAPP" ? "WHATSAPP" : "EMAIL");

/**
 * Plan de charge de la prospection, jour ouvré par jour ouvré (les tâches en retard comptent aujourd'hui) : les fiches qui partent (leur J0)
 * et les étapes à faire, celles déjà prévues puis la suite de chaque séquence d'après la cadence (salesCycle.ts). Si personne ne répond :
 * c'est un plafond, chaque réponse ou personne jointe arrête la fiche plus tôt. Temps : durées de l'agenda (appel 5 min, message 1 min).
 */
export async function workload(horizon = 60): Promise<Workload> {
  await loadCycleDays();
  const today = startOfDay(new Date());
  const days: Date[] = [];
  for (let d = workday(today); days.length < horizon; d = addWorkdays(d, 1)) days.push(startOfDay(d));
  const index = new Map(days.map((d, i) => [format(d, "yyyy-MM-dd"), i]));
  const slot = (d: Date) => (d < today ? 0 : index.get(format(workday(d), "yyyy-MM-dd")));
  const [users, companies, doneToday] = await Promise.all([
    prisma.user.findMany({ where: { prospects: true }, orderBy: { createdAt: "asc" }, select: { id: true, displayName: true } }),
    prisma.company.findMany({
      where: { status: { in: SEQUENCE_STATUSES } },
      select: {
        tier: true, revenue: true, assignedToId: true, cycleStartedAt: true,
        calendarEntries: { where: { status: "PLANNED", type: { in: PROSPECTING_TYPES } }, select: { date: true, type: true, cycleStage: true, ownerId: true } },
      },
    }),
    // Étapes faites aujourd'hui (un résultat noté) : elles restent dans la colonne du jour, sinon un mail envoyé disparaît de la charge.
    prisma.calendarEntry.findMany({
      where: { status: "DONE", type: { in: PROSPECTING_TYPES }, completedAt: { gte: today }, outcome: { not: null } },
      select: { type: true, ownerId: true, company: { select: { assignedToId: true } } },
    }),
  ]);
  const zeros = () => days.map(() => 0);
  const empty = (): WorkloadSeries => ({ starts: zeros(), CALL: zeros(), EMAIL: zeros(), LINKEDIN: zeros(), WHATSAPP: zeros(), hours: zeros(), done: { CALL: 0, EMAIL: 0, LINKEDIN: 0, WHATSAPP: 0 } });
  const byPerson: Record<string, WorkloadSeries> = Object.fromEntries(users.map((u) => [u.id, empty()]));
  const team = empty();
  const add = (owner: string | null, key: ChannelKey | "starts", at: Date) => {
    const i = slot(at);
    if (i === undefined) return;
    for (const s of [team, owner ? byPerson[owner] : undefined]) {
      if (!s) continue;
      s[key][i]++;
      if (key !== "starts") s.hours[i] += MINUTES_PER_TASK[key] / 60;
    }
  };
  for (const c of companies) {
    const tier = tierFor(c);
    if (c.cycleStartedAt && c.cycleStartedAt >= today) add(c.assignedToId, "starts", c.cycleStartedAt);
    for (const e of c.calendarEntries) {
      const owner = e.ownerId ?? c.assignedToId;
      add(owner, channelOf(e.type), e.date);
      if (!isCycleStage(e.cycleStage)) continue;
      const j0 = j0For(e.date, e.cycleStage, tier);
      for (let st = nextInLane(e.cycleStage, tier); st; st = nextInLane(st, tier)) add(owner, stageDef(st).channel, laneDate(j0, st, tier));
    }
  }
  if (index.has(format(today, "yyyy-MM-dd"))) {
    for (const e of doneToday) {
      const owner = e.ownerId ?? e.company?.assignedToId ?? null;
      const ch = channelOf(e.type);
      add(owner, ch, today);
      for (const s of [team, owner ? byPerson[owner] : undefined]) if (s) s.done[ch]++;
    }
  }
  return {
    days: days.map((d) => ({ key: format(d, "yyyy-MM-dd"), label: format(d, "d MMM", { locale: fr }), long: format(d, "EEEE d MMMM", { locale: fr }) })),
    people: users.map((u) => ({ id: u.id, name: u.displayName })),
    byPerson,
    team,
  };
}

import { addDays, differenceInBusinessDays, differenceInCalendarDays, endOfDay, format, formatDistanceToNowStrict, isToday, isTomorrow, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import type { Prisma } from "@/generated/prisma";
import { STAGE_INFO, TEST_END_NOTE, clientCycle, clientTaskLabel, planOf, type CycleInput, type TimedStage } from "@/lib/clientCycle";
import { IN_PIPELINE } from "@/lib/companyFilters";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { prisma } from "@/lib/prisma";
import { STALE_DAYS, TRIAL_DECIDE_DAYS, TRIAL_STALE_DAYS } from "@/lib/staleDeals";
import { isTier } from "@/lib/tierRules";
import { treatHref } from "@/lib/treat";

/** Jalons montrés à l'avance (colonne « À venir »). */
const MILESTONE_DAYS = 14;

/** Ce que le calcul de la frise lit en base, par entreprise : dernières entrées dans chaque étape, call de démo, call de fin de test. */
export async function cycleInputs(ids: string[]) {
  const [changes, entries] = await Promise.all([
    prisma.statusChange.findMany({ where: { companyId: { in: ids } }, orderBy: { createdAt: "asc" }, select: { companyId: true, status: true, createdAt: true } }),
    prisma.calendarEntry.findMany({
      where: { companyId: { in: ids }, OR: [{ type: "DEMO", status: { not: "CANCELLED" } }, { type: "CALL", status: "PLANNED", notes: TEST_END_NOTE }] },
      orderBy: { date: "asc" },
      select: { id: true, companyId: true, type: true, status: true, date: true },
    }),
  ]);
  const out = new Map<string, { entered: CycleInput["entered"]; demoAt: Date | null; demoEntryId: string | null; testCallAt: Date | null; testCallId: string | null }>();
  const of = (id: string) => {
    if (!out.has(id)) out.set(id, { entered: {}, demoAt: null, demoEntryId: null, testCallAt: null, testCallId: null });
    return out.get(id)!;
  };
  for (const c of changes) of(c.companyId).entered[c.status] = c.createdAt;
  for (const e of entries) {
    const row = of(e.companyId!);
    if (e.type === "CALL") {
      row.testCallAt ??= e.date;
      row.testCallId ??= e.id;
    } else if (e.status === "PLANNED") {
      // La prochaine démo prévue l'emporte sur les précédentes, faites.
      if (!row.demoEntryId) [row.demoAt, row.demoEntryId] = [e.date, e.id];
    } else if (!row.demoEntryId) {
      row.demoAt = e.date;
    }
  }
  return { get: (id: string) => out.get(id) ?? { entered: {}, demoAt: null, demoEntryId: null, testCallAt: null, testCallId: null } };
}

const longDay = (d: Date) => format(d, "EEE d MMM", { locale: fr });
const shortDay = (d: Date) => format(d, "d MMM", { locale: fr });
const hour = (d: Date) => format(d, "HH'h'mm");

export type AlertLevel = "late" | "today" | "watch";

/** Clients : ce que la page affiche de chaque client, déjà calculé et mis en forme (les dates restent identiques côté serveur et navigateur). */
export async function clientBoard(scope: Prisma.CompanyWhereInput) {
  const now = new Date();
  const today = startOfDay(now);
  const companies = await prisma.company.findMany({
    where: { AND: [{ status: { in: FOLLOW_STATUSES } }, IN_PIPELINE, scope] },
    take: 300,
    include: {
      contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 },
      assignedTo: { select: { id: true, displayName: true } },
      calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 1 },
      interactions: { orderBy: { date: "desc" }, take: 1 },
      // Depuis quand l'entreprise est « En test » (dernière entrée dans cette étape).
      statusChanges: { where: { status: "TESTING" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
  });
  const inputs = await cycleInputs(companies.map((c) => c.id));

  return companies.map((c) => {
    const tier = isTier(c.tier) ? c.tier : null;
    const plan = planOf(c.clientPlan);
    const input = inputs.get(c.id);
    const cycle = clientCycle({ tier, status: c.status, plan, ...input, now });
    // Pauses (chaud à recontacter, en veille) : la seule tâche est la reprise de contact.
    const standby = c.status === "STANDBY" || c.status === "DORMANT";
    const deployed = c.status === "DEPLOYMENT";

    const entry = c.calendarEntries[0] ?? null;
    const overdue = entry ? entry.date < today : false;
    const due = entry ? entry.date <= endOfDay(now) : false;
    const what = entry ? (standby ? "Recontacter" : clientTaskLabel(entry)) : "";
    const lastAt = c.interactions[0]?.date ?? c.updatedAt;
    const idleDays = Math.floor((now.getTime() - lastAt.getTime()) / 86_400_000);
    const testing = c.status === "TESTING";
    // Sans tâche prévue et sans échange depuis une semaine (14 jours ouvrés en test, étape flottante) : le client risque d'être oublié.
    const stale = !entry && !standby && !deployed && (testing ? differenceInBusinessDays(now, lastAt) >= TRIAL_STALE_DAYS : idleDays >= STALE_DAYS);
    const trialDays = testing && c.statusChanges[0] ? Math.floor((now.getTime() - c.statusChanges[0].createdAt.getTime()) / 86_400_000) : null;

    /** La raison la plus urgente de s'occuper du client ; rien s'il suit son cours. */
    const alert: { level: AlertLevel; text: string } | null = overdue
      ? { level: "late", text: `${what} en retard de ${differenceInCalendarDays(now, entry!.date)} j` }
      : trialDays !== null && trialDays >= TRIAL_DECIDE_DAYS
        ? { level: "late", text: `À trancher : en test depuis ${trialDays} jours` }
        : cycle.lateDays > 0
          ? { level: "late", text: `${STAGE_INFO[cycle.current].label} dépassé de ${cycle.lateDays} j` }
          : due
            ? { level: "today", text: `${what} aujourd'hui` }
            : c.status === "DEMO_SCHEDULED" && !input.demoAt
              ? { level: "watch", text: "Call de démo à dater" }
              : stale
                ? { level: "watch", text: `Sans nouvelles depuis ${idleDays} jours` }
                : !entry && !deployed
                  ? { level: "watch", text: standby ? "Pas de date pour recontacter" : "Aucune action prévue" }
                  : testing && !cycle.testCallConfirmed
                    ? { level: "watch", text: "Call de fin de test à dater" }
                    : null;

    const reached = c.status === "DEMO_SCHEDULED" ? input.demoAt : c.status === "TESTING" || c.status === "PILOT_1" || c.status === "PILOT_2" ? cycle.dates[c.status].end : null;
    const inWindow = reached && reached >= today && reached < addDays(today, MILESTONE_DAYS + 1);
    const milestone = inWindow
      ? {
          at: reached.getTime(),
          text: c.status === "DEMO_SCHEDULED" ? "Call de démo" : c.status === "TESTING" ? "Fin de test" : `Fin du ${STAGE_INFO[c.status as TimedStage].label.toLowerCase()}`,
          day: isToday(reached) ? "Auj." : isTomorrow(reached) ? "Demain" : format(reached, "EEE d", { locale: fr }),
          time: c.status === "DEMO_SCHEDULED" ? hour(reached) : null,
          /** Date prévue par le cycle standard, personne ne l'a encore fixée. */
          estimated: c.status === "TESTING" ? !cycle.testCallConfirmed : c.status !== "DEMO_SCHEDULED" && !plan[c.status as TimedStage]?.end,
          thisWeek: reached < addDays(today, 8),
        }
      : null;

    // Vue par statut : ce qui compte à cette étape (date et ligne d'avancement, notes, paramétrage), déjà mis en forme.
    const bar = (start: Date, end: Date): StatusBar => {
      const total = Math.max(1, differenceInCalendarDays(end, start));
      const day = Math.max(0, differenceInCalendarDays(now, start));
      const over = differenceInCalendarDays(now, end);
      return { ratio: Math.min(1, day / total), late: over > 0, text: over > 0 ? `dépassé de ${over} j` : `jour ${Math.min(day, total)} sur ${total}` };
    };
    const settingsLines = (k: "PILOT_2" | "DEPLOYMENT") => {
      const st = plan.settings?.[k];
      return st ? [st.traffic != null ? `${st.traffic.toLocaleString("fr-FR")} % du trafic` : null, st.scope ? `catégorie : ${st.scope}` : null, st.entry ? `point d'entrée : ${st.entry}` : null].filter((x): x is string => !!x) : [];
    };
    const since = input.entered[c.status];
    const sinceText = since ? `depuis le ${shortDay(since)} (${Math.max(0, differenceInCalendarDays(now, since))} j)` : null;
    let detail: { primary: string; bar: StatusBar | null; lines: string[] };
    if (c.status === "DEMO_SCHEDULED") {
      const at = input.demoAt;
      const left = at ? differenceInCalendarDays(at, now) : null;
      // Depuis le passage en « Call de démo planifié » (une semaine avant la démo à défaut) jusqu'au jour de la démo.
      const from = since ?? addDays(at ?? now, -7);
      detail = {
        primary: at ? `Démo le ${longDay(at)} à ${hour(at)}` : "Call de démo à dater",
        bar: at
          ? {
              ratio: at > from ? Math.min(1, Math.max(0, (now.getTime() - from.getTime()) / (at.getTime() - from.getTime()))) : 1,
              late: left! < 0,
              text: left! > 1 ? `dans ${left} jours` : left === 1 ? "demain" : left === 0 ? "aujourd'hui" : `passée de ${-left!} j`,
            }
          : null,
        lines: [],
      };
    } else if (c.status === "AWAITING_TEST") {
      detail = { primary: input.demoAt ? `Démo faite le ${longDay(input.demoAt)}` : "Démo faite", bar: null, lines: [plan.awaitingSince ? `en attente depuis le ${shortDay(new Date(`${plan.awaitingSince}T12:00`))}` : sinceText].filter((x): x is string => !!x) };
    } else if (c.status === "TESTING" || c.status === "PILOT_1" || c.status === "PILOT_2") {
      const { start, end } = cycle.dates[c.status];
      detail = {
        primary: `Du ${shortDay(start)} au ${shortDay(end)}`,
        bar: bar(start, end),
        lines: [
          ...(c.status === "TESTING" ? [input.testCallAt ? `call de fin de test le ${longDay(input.testCallAt)}` : "call de fin de test à dater", ...(plan.testNotes ? [plan.testNotes] : [])] : []),
          ...(c.status === "PILOT_2" ? settingsLines("PILOT_2") : []),
        ],
      };
    } else if (c.status === "AWAITING_PRODUCTION") {
      detail = { primary: sinceText ? `En attente ${sinceText}` : "En attente de production", bar: null, lines: settingsLines("PILOT_2") };
    } else if (c.status === "DEPLOYMENT") {
      detail = { primary: since ? `Déployé le ${longDay(since)}` : "Déployé", bar: null, lines: settingsLines("DEPLOYMENT") };
    } else {
      detail = { primary: entry ? `Recontacter le ${longDay(entry.date)}` : "Date de reprise de contact à fixer", bar: null, lines: c.recontactSummary ? [c.recontactSummary] : [] };
    }

    return {
      id: c.id,
      name: c.name,
      detail,
      tier,
      status: c.status,
      contact: c.contacts[0] ? { name: c.contacts[0].name, role: c.contacts[0].role } : null,
      owner: c.assignedTo ? { id: c.assignedTo.id, name: c.assignedTo.displayName } : null,
      price: c.monthlyPrice,
      note: plan.note ?? null,
      /** À recontacter : chaleur (1 à 5) et résumé. */
      warmth: c.warmth,
      recontactSummary: c.recontactSummary,
      customized: Object.keys(plan).length > 0,
      label: cycle.label,
      position: cycle.position,
      current: cycle.current,
      lateDays: cycle.lateDays,
      stages: cycle.stages.map((s) => ({
        key: s.key,
        label: s.label,
        width: s.width,
        offset: s.offset,
        state: s.state,
        day: s.date ? format(s.date, "dd/MM") : "",
        /** Dates de l'étape, en clair (panneau du client). */
        range:
          s.key === "DEMO"
            ? input.demoAt
              ? `${longDay(input.demoAt)} à ${hour(input.demoAt)}`
              : cycle.current === "DEMO"
                ? "À dater"
                : "Fait"
            : s.key === "DEPLOYMENT"
              ? s.date
                ? `Le ${longDay(s.date)}`
                : "À venir"
              : s.date
                ? `Du ${shortDay(cycle.dates[s.key].start)} au ${shortDay(cycle.dates[s.key].end)}`
                : "Étape passée",
      })),
      next: entry
        ? {
            text: `${overdue ? "En retard · " : due ? "Aujourd'hui · " : "Ensuite : "}${what} · ${longDay(entry.date)}`,
            tone: overdue ? ("late" as const) : due ? ("today" as const) : null,
            /** La démo déjà annoncée par la position du client : inutile de la répéter. */
            isMilestone: entry.type === "DEMO" && c.status === "DEMO_SCHEDULED",
            href: treatHref({ ...entry, company: { status: c.status } }),
          }
        : null,
      lastExchange: idleDays <= 0 ? "Dernier échange aujourd'hui" : `Dernier échange il y a ${formatDistanceToNowStrict(lastAt, { locale: fr })}`,
      alert,
      milestone,
    };
  });
}

export type BoardClient = Awaited<ReturnType<typeof clientBoard>>[number];
/** Ligne d'avancement d'un client dans son étape (démo qui approche, test ou pilote en cours). */
export type StatusBar = { ratio: number; late: boolean; text: string };

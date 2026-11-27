import type { CompanyCms, PipelineStatus, Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { IN_PIPELINE } from "@/lib/companyFilters";
import { companyCmsLabels } from "@/lib/labels";
import { LEGACY_OUTCOMES, OUTCOMES, REFUSAL_REASONS } from "@/lib/outcomes";
import { TIER_LABELS, TIER_NAMES, isTier } from "@/lib/tierRules";
import { REACHED } from "@/lib/weekly";
import { CHANNELS, NO_SECTOR, NO_VALUE, STAGES, type ChannelKey, type PeriodKey, type StageKey } from "@/lib/marketShared";

export { NO_SECTOR, NO_VALUE, PERIODS, isPeriod } from "@/lib/marketShared";

/**
 * Pilotage › Marché : où en est la prospection du marché, secteur par secteur, sur une période (7 jours, mois dernier…) comparée à la
 * précédente de même durée. Le marché : les fiches hors « Peu » (IN_PIPELINE). Une fiche est « contactée » dès sa première action faite
 * (appel, mail, LinkedIn, WhatsApp), ou dès qu'elle a quitté la prospection (démo, essai, perdue…). Jours et heures : ceux de Paris.
 */

const TZ = "Europe/Paris";
const DAY_MS = 86_400_000;
const STAGE_OF: Record<PipelineStatus, StageKey> = {
  TO_CONTACT: "PROSPECTING",
  TO_CALL: "PROSPECTING",
  ON_HOLD: "INTERESTED",
  DEMO_SCHEDULED: "DEMO",
  AWAITING_TEST: "DEMO",
  STANDBY: "DEMO",
  DORMANT: "DEMO",
  TESTING: "TRIAL",
  PILOT_1: "TRIAL",
  PILOT_2: "TRIAL",
  AWAITING_PRODUCTION: "TRIAL",
  DEPLOYMENT: "CLIENT",
  LOST: "LOST",
};

const ACTION_TYPES = ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"] as const;
const channelOf = (type: string): ChannelKey => (type === "FOLLOW_UP" ? "EMAIL" : (type as ChannelKey));
/** Réponse notée sur un mail, un message LinkedIn ou WhatsApp. */
const MESSAGE_REPLY = new Set(["INTERESTED", "TALKED", "NOT_INTERESTED", "REPLIED", "LATER"]);

const OUTCOME_LABELS = new Map<string, string>(
  [...Object.values(OUTCOMES).flat(), ...LEGACY_OUTCOMES].map((o) => [o.key, o.label] as const).reverse()
);

// ---------- Dates à l'heure de Paris ----------

const dayKey = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: TZ });
/** Décalage de Paris sur UTC (ms) à cet instant. */
const parisOffset = (at: Date) => {
  const wall = (tz: string) => new Date(at.toLocaleString("en-US", { timeZone: tz })).getTime();
  return wall(TZ) - wall("UTC");
};
/** Minuit à Paris du jour « AAAA-MM-JJ ». */
const midnight = (key: string) => {
  const utc = new Date(`${key}T00:00:00Z`);
  return new Date(utc.getTime() - parisOffset(utc));
};
const shift = (key: string, days: number) => new Date(Date.parse(`${key}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** Lundi de la semaine du jour « AAAA-MM-JJ ». */
const monday = (key: string) => shift(key, -((new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7));
/** Jour (0 = lundi) et heure à Paris. */
const parisClock = (d: Date) => {
  const wall = new Date(d.toLocaleString("en-US", { timeZone: TZ }));
  return { weekday: (wall.getDay() + 6) % 7, hour: wall.getHours() };
};

/** Bornes de la période (fin exclue) et de la précédente, de même durée, juste avant. */
export function periodRange(key: PeriodKey, now = new Date()) {
  const today = dayKey(now);
  const tomorrow = shift(today, 1);
  const [y, m] = today.split("-").map(Number);
  const month = (yy: number, mm: number) => (mm < 1 ? `${yy - 1}-12-01` : `${yy}-${String(mm).padStart(2, "0")}-01`);
  const [fromKey, toKey] =
    key === "7j" ? [shift(today, -6), tomorrow]
    : key === "30j" ? [shift(today, -29), tomorrow]
    : key === "90j" ? [shift(today, -89), tomorrow]
    : key === "mois" ? [month(y, m), tomorrow]
    : key === "mois-1" ? [month(y, m - 1), month(y, m)]
    : [`${y}-01-01`, tomorrow];
  const days = Math.round((Date.parse(toKey) - Date.parse(fromKey)) / DAY_MS);
  return { fromKey, toKey, days, from: midnight(fromKey), to: midnight(toKey), prevFrom: midnight(shift(fromKey, -days)), prevTo: midnight(fromKey) };
}

// ---------- Agrégats ----------

type Counts = { total: number; touched: number; stages: Record<StageKey, number> };
type Activity = {
  actions: number;
  actionsPrev: number;
  channels: Record<ChannelKey, number>;
  calls: number;
  reached: number;
  replies: number;
  repliesPrev: number;
  demos: number;
  demosPrev: number;
  refusals: number;
  /** Fiches contactées pour la première fois pendant la période. */
  firstTouch: number;
};
export type MarketRow = Counts & Activity & { key: string; label: string; hint?: string };

const zeroStages = () => Object.fromEntries(STAGES.map((s) => [s.key, 0])) as Record<StageKey, number>;
const zeroChannels = () => Object.fromEntries(CHANNELS.map((c) => [c.key, 0])) as Record<ChannelKey, number>;
const emptyRow = (key: string, label: string, hint?: string): MarketRow => ({
  key,
  label,
  hint,
  total: 0,
  touched: 0,
  stages: zeroStages(),
  actions: 0,
  actionsPrev: 0,
  channels: zeroChannels(),
  calls: 0,
  reached: 0,
  replies: 0,
  repliesPrev: 0,
  demos: 0,
  demosPrev: 0,
  refusals: 0,
  firstTouch: 0,
});

export type MarketFilters = { period: PeriodKey; sector?: string; tier?: string; cms?: string; owner?: string };

export type SeriesPoint = { key: string; channels: Record<ChannelKey, number>; reached: number; replies: number; demos: number; firstTouch: number; coverage: number };
/** Phrase à retenir ; `sector` : le secteur qu'elle concerne (un clic l'ouvre). */
export type Insight = { tone: "up" | "down" | "info" | "warning"; text: string; sector?: string };

export async function marketData(f: MarketFilters, now = new Date()) {
  const r = periodRange(f.period, now);
  const scope: Prisma.CompanyWhereInput = {
    AND: [
      IN_PIPELINE,
      ...(f.sector ? [f.sector === NO_SECTOR ? { OR: [{ sector: null }, { sector: "" }] } : { sector: f.sector }] : []),
      ...(f.tier ? [{ tier: f.tier === NO_VALUE ? null : f.tier }] : []),
      ...(f.cms ? [{ cms: f.cms === NO_VALUE ? null : (f.cms as CompanyCms) }] : []),
    ],
  };
  const window = { gte: r.prevFrom, lt: r.to };
  const [companies, touches, entries, replyNotes, changes, users] = await Promise.all([
    prisma.company.findMany({ where: scope, select: { id: true, sector: true, tier: true, cms: true, status: true, assignedToId: true, createdAt: true, firstContactDate: true } }),
    prisma.calendarEntry.groupBy({ by: ["companyId"], where: { status: "DONE", type: { in: [...ACTION_TYPES] }, company: { is: scope } }, _min: { completedAt: true } }),
    prisma.calendarEntry.findMany({
      where: { status: "DONE", type: { in: [...ACTION_TYPES] }, completedAt: window, company: { is: scope }, ...(f.owner ? { ownerId: f.owner } : {}) },
      select: { type: true, outcome: true, reason: true, completedAt: true, ownerId: true, companyId: true },
    }),
    prisma.interaction.findMany({
      where: { subject: "Réponse reçue", date: window, company: { is: f.owner ? { AND: [scope, { assignedToId: f.owner }] } : scope } },
      select: { date: true, companyId: true },
    }),
    prisma.statusChange.findMany({
      where: { createdAt: window, status: { in: ["ON_HOLD", "DEMO_SCHEDULED", "TESTING", "DEPLOYMENT", "LOST"] }, company: { is: scope }, ...(f.owner ? { userId: f.owner } : {}) },
      select: { status: true, createdAt: true, companyId: true, userId: true },
    }),
    prisma.user.findMany({ select: { id: true, displayName: true } }),
  ]);

  // Le marché suivi : les fiches du commercial choisi, sinon toutes.
  const stock = f.owner ? companies.filter((c) => c.assignedToId === f.owner) : companies;
  const byId = new Map(companies.map((c) => [c.id, c]));
  const firstActions = new Map(touches.map((t) => [t.companyId!, t._min.completedAt]));
  /** Première prise de contact : première action faite, sinon le premier contact noté, sinon (fiche passée en démo sans action) sa création. */
  const touchedAt = (c: (typeof companies)[number]): Date | null => {
    const at = [firstActions.get(c.id), c.firstContactDate].filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
    return at ?? (STAGE_OF[c.status] === "PROSPECTING" ? null : c.createdAt);
  };
  const stageOf = (c: (typeof companies)[number], touched: boolean): StageKey => (STAGE_OF[c.status] === "PROSPECTING" && !touched ? "UNTOUCHED" : STAGE_OF[c.status]);
  const inPeriod = (d: Date) => d >= r.from && d < r.to;

  // Regroupements : secteur, Tier, plateforme, commercial.
  const sectorKey = (c: { sector: string | null }) => c.sector?.trim() || NO_SECTOR;
  const tierKey = (c: { tier: string | null }) => (isTier(c.tier) ? c.tier : NO_VALUE);
  const cmsKey = (c: { cms: string | null }) => c.cms ?? NO_VALUE;
  const groups = {
    sector: new Map<string, MarketRow>(),
    tier: new Map<string, MarketRow>(),
    cms: new Map<string, MarketRow>(),
  };
  const rowOf = (dim: keyof typeof groups, c: (typeof companies)[number]) => {
    const key = dim === "sector" ? sectorKey(c) : dim === "tier" ? tierKey(c) : cmsKey(c);
    let row = groups[dim].get(key);
    if (!row) {
      row =
        dim === "sector" ? emptyRow(key, key)
        : dim === "tier" ? emptyRow(key, isTier(key) ? TIER_NAMES[key] : "Sans Tier", isTier(key) ? TIER_LABELS[key] : "CA non indiqué")
        : emptyRow(key, key === NO_VALUE ? "Non renseignée" : (companyCmsLabels[key as CompanyCms] ?? key));
      groups[dim].set(key, row);
    }
    return row;
  };
  const rowsOf = (c: (typeof companies)[number]) => [rowOf("sector", c), rowOf("tier", c), rowOf("cms", c)];
  const all = emptyRow("all", "Marché");

  // Séries dans le temps : par jour jusqu'à deux mois, par semaine au-delà.
  const weekly = r.days > 62;
  const bucketOf = (d: Date) => (weekly ? monday(dayKey(d)) : dayKey(d));
  const series = new Map<string, SeriesPoint>();
  for (let k = weekly ? monday(r.fromKey) : r.fromKey; k < r.toKey; k = shift(k, weekly ? 7 : 1)) {
    series.set(k, { key: k, channels: zeroChannels(), reached: 0, replies: 0, demos: 0, firstTouch: 0, coverage: 0 });
  }
  const point = (d: Date) => series.get(bucketOf(d));

  // Stock : où en est chaque fiche aujourd'hui.
  const touchDates: number[] = [];
  for (const c of stock) {
    const at = touchedAt(c);
    const stage = stageOf(c, !!at);
    for (const row of [all, ...rowsOf(c)]) {
      row.total++;
      row.stages[stage]++;
      if (at) row.touched++;
      if (at && inPeriod(at)) row.firstTouch++;
    }
    if (at) {
      touchDates.push(at.getTime());
      if (inPeriod(at)) point(at)!.firstTouch++;
    }
  }
  // Couverture cumulée à la fin de chaque jour (ou semaine) : part du marché actuel déjà contactée.
  touchDates.sort((a, b) => a - b);
  const coveredBy = (t: number) => {
    let lo = 0;
    let hi = touchDates.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (touchDates[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  for (const p of series.values()) {
    const end = Math.min(midnight(shift(p.key, weekly ? 7 : 1)).getTime(), r.to.getTime(), now.getTime());
    p.coverage = stock.length ? coveredBy(end) / stock.length : 0;
  }

  // Activité de la période (et de la précédente, pour comparer).
  const callOutcomes = new Map<string, number>();
  const messageOutcomes = new Map<string, number>();
  const refusals = new Map<string, number>();
  const heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ calls: 0, reached: 0 })));
  const people = new Map<string, { channels: Record<ChannelKey, number>; reached: number; demos: number }>();
  const person = (id: string | null) => {
    const k = id ?? "";
    const p = people.get(k) ?? { channels: zeroChannels(), reached: 0, demos: 0 };
    people.set(k, p);
    return p;
  };
  const prev = { actions: 0, calls: 0, reached: 0, replies: 0, demos: 0, firstTouch: 0, created: 0 };
  const funnel = { touched: new Set<string>(), talked: new Set<string>(), interested: new Set<string>(), demo: new Set<string>(), trial: new Set<string>(), client: new Set<string>() };
  // Une réponse par fiche et par jour, qu'elle soit détectée dans Gmail ou notée sur la tâche.
  const replied = new Set<string>();
  const reply = (companyId: string, at: Date) => {
    const k = `${companyId}:${dayKey(at)}`;
    if (replied.has(k)) return;
    replied.add(k);
    const c = byId.get(companyId);
    if (!c) return;
    if (!inPeriod(at)) {
      prev.replies++;
      for (const row of rowsOf(c)) row.repliesPrev++;
      return;
    }
    all.replies++;
    for (const row of rowsOf(c)) row.replies++;
    point(at)!.replies++;
    funnel.talked.add(companyId);
  };

  for (const e of entries) {
    const c = byId.get(e.companyId!);
    if (!c || !e.completedAt) continue;
    const ch = channelOf(e.type);
    const isReached = ch === "CALL" && !!e.outcome && REACHED.has(e.outcome);
    if (!inPeriod(e.completedAt)) {
      prev.actions++;
      for (const row of rowsOf(c)) row.actionsPrev++;
      if (ch === "CALL") prev.calls++;
      if (isReached) prev.reached++;
      if (ch !== "CALL" && e.outcome && MESSAGE_REPLY.has(e.outcome)) reply(c.id, e.completedAt);
      continue;
    }
    funnel.touched.add(c.id);
    const p = point(e.completedAt)!;
    p.channels[ch]++;
    person(e.ownerId).channels[ch]++;
    for (const row of [all, ...rowsOf(c)]) {
      row.actions++;
      row.channels[ch]++;
      if (ch === "CALL") row.calls++;
      if (isReached) row.reached++;
      if (e.outcome === "NOT_INTERESTED") row.refusals++;
    }
    if (ch === "CALL") {
      if (e.outcome) callOutcomes.set(e.outcome, (callOutcomes.get(e.outcome) ?? 0) + 1);
      const { weekday, hour } = parisClock(e.completedAt);
      heat[weekday][hour].calls++;
      if (isReached) {
        heat[weekday][hour].reached++;
        p.reached++;
        person(e.ownerId).reached++;
        funnel.talked.add(c.id);
      }
    } else {
      if (e.outcome) messageOutcomes.set(e.outcome, (messageOutcomes.get(e.outcome) ?? 0) + 1);
      if (e.outcome && MESSAGE_REPLY.has(e.outcome)) reply(c.id, e.completedAt);
    }
    if (e.outcome === "INTERESTED") funnel.interested.add(c.id);
    if (e.outcome === "NOT_INTERESTED") refusals.set(e.reason ?? "OTHER", (refusals.get(e.reason ?? "OTHER") ?? 0) + 1);
  }
  for (const n of replyNotes) reply(n.companyId, n.date);
  for (const s of changes) {
    const c = byId.get(s.companyId);
    if (!c) continue;
    const current = inPeriod(s.createdAt);
    if (s.status === "DEMO_SCHEDULED") {
      if (!current) {
        prev.demos++;
        for (const row of rowsOf(c)) row.demosPrev++;
        continue;
      }
      for (const row of [all, ...rowsOf(c)]) row.demos++;
      point(s.createdAt)!.demos++;
      person(s.userId).demos++;
      funnel.demo.add(c.id);
      funnel.interested.add(c.id);
    } else if (current && s.status === "ON_HOLD") funnel.interested.add(c.id);
    else if (current && s.status === "TESTING") funnel.trial.add(c.id);
    else if (current && s.status === "DEPLOYMENT") funnel.client.add(c.id);
  }
  for (const c of stock) {
    const at = touchedAt(c);
    if (at && at >= r.prevFrom && at < r.prevTo) prev.firstTouch++;
    if (c.createdAt >= r.prevFrom && c.createdAt < r.prevTo) prev.created++;
  }
  const created = stock.filter((c) => inPeriod(c.createdAt)).length;

  const names = new Map(users.map((u) => [u.id, u.displayName]));
  const sortRows = (m: Map<string, MarketRow>, order?: string[]) =>
    [...m.values()].sort((a, b) => (order ? order.indexOf(a.key) - order.indexOf(b.key) : b.total - a.total || a.label.localeCompare(b.label)));
  const sectors = sortRows(groups.sector);
  const tiers = sortRows(groups.tier, ["T1", "T2", "T3", NO_VALUE]);
  const platforms = sortRows(groups.cms);
  const coverageStart = stock.length ? coveredBy(r.from.getTime()) / stock.length : 0;

  const data = {
    period: { key: f.period, fromKey: r.fromKey, toKey: shift(r.toKey, -1), days: r.days, weekly, prevFromKey: dayKey(r.prevFrom), prevToKey: shift(r.fromKey, -1) },
    all,
    prev,
    created,
    coverage: stock.length ? all.touched / stock.length : 0,
    coverageStart,
    sectors,
    tiers,
    platforms,
    series: [...series.values()],
    funnel: [
      { key: "touched", label: "Fiches contactées", n: funnel.touched.size, hint: "Au moins une action faite pendant la période" },
      { key: "talked", label: "Échanges", n: funnel.talked.size, hint: "Personne jointe au téléphone, ou réponse à un mail ou un message" },
      { key: "interested", label: "Intéressées", n: funnel.interested.size, hint: "« Intéressé » noté, mise en attente d'une date ou démo planifiée" },
      { key: "demo", label: "Démos planifiées", n: funnel.demo.size, hint: "Passées en « Call de démo planifié »" },
      { key: "trial", label: "Essais lancés", n: funnel.trial.size, hint: "Passées en « En test »" },
      { key: "client", label: "Clients", n: funnel.client.size, hint: "Passées en « Déployé »" },
    ],
    callOutcomes: [...callOutcomes].map(([key, n]) => ({ key, label: OUTCOME_LABELS.get(key) ?? key, n })).sort((a, b) => b.n - a.n),
    messageOutcomes: [...messageOutcomes].map(([key, n]) => ({ key, label: OUTCOME_LABELS.get(key) ?? key, n })).sort((a, b) => b.n - a.n),
    refusals: REFUSAL_REASONS.map((r) => ({ key: r.key, label: r.label, n: refusals.get(r.key) ?? 0 })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n),
    heat,
    people: [...people]
      .map(([id, p]) => ({ id, label: id ? (names.get(id) ?? "Ancien compte") : "Automatique", ...p, actions: Object.values(p.channels).reduce((a, b) => a + b, 0) }))
      .filter((p) => p.actions + p.demos > 0)
      .sort((a, b) => b.actions - a.actions),
    users: users.map((u) => ({ id: u.id, label: u.displayName })).sort((a, b) => a.label.localeCompare(b.label)),
    sectorOptions: [...new Set(companies.map(sectorKey))].sort((a, b) => (a === NO_SECTOR ? 1 : b === NO_SECTOR ? -1 : a.localeCompare(b))),
  };
  return { ...data, insights: insights(data) };
}

export type MarketData = Awaited<ReturnType<typeof marketData>>;

// ---------- Ce qu'il faut retenir ----------

const fmt = (v: number) => v.toLocaleString("fr-FR");
const pct = (v: number) => `${Math.round(v * 100)} %`;
const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

/** Phrases tirées des chiffres : tendance, réservoir, meilleurs secteurs et créneaux, rythme. Seuils minimaux pour ne pas conclure sur trois appels. */
type InsightInput = {
  all: MarketRow;
  prev: { actions: number };
  sectors: MarketRow[];
  coverage: number;
  heat: { calls: number; reached: number }[][];
  refusals: { label: string; n: number }[];
  period: { days: number };
};
function insights(d: InsightInput): Insight[] {
  const out: Insight[] = [];
  const { all, prev } = d;
  if (all.actions + prev.actions > 0) {
    const delta = prev.actions ? (all.actions - prev.actions) / prev.actions : 1;
    out.push({
      tone: delta >= 0 ? "up" : "down",
      text: prev.actions
        ? `Activité ${delta >= 0 ? "en hausse" : "en baisse"} de ${pct(Math.abs(delta))} sur la période précédente : ${fmt(all.actions)} actions contre ${fmt(prev.actions)}.`
        : `${fmt(all.actions)} actions sur la période, aucune sur la précédente.`,
    });
  }
  const real = d.sectors.filter((s) => s.key !== NO_SECTOR);
  const reservoir = [...real].sort((a, b) => b.stages.UNTOUCHED - a.stages.UNTOUCHED)[0];
  if (reservoir?.stages.UNTOUCHED)
    out.push({ tone: "info", text: `${reservoir.label} : ${fmt(reservoir.stages.UNTOUCHED)} fiches jamais contactées, le plus gros réservoir du marché.`, sector: reservoir.key });
  const bySize = real.filter((s) => s.total >= Math.max(10, all.total * 0.05));
  const least = [...bySize].sort((a, b) => a.touched / a.total - b.touched / b.total)[0];
  if (least && bySize.length > 1 && least.touched / least.total < d.coverage)
    out.push({ tone: "warning", text: `${least.label} est le secteur le moins couvert : ${pct(least.touched / least.total)} des ${fmt(least.total)} fiches contactées, contre ${pct(d.coverage)} pour le marché.`, sector: least.key });
  const reach = real.filter((s) => s.calls >= 20).sort((a, b) => b.reached / b.calls - a.reached / a.calls);
  if (reach.length > 1)
    out.push({ tone: "up", text: `${reach[0].label} décroche le plus : ${pct(reach[0].reached / reach[0].calls)} des appels aboutissent (${fmt(reach[0].calls)} appels).`, sector: reach[0].key });
  const yieldRows = real.filter((s) => s.demos >= 2 && s.actions >= 20).sort((a, b) => a.actions / a.demos - b.actions / b.demos);
  if (yieldRows.length)
    out.push({ tone: "up", text: `${yieldRows[0].label} : 1 démo pour ${fmt(Math.round(yieldRows[0].actions / yieldRows[0].demos))} actions, le meilleur rendement de la période.`, sector: yieldRows[0].key });
  let best: { weekday: number; hour: number; calls: number; reached: number } | null = null;
  d.heat.forEach((hours, weekday) =>
    hours.forEach((cell, hour) => {
      if (cell.calls >= 8 && (!best || cell.reached / cell.calls > best.reached / best.calls)) best = { weekday, hour, ...cell };
    })
  );
  const slot = best as { weekday: number; hour: number; calls: number; reached: number } | null;
  if (slot && slot.reached)
    out.push({ tone: "info", text: `Meilleur créneau d'appel : le ${WEEKDAYS[slot.weekday]} entre ${slot.hour} h et ${slot.hour + 1} h (${pct(slot.reached / slot.calls)} de personnes jointes sur ${fmt(slot.calls)} appels).` });
  const refusal = d.refusals[0];
  const totalRefusals = d.refusals.reduce((a, r) => a + r.n, 0);
  if (refusal && totalRefusals >= 5) out.push({ tone: "warning", text: `Premier motif de refus : « ${refusal.label} » (${pct(refusal.n / totalRefusals)} des ${fmt(totalRefusals)} refus).` });
  const remaining = all.stages.UNTOUCHED;
  const perDay = all.firstTouch / d.period.days;
  if (remaining && perDay > 0) {
    const days = remaining / perDay;
    const when = days < 60 ? `${fmt(Math.ceil(days))} jours` : days < 730 ? `${fmt(Math.round(days / 30))} mois` : `${fmt(Math.round(days / 365))} ans`;
    out.push({ tone: "info", text: `À ce rythme (${fmt(Math.round(perDay * 7))} nouvelles fiches contactées par semaine), le reste du marché (${fmt(remaining)} fiches) sera contacté dans ${when}.` });
  }
  const drops = real.filter((s) => s.actionsPrev >= 10 && s.actions < s.actionsPrev * 0.6).sort((a, b) => a.actions / a.actionsPrev - b.actions / b.actionsPrev);
  if (drops[0]) out.push({ tone: "down", text: `${drops[0].label} ralentit : ${fmt(drops[0].actions)} actions contre ${fmt(drops[0].actionsPrev)} la période précédente.`, sector: drops[0].key });
  return out;
}

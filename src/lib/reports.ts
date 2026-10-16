import { endOfDay, format, startOfDay, subDays, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { goalsWithProgress, metricLabel, metricValue, periodRange } from "@/lib/goals";
import { calendarEntryTypeLabels, statusName, voletLabels, voletOrder } from "@/lib/labels";
import { dueByChannel } from "@/lib/dayPlan";
import { staleDeals, STALE_DAYS, TRIAL_STALE_DAYS } from "@/lib/staleDeals";
import { REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import { MIN_SENT_TO_DECIDE, bestIndex, getSubjectTest, pct, subjectTestStats, type SubjectStat } from "@/lib/subjectTest";

const APP_URL = process.env.APP_URL || "https://crm.parcel-ia.com";
type Report = { subject: string; text: string; html: string };

// ---------- Mise en page des mails (styles en ligne : Gmail ignore les feuilles de style) ----------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const h2 = (t: string) => `<h2 style="font-size:15px;margin:24px 0 8px;color:#0f172a">${esc(t)}</h2>`;
const p = (t: string) => `<p style="margin:4px 0;color:#334155">${t}</p>`;
const link = (path: string, label: string) => `<a href="${APP_URL}${path}" style="color:#1e40af">${esc(label)}</a>`;
const tiles = (items: { label: string; value: number; before?: number }[]) =>
  `<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:separate;border-spacing:6px"><tr>${items
    .map((i) => {
      const trend = i.before == null ? "" : i.value > i.before ? ` <span style="color:#047857">▲ ${i.value - i.before}</span>` : i.value < i.before ? ` <span style="color:#b91c1c">▼ ${i.before - i.value}</span>` : "";
      return `<td style="background:#f1f5f9;border-radius:8px;padding:10px;text-align:center"><div style="font-size:22px;font-weight:700;color:#0f172a">${i.value}</div><div style="font-size:12px;color:#475569">${esc(i.label)}${trend}</div></td>`;
    })
    .join("")}</tr></table>`;
const bar = (label: string, value: number, target: number) => {
  const pct = target ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return `<div style="margin:6px 0"><div style="font-size:13px;color:#334155">${esc(label)} : <b>${value}/${target}</b>${value >= target ? " ✓" : ""}</div><div style="background:#e2e8f0;border-radius:4px;height:8px"><div style="background:${value >= target ? "#059669" : "#1e3a8a"};width:${pct}%;height:8px;border-radius:4px"></div></div></div>`;
};
const layout = (title: string, body: string) =>
  `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:640px;margin:0 auto;padding:16px;color:#0f172a"><h1 style="font-size:18px;margin:0 0 4px">${esc(title)}</h1>${body}<p style="margin:24px 0 0;font-size:12px;color:#64748b">${link("/", "Ouvrir le CRM")}</p></div>`;

// ---------- Rapport de la semaine (toute l'équipe, le vendredi) ----------

/** Résultat du test d'objets pour le rapport : gagnant gardé cette semaine, ou test en cours. */
async function subjectTestReport(weekStart: Date) {
  const { running, last } = await getSubjectTest();
  if (last && new Date(last.endedAt) >= weekStart) {
    const best = last.stats.find((s) => s.subject === last.winner);
    return {
      headline: `Objet gagnant : « ${last.winner} »${best ? ` (${pct(best.rate)} de réponses sur ${best.sent} envois)` : ""}. C'est désormais l'objet du modèle « ${last.templateName} ».`,
      stats: last.stats,
    };
  }
  if (!running) return null;
  const stats = await subjectTestStats(running);
  const total = stats.reduce((n, s) => n + s.sent, 0);
  return { headline: `Modèle « ${running.templateName} » : ${total}/${MIN_SENT_TO_DECIDE} envois, pas encore assez pour conclure. Le test continue.`, stats };
}

const subjectTable = (stats: SubjectStat[]) => {
  const best = bestIndex(stats);
  return `<table style="width:100%;border-collapse:collapse;font-size:13px"><tr style="color:#64748b;text-align:left"><th style="padding:4px">Objet</th><th>Envois</th><th>Réponses</th><th>Taux</th></tr>${stats
    .map((s, i) => `<tr style="border-top:1px solid #e2e8f0${i === best && s.sent ? ";font-weight:600" : ""}"><td style="padding:4px">${esc(s.subject)}</td><td>${s.sent}</td><td>${s.replies}</td><td>${pct(s.rate)}</td></tr>`)
    .join("")}</table>`;
};

export async function buildWeeklyReport(now = new Date()): Promise<Report> {
  const { start, end } = periodRange("WEEK", now);
  const prev = periodRange("WEEK", subWeeks(now, 1));
  const KPIS: [string, string][] = [
    ["CALLS_DONE", "Appels"],
    ["EMAILS_SENT", "Mails"],
    ["COMPANIES_ADDED", "Entreprises ajoutées"],
    ["STATUS:DEMO_SCHEDULED", "Démos décrochées"],
    ["STATUS:DEPLOYMENT", "Déployés"],
  ];
  const [values, before, weekly, users, done, demos] = await Promise.all([
    Promise.all(KPIS.map(([m]) => metricValue(m, start, end))),
    Promise.all(KPIS.map(([m]) => metricValue(m, prev.start, prev.end))),
    goalsWithProgress("WEEK", now),
    prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, displayName: true } }),
    prisma.calendarEntry.groupBy({ by: ["ownerId", "type"], where: { status: "DONE", completedAt: { gte: start, lte: end } }, _count: true }),
    prisma.statusChange.groupBy({ by: ["userId"], where: { status: "DEMO_SCHEDULED", createdAt: { gte: start, lte: end } }, _count: true }),
  ]);
  const perUser = users.map((u) => {
    const n = (types: string[]) => done.filter((d) => d.ownerId === u.id && types.includes(d.type)).reduce((s, d) => s + d._count, 0);
    return { name: u.displayName, calls: n(["CALL"]), messages: n(["EMAIL", "FOLLOW_UP", "LINKEDIN"]), demos: demos.find((d) => d.userId === u.id)?._count ?? 0 };
  });
  const stale = (await Promise.all(users.map(async (u) => (await staleDeals(u.id)).map((d) => ({ ...d, owner: u.displayName }))))).flat();
  const range = `du ${format(start, "d MMM", { locale: fr })} au ${format(end, "d MMM yyyy", { locale: fr })}`;
  const subjects = await subjectTestReport(start);

  const html = layout(`Récap de la semaine ${range}`, [
    tiles(KPIS.map(([, label], i) => ({ label, value: values[i], before: before[i] }))),
    p(`<span style="font-size:12px;color:#64748b">▲▼ : écart avec la semaine précédente.</span>`),
    h2("Par personne"),
    `<table style="width:100%;border-collapse:collapse;font-size:13px"><tr style="color:#64748b;text-align:left"><th style="padding:4px">Qui</th><th>Appels</th><th>Mails &amp; LinkedIn</th><th>Démos</th></tr>${perUser
      .map((r) => `<tr style="border-top:1px solid #e2e8f0"><td style="padding:4px">${esc(r.name)}</td><td>${r.calls}</td><td>${r.messages}</td><td>${r.demos}</td></tr>`)
      .join("")}</table>`,
    h2("Objectifs"),
    ...voletOrder.map((v) => {
      const goals = weekly.goals.filter((g) => g.volet === v);
      return `<div style="margin-bottom:8px"><b style="font-size:13px">${esc(voletLabels[v])}</b>${goals.length ? goals.map((g) => bar(metricLabel(g.metric), g.value, g.target)).join("") : p("Aucun objectif.")}</div>`;
    }),
    h2(`Deals qui stagnent (rien depuis ${STALE_DAYS} jours ouvrés, ${TRIAL_STALE_DAYS} en test)`),
    stale.length ? stale.map((d) => p(`${link(`/companies/${d.id}`, d.name)} · ${esc(statusName(d.status))} · ${esc(d.owner)}`)).join("") : p("Aucun, bravo."),
    ...(subjects ? [h2("Test d’objets de mail"), p(esc(subjects.headline)), subjectTable(subjects.stats)] : []),
  ].join(""));

  const text = [
    `Récap de la semaine ${range}`,
    "",
    ...KPIS.map(([, label], i) => `- ${label} : ${values[i]} (semaine précédente : ${before[i]})`),
    "",
    "Par personne",
    ...perUser.map((r) => `- ${r.name} : ${r.calls} appel(s), ${r.messages} mail(s)/LinkedIn, ${r.demos} démo(s)`),
    "",
    "Objectifs",
    ...weekly.goals.map((g) => `- ${metricLabel(g.metric)} : ${g.value}/${g.target}${g.value >= g.target ? " ✓" : ""}`),
    "",
    `Deals qui stagnent : ${stale.length ? stale.map((d) => `${d.name} (${d.owner})`).join(", ") : "aucun"}`,
    "",
    ...(subjects
      ? ["Test d'objets de mail", subjects.headline, ...subjects.stats.map((s) => `- « ${s.subject} » : ${s.replies}/${s.sent} réponse(s), ${pct(s.rate)}`), ""]
      : []),
    APP_URL,
  ].join("\n");
  return { subject: `Récap de la semaine — ${range}`, text, html };
}

// ---------- Récap du matin (chaque personne, chaque jour ouvré) ----------

export const dailyDigestKey = (uid: string) => `dailyDigest:${uid}`;
export const dailyDigestEnabled = async (uid: string) => (await prisma.setting.findUnique({ where: { key: dailyDigestKey(uid) } }))?.value !== "off";

/** Ce qui attend la personne aujourd'hui, et ce qu'elle a fait hier. Null s'il n'y a rien à dire. */
export async function buildDailyDigest(user: { id: string; displayName: string }, now = new Date()): Promise<Report | null> {
  const today = { gte: startOfDay(now), lte: endOfDay(now) };
  const [due, meetings, replies, stale, yesterday] = await Promise.all([
    dueByChannel(user.id, now),
    prisma.calendarEntry.findMany({
      where: { ownerId: user.id, status: "PLANNED", type: { in: ["DEMO", "VISIT"] }, date: today },
      orderBy: { date: "asc" },
      include: { company: { select: { id: true, name: true } } },
    }),
    prisma.calendarEntry.count({ where: { ownerId: user.id, status: "PLANNED", notes: { startsWith: REPLY_NOTE_PREFIX } } }),
    staleDeals(user.id),
    prisma.calendarEntry.count({ where: { ownerId: user.id, status: "DONE", completedAt: { gte: startOfDay(subDays(now, 1)), lt: startOfDay(now) } } }),
  ]);
  const tasks = due.CALL + due.EMAIL + due.LINKEDIN;
  if (!tasks && !meetings.length && !replies && !stale.length) return null;
  const day = format(now, "EEEE d MMMM", { locale: fr });

  const html = layout(`Ta journée — ${day}`, [
    p(`Bonjour ${esc(user.displayName)}, voici ce qui t'attend.`),
    tiles([
      { label: "Appels", value: due.CALL },
      { label: "Mails", value: due.EMAIL },
      { label: "LinkedIn", value: due.LINKEDIN },
      { label: "Réponses à traiter", value: replies },
    ]),
    meetings.length ? h2("Rendez-vous du jour") + meetings.map((m) => p(`<b>${format(m.date, "HH:mm")}</b> · ${calendarEntryTypeLabels[m.type]} · ${m.company ? link(`/companies/${m.company.id}`, m.company.name) : esc(m.title ?? "")}`)).join("") : "",
    stale.length ? h2(`Deals qui stagnent (rien depuis ${STALE_DAYS} jours ouvrés, ${TRIAL_STALE_DAYS} en test)`) + stale.map((d) => p(`${link(`/companies/${d.id}`, d.name)} · ${esc(statusName(d.status))}`)).join("") : "",
    p(`Hier : ${yesterday} tâche(s) faite(s).`),
    p(link("/today", "Commencer la journée →")),
  ].join(""));
  const text = [
    `Ta journée — ${day}`,
    `${due.CALL} appel(s), ${due.EMAIL} mail(s), ${due.LINKEDIN} LinkedIn, ${replies} réponse(s) à traiter.`,
    ...meetings.map((m) => `${format(m.date, "HH:mm")} · ${calendarEntryTypeLabels[m.type]} · ${m.company?.name ?? m.title ?? ""}`),
    ...(stale.length ? [`Deals qui stagnent : ${stale.map((d) => d.name).join(", ")}`] : []),
    `Hier : ${yesterday} tâche(s) faite(s).`,
    `${APP_URL}/today`,
  ].join("\n");
  return { subject: `Ta journée — ${day}`, text, html };
}

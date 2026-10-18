import { endOfDay, format, startOfDay, subDays, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { goalsWithProgress, metricLabel, metricValue, periodRange } from "@/lib/goals";
import { calendarEntryTypeLabels, statusName, voletLabels, voletOrder } from "@/lib/labels";
import { dueByChannel } from "@/lib/dayPlan";
import { staleDeals, STALE_DAYS, TRIAL_STALE_DAYS } from "@/lib/staleDeals";
import { REFUSAL_REASONS, REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import { weeklyReview, type PersonWeek } from "@/lib/weekly";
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

// ---------- Rapport du lundi (chaque commercial, plus l'équipe pour les administrateurs) ----------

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

const pctOf = (n: number) => `${Math.round(n * 100)} %`;

/** Partie personnelle du rapport du lundi : la semaine passée face aux objectifs, les taux, l'objection n°1, les conseils, et les objectifs de la semaine. */
function personalPart(last: PersonWeek, current: PersonWeek) {
  const o = last.objectives;
  const refusals = Object.entries(last.week.refusals).sort((a, b) => b[1] - a[1]);
  const totalRefusals = refusals.reduce((n, [, v]) => n + v, 0);
  const top = refusals[0] ? REFUSAL_REASONS.find((r) => r.key === refusals[0][0])?.label ?? "Autre" : null;
  const c = current.objectives;
  const html = [
    h2("La semaine dernière"),
    bar("Démos", last.week.demos, o.demos),
    bar("Appels", last.week.calls, o.calls),
    bar("Décrochés", last.week.reached, o.reached),
    bar("Mails", last.week.mails, o.mails),
    bar("Réponses", last.week.replies, o.replies),
    h2("Tes taux (4 semaines)"),
    p(`Appels décrochés <b>${pctOf(current.rates.reach)}</b> · démo par conversation <b>${pctOf(current.rates.callDemo)}</b> · réponses aux mails <b>${pctOf(current.rates.reply)}</b> · démo par réponse <b>${pctOf(current.rates.mailDemo)}</b>`),
    ...(top ? [p(`Objection n°1 : <b>${esc(top)}</b> (${refusals[0][1]} sur ${totalRefusals} refus)`)] : []),
    ...(last.insights.length ? [h2("À travailler"), ...last.insights.map((t) => p(`• ${esc(t)}`))] : []),
    h2("Cette semaine"),
    p(`Objectif : <b>${c.demos} démo${c.demos > 1 ? "s" : ""}</b>, soit environ <b>${c.calls} appels</b> et <b>${c.mails} mails</b> d'après tes taux${current.today.calls + current.today.mails > 0 ? ` (aujourd'hui : ${current.today.calls} appels, ${current.today.mails} mails)` : ""}.`),
    p(link("/semaine", "Voir ma semaine dans le CRM")),
  ].join("");
  const text = [
    "La semaine dernière",
    `- Démos : ${last.week.demos}/${o.demos}`,
    `- Appels : ${last.week.calls}/${o.calls} · décrochés : ${last.week.reached}/${o.reached}`,
    `- Mails : ${last.week.mails}/${o.mails} · réponses : ${last.week.replies}/${o.replies}`,
    `Tes taux (4 semaines) : décroché ${pctOf(current.rates.reach)}, démo par conversation ${pctOf(current.rates.callDemo)}, réponses ${pctOf(current.rates.reply)}, démo par réponse ${pctOf(current.rates.mailDemo)}`,
    ...(top ? [`Objection n°1 : ${top} (${refusals[0][1]} sur ${totalRefusals} refus)`] : []),
    ...(last.insights.length ? ["", "À travailler", ...last.insights.map((t) => `- ${t}`)] : []),
    "",
    `Cette semaine : ${c.demos} démo(s), environ ${c.calls} appels et ${c.mails} mails.`,
    `${APP_URL}/semaine`,
  ].join("\n");
  return { html, text };
}

/**
 * Rapport du lundi matin (vercel.json) : chaque commercial reçoit sa semaine passée et ses objectifs de la semaine (page Semaine) ;
 * les administrateurs reçoivent en plus le tableau de l'équipe, les deals qui stagnent et le test d'objets. Remplace le récap du vendredi.
 */
export async function buildMondayReports(now = new Date()): Promise<{ to: string; report: Report }[]> {
  const users = await prisma.user.findMany({ where: { email: { not: null } }, orderBy: { createdAt: "asc" }, select: { id: true, displayName: true, email: true, role: true } });
  if (!users.length) return [];
  const people = users.map((u) => ({ id: u.id, displayName: u.displayName }));
  const [last, current] = await Promise.all([weeklyReview(people, subWeeks(now, 1)), weeklyReview(people, now)]);
  const lastWeek = periodRange("WEEK", subWeeks(now, 1));
  const range = `du ${format(lastWeek.start, "d MMM", { locale: fr })} au ${format(lastWeek.end, "d MMM yyyy", { locale: fr })}`;
  // A prospecté ces 5 dernières semaines (ou déjà cette semaine) : il reçoit sa partie personnelle.
  const active = (i: number) =>
    last[i].history.calls + last[i].history.mails + last[i].week.calls + last[i].week.mails + last[i].week.demos + current[i].week.calls + current[i].week.mails > 0;

  // Partie équipe (administrateurs) : une ligne par commercial actif, deals qui stagnent, test d'objets.
  const teamRows = users.map((u, i) => ({ u, i })).filter(({ i }) => active(i));
  const stale = (await Promise.all(users.map(async (u) => (await staleDeals(u.id)).map((d) => ({ ...d, owner: u.displayName }))))).flat();
  const subjects = await subjectTestReport(lastWeek.start);
  const teamHtml = [
    h2("L'équipe la semaine dernière"),
    `<table style="width:100%;border-collapse:collapse;font-size:13px"><tr style="color:#64748b;text-align:left"><th style="padding:4px">Qui</th><th>Démos</th><th>Appels</th><th>Décrochés</th><th>Mails</th><th>Réponses</th></tr>${teamRows
      .map(({ u, i }) => {
        const w = last[i].week;
        const o = last[i].objectives;
        return `<tr style="border-top:1px solid #e2e8f0"><td style="padding:4px">${esc(u.displayName)}</td><td>${w.demos}/${o.demos}</td><td>${w.calls}/${o.calls}</td><td>${w.reached}</td><td>${w.mails}/${o.mails}</td><td>${w.replies}</td></tr>`;
      })
      .join("")}</table>`,
    h2(`Deals qui stagnent (rien depuis ${STALE_DAYS} jours ouvrés, ${TRIAL_STALE_DAYS} en test)`),
    stale.length ? stale.map((d) => p(`${link(`/companies/${d.id}`, d.name)} · ${esc(statusName(d.status))} · ${esc(d.owner)}`)).join("") : p("Aucun, bravo."),
    ...(subjects ? [h2("Test d’objets de mail"), p(esc(subjects.headline)), subjectTable(subjects.stats)] : []),
  ].join("");
  const teamText = [
    "L'équipe la semaine dernière",
    ...teamRows.map(({ u, i }) => `- ${u.displayName} : ${last[i].week.demos}/${last[i].objectives.demos} démo(s), ${last[i].week.calls} appels, ${last[i].week.mails} mails`),
    `Deals qui stagnent : ${stale.length ? stale.map((d) => `${d.name} (${d.owner})`).join(", ") : "aucun"}`,
  ].join("\n");

  const out: { to: string; report: Report }[] = [];
  users.forEach((u, i) => {
    const admin = u.role !== "RESTRICTED";
    const mine = active(i) ? personalPart(last[i], current[i]) : null;
    if (!mine && !admin) return;
    const html = layout(`Ta semaine, ${u.displayName} — ${range}`, [mine?.html ?? "", admin ? teamHtml : ""].join(""));
    const text = [`Ta semaine, ${u.displayName} — ${range}`, "", mine?.text ?? "", admin ? `\n${teamText}` : "", "", APP_URL].join("\n");
    out.push({ to: u.email!, report: { subject: `Ta semaine de prospection — ${range}`, text, html } });
  });
  return out;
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

import { addDays, addWeeks, endOfDay, format, isWeekend, startOfDay, subDays, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { calendarEntryTypeLabels, statusName } from "@/lib/labels";
import { dueByChannel } from "@/lib/dayPlan";
import { isOffDay } from "@/lib/dates";
import { sendMessage } from "@/lib/gmail";
import { hasGmailAccess } from "@/lib/google";
import { isSmtpConfigured, sendMail } from "@/lib/mail";
import { getCallSlots } from "@/lib/callSlotSettings";
import { staleDeals, STALE_DAYS, TRIAL_STALE_DAYS } from "@/lib/staleDeals";
import { REFUSAL_REASONS, REPLY_NOTE_PREFIX } from "@/lib/outcomes";
import { DEFAULTS, REASON_TEMPLATE, weekOf, weeklyReview, type Funnel, type PersonWeek, type Rates } from "@/lib/weekly";
import { MIN_SENT_TO_DECIDE, bestIndex, getSubjectTest, pct, subjectTestStats, type SubjectStat } from "@/lib/subjectTest";

const APP_URL = process.env.APP_URL || "https://crm.parcel-ia.com";
type Report = { subject: string; text: string; html: string };

// ---------- Mise en page des mails (styles en ligne : Gmail ignore les feuilles de style) ----------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const h2 = (t: string) => `<h2 style="font-size:15px;margin:24px 0 8px;color:#0f172a">${esc(t)}</h2>`;
const h3 = (t: string) => `<h3 style="font-size:14px;margin:16px 0 6px;color:#0f172a">${esc(t)}</h3>`;
const p = (t: string) => `<p style="margin:4px 0;color:#334155">${t}</p>`;
const link = (path: string, label: string) => `<a href="${APP_URL}${path}" style="color:#1e40af">${esc(label)}</a>`;
const tiles = (items: { label: string; value: number; before?: number }[]) =>
  `<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:separate;border-spacing:6px"><tr>${items
    .map((i) => {
      const trend = i.before == null ? "" : i.value > i.before ? ` <span style="color:#047857">▲ ${i.value - i.before}</span>` : i.value < i.before ? ` <span style="color:#b91c1c">▼ ${i.before - i.value}</span>` : "";
      return `<td style="background:#f1f5f9;border-radius:8px;padding:10px;text-align:center"><div style="font-size:22px;font-weight:700;color:#0f172a">${i.value}</div><div style="font-size:12px;color:#475569">${esc(i.label)}${trend}</div></td>`;
    })
    .join("")}</tr></table>`;
/** Tableau : en-têtes en texte, cellules en HTML déjà échappé. */
const table = (head: string[], rows: string[][]) =>
  `<table style="width:100%;border-collapse:collapse;font-size:13px;margin:4px 0"><tr style="color:#64748b;text-align:left">${head
    .map((h) => `<th style="padding:4px 6px;font-weight:600">${esc(h)}</th>`)
    .join("")}</tr>${rows.map((r) => `<tr style="border-top:1px solid #e2e8f0">${r.map((c) => `<td style="padding:4px 6px">${c}</td>`).join("")}</tr>`).join("")}</table>`;
const layout = (title: string, body: string) =>
  `<div style="font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;max-width:640px;margin:0 auto;padding:16px;color:#0f172a"><h1 style="font-size:18px;margin:0 0 4px">${esc(title)}</h1>${body}<p style="margin:24px 0 0;font-size:12px;color:#64748b">${link("/", "Ouvrir le CRM")}</p></div>`;

// ---------- Rapport du lundi : un seul mail pour l'équipe, depuis la boîte Gmail choisie ----------

export const REPORT_SENDER_KEY = "weekly-report-sender";
export const REPORT_TO_KEY = "weekly-report-to";

/**
 * Vidéos YouTube en français par sujet difficile (liens vérifiés le 18/10/2026), avec une recherche YouTube du sujet si l'une disparaît.
 * Clés : sujets du rapport, et motifs de refus (REFUSAL_REASONS) pour l'objection n°1.
 */
const TOPICS: Record<string, { title: string; search: string; videos: { id: string; title: string; channel: string }[] }> = {
  regularite: {
    title: "Tenir le volume chaque jour",
    search: "organiser sa prospection commerciale time blocking",
    videos: [
      { id: "h-F2BDYhpHY", title: "Comment organiser sa prospection commerciale ?", channel: "Monsieur Lead" },
      { id: "pKxNNWTFn1Y", title: "Le time blocking pour gérer son temps efficacement", channel: "L'orga de Miléna" },
    ],
  },
  decroche: {
    title: "Faire décrocher et passer le barrage",
    search: "prospection téléphonique passer le barrage secrétaire",
    videos: [
      { id: "LYq600ooOLo", title: "Comment passer le barrage secrétaire ?", channel: "La Strat" },
      { id: "ddgXpHSErEc", title: "Accéder aux décideurs malgré les « gatekeepers » (8 méthodes)", channel: "Katana - Quentin Despas" },
    ],
  },
  demoTel: {
    title: "Obtenir la démo au téléphone",
    search: "cold call B2B accroche obtenir un rendez-vous",
    videos: [
      { id: "4LijEeXfK2c", title: "Prospection téléphonique : méthode en 5 étapes (exemples B2B + script)", channel: "Katana - Quentin Despas" },
      { id: "fzAPlmYx2rc", title: "4 techniques pour décrocher des rendez-vous au téléphone", channel: "Thierry Friquet" },
      { id: "c_FmkhNTmww", title: "Un bon argumentaire téléphonique en 9 étapes", channel: "Technique de Vente Edition" },
    ],
  },
  mails: {
    title: "Des mails qui obtiennent des réponses",
    search: "cold email B2B taux de réponse",
    videos: [
      { id: "-LFkqXzCJ6k", title: "Comment écrire un bon cold email qui convertit (partie 1)", channel: "Niels d'Emelia" },
      { id: "qVm-S4KOHCA", title: "Un taux d'ouverture record pour vos cold emails (+ objets)", channel: "Morgann Dawance - Leadix" },
      { id: "NRhN3yrpcoQ", title: "Cold email ultra personnalisé avec Claude", channel: "Niels d'Emelia" },
    ],
  },
  reponseRdv: {
    title: "Transformer une réponse en rendez-vous",
    search: "obtenir un rendez-vous commercial prospect intéressé",
    videos: [
      { id: "2nWCeRAoEJk", title: "Garder la main : réussir à obtenir un rendez-vous commercial", channel: "Cornak" },
      { id: "WnndbZn3tmI", title: "7 règles en béton de prise de rendez-vous par téléphone", channel: "Es sense" },
    ],
  },
  EQUIPPED: {
    title: "Objection « on a déjà une solution »",
    search: "objection déjà un prestataire vente B2B",
    videos: [
      { id: "5yKQqLR2Wkw", title: "Répondre aux objections en 3 étapes", channel: "Jean-Pierre Giraud" },
      { id: "MkvZEN2VlmA", title: "Gérer les objections en prospection téléphonique (exemples concrets)", channel: "Damien Smagghe - Maestro" },
      { id: "7igPtL-B3bc", title: "Méthode CRAC : traiter les objections en 4 étapes", channel: "Technique de Vente Edition" },
    ],
  },
  BUDGET: {
    title: "Objection « pas le budget »",
    search: "objection pas le budget vente B2B",
    videos: [
      { id: "gnCio1Dqv0c", title: "Que répondre à « Je n'ai pas le budget »", channel: "Technique de Vente Edition" },
      { id: "znJdCSoqHiU", title: "« C'est trop cher ! » Comment éviter l'objection prix", channel: "Technique de Vente Edition" },
    ],
  },
  TIMING: {
    title: "Objection « pas le moment »",
    search: "objection pas le temps rappelez-moi prospection",
    videos: [
      { id: "Rr8ArU6Svt0", title: "« Je n'ai pas de besoin ou de temps »", channel: "Cornak" },
      { id: "q2CEPC486_c", title: "Objections téléphoniques ? Arrêtez de vous faire rejeter !", channel: "Cercle de Wallonie-Bruxelles" },
    ],
  },
  WRONG_PERSON: {
    title: "Atteindre le bon interlocuteur",
    search: "trouver le décideur prospection B2B",
    videos: [{ id: "ddgXpHSErEc", title: "Accéder aux décideurs malgré les « gatekeepers » (8 méthodes)", channel: "Katana - Quentin Despas" }],
  },
  OTHER: {
    title: "Traiter les objections",
    search: "traiter les objections prospection téléphonique",
    videos: [
      { id: "Y7hfpsalcdk", title: "Téléphone commercial : traiter les objections", channel: "Facilitez-vous le commerce !" },
      { id: "5yKQqLR2Wkw", title: "Répondre aux objections en 3 étapes", channel: "Jean-Pierre Giraud" },
    ],
  },
};
/** Sujet à travailler quand un taux est le plus bas face à son repère. */
const RATE_TOPIC: Record<Exclude<keyof Rates, "callShare">, string> = { reach: "decroche", callDemo: "demoTel", reply: "mails", mailDemo: "reponseRdv" };

const pctOf = (n: number) => `${Math.round(n * 100)} %`;
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
const andList = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}` : (items[0] ?? ""));
const range = (w: { start: Date; end: Date }) => `${format(w.start, "d MMM", { locale: fr })} au ${format(w.end, "d MMM yyyy", { locale: fr })}`;
const workdaysOf = (w: { start: Date }) => [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(w.start, i)).filter((d) => !isOffDay(d)).length;

/**
 * Qui envoie et qui reçoit le rapport du lundi (Gestion › Cycle de vente) : la boîte Gmail choisie, sinon celle du premier
 * administrateur qui l'a connectée ; les destinataires choisis, sinon l'expéditeur et ceux qui ont prospecté ces 5 dernières semaines.
 */
export async function reportSetup(now = new Date()) {
  const [users, settings, accounts, recent] = await Promise.all([
    prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, displayName: true, email: true, role: true } }),
    prisma.setting.findMany({ where: { key: { in: [REPORT_SENDER_KEY, REPORT_TO_KEY] } } }),
    prisma.googleAccount.findMany({ where: { purpose: "MAIL" }, select: { userId: true, scope: true, email: true } }),
    prisma.calendarEntry.groupBy({
      by: ["ownerId"],
      where: { status: "DONE", type: { in: ["CALL", "EMAIL", "FOLLOW_UP"] }, completedAt: { gte: subWeeks(now, 5) }, ownerId: { not: null } },
      _count: true,
    }),
  ]);
  const saved = (key: string) => settings.find((s) => s.key === key)?.value;
  const gmail = new Map(accounts.filter(hasGmailAccess).map((a) => [a.userId, a.email]));
  const sender = users.find((u) => u.id === saved(REPORT_SENDER_KEY) && gmail.has(u.id)) ?? users.find((u) => u.role !== "RESTRICTED" && gmail.has(u.id)) ?? null;
  const active = new Set(recent.map((r) => r.ownerId!));
  const chosen = saved(REPORT_TO_KEY)?.split(",").filter(Boolean);
  const to = users.filter((u) => u.email && (chosen?.length ? chosen.includes(u.id) : u.id === sender?.id || active.has(u.id)));
  return { users, active, to, chosenTo: !!chosen?.length, sender: sender && { id: sender.id, displayName: sender.displayName, address: gmail.get(sender.id) ?? null } };
}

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

type Company = { id: string; name: string };
/** Le détail de la semaine d'une personne, en plus de son entonnoir : jour par jour, démos obtenues, démos déjà prévues, réponses à traiter. */
type Detail = { days: { day: Date; calls: number; mails: number }[]; demos: { company: Company; at: Date }[]; upcoming: { company: Company | null; title: string | null; at: Date }[]; pendingReplies: number };
type Advice = { text: string; topic?: string };

/** Points à améliorer, chiffrés, et le sujet de vidéos qui va avec. `next` porte les taux des 4 semaines qui finissent par la semaine passée. */
function adviceFor(last: PersonWeek, next: PersonWeek, d: Detail, slots: string, workdays: number): Advice[] {
  const out: Advice[] = [];
  const w = last.week;
  const o = last.objectives;
  const n = next.objectives;
  const perDay = (v: number) => Math.ceil(v / Math.max(1, workdays));
  if (w.demos > 0 && w.demos >= o.demos) out.push({ text: `Objectif de démos atteint (${w.demos}/${o.demos}) : même rythme cette semaine.` });
  const worked = d.days.filter((x) => x.calls + x.mails > 0);
  if (!worked.length) out.push({ text: "Aucun appel ni mail enregistré la semaine dernière.", topic: "regularite" });
  else {
    if (w.calls < o.calls)
      out.push({ text: `Appels : ${w.calls} sur ${o.calls} visés. Cette semaine : ${perDay(n.calls)} appels par jour ouvré${slots ? `, pendant les créneaux ${slots}` : ""}.`, topic: w.calls < o.calls * 0.7 ? "regularite" : undefined });
    if (w.mails < o.mails) out.push({ text: `Mails : ${w.mails} sur ${o.mails} visés. Cette semaine : ${perDay(n.mails)} mails par jour ouvré, envoyés en début de matinée.`, topic: w.mails < o.mails * 0.7 ? "regularite" : undefined });
    const idle = d.days.filter((x) => !isOffDay(x.day) && x.calls + x.mails === 0).map((x) => format(x.day, "EEEE", { locale: fr }));
    if (idle.length) out.push({ text: `Aucune prospection ${andList(idle)} : un peu chaque jour rapporte plus qu'une grosse journée.`, topic: "regularite" });
  }
  const r = next.rates;
  const real = next.realRates;
  if (real.reach && r.reach < 0.15)
    out.push({ text: `Décrochés : ${pctOf(r.reach)} des appels sur 4 semaines (repère ${pctOf(DEFAULTS.reach)}). Mobiles et lignes directes d'abord, pendant les créneaux ; rappelle à une autre heure ceux qui ne décrochent pas.`, topic: "decroche" });
  if (real.callDemo && r.callDemo < 0.08)
    out.push({ text: `Démo par conversation : ${pctOf(r.callDemo)} (repère ${pctOf(DEFAULTS.callDemo)}). Parle de leur service client dès l'accroche, puis propose deux créneaux précis plutôt que « quand vous voulez ».`, topic: "demoTel" });
  if (real.reply && r.reply < 0.02)
    out.push({ text: `Réponses aux mails : ${pctOf(r.reply)} (repère ${pctOf(DEFAULTS.reply)}). Écris à une personne nommée, lance la personnalisation IA sur la fiche et tiens en 5 lignes.`, topic: "mails" });
  if (real.mailDemo && r.mailDemo < 0.2)
    out.push({ text: `Démo par réponse : ${pctOf(r.mailDemo)} (repère ${pctOf(DEFAULTS.mailDemo)}). Réponds dans l'heure avec ton lien Calendly et deux créneaux.`, topic: "reponseRdv" });
  // Objection n°1 sur 5 semaines (la semaine passée et les 4 d'avant).
  const refusals: Record<string, number> = { ...last.history.refusals };
  for (const [k, v] of Object.entries(w.refusals)) refusals[k] = (refusals[k] ?? 0) + v;
  const sorted = Object.entries(refusals).sort((a, b) => b[1] - a[1]);
  const total = sorted.reduce((s, [, v]) => s + v, 0);
  if (total >= 3 && sorted[0][1] / total >= 0.3) {
    const [key, count] = sorted[0];
    const label = REFUSAL_REASONS.find((x) => x.key === key)?.label ?? "Autre";
    out.push({ text: `Objection n°1 : ${label} (${count} refus sur ${total} en 5 semaines)${REASON_TEMPLATE[key] ? ` : réponds avec le modèle ${REASON_TEMPLATE[key]}` : ""}.`, topic: TOPICS[key] ? key : undefined });
  }
  if (d.pendingReplies) out.push({ text: `${plural(d.pendingReplies, "réponse")} de prospect à traiter, en premier ce matin.` });
  return out;
}

/**
 * Sujets de vidéos d'une personne : ceux des points à améliorer, plus l'étape la plus faible face à son repère
 * (taux des 4 semaines, sinon ceux de la semaine passée dès 5 tentatives ; à défaut, obtenir la démo au téléphone).
 */
function topicsOf(advice: Advice[], last: PersonWeek, next: PersonWeek): string[] {
  const w = last.week;
  const weekRate = { reach: [w.reached, w.calls], callDemo: [w.callDemos, w.reached], reply: [w.replies, w.mails], mailDemo: [w.mailDemos, w.replies] };
  const scores = (Object.keys(RATE_TOPIC) as (keyof typeof RATE_TOPIC)[]).flatMap((k) => {
    if (next.realRates[k]) return [{ k, score: next.rates[k] / DEFAULTS[k] }];
    const [num, den] = weekRate[k];
    return den >= 5 ? [{ k, score: num / den / DEFAULTS[k] }] : [];
  });
  const weakest = scores.filter((s) => s.score < 1).sort((a, b) => a.score - b.score)[0];
  const topics = [...advice.map((a) => a.topic), weakest ? RATE_TOPIC[weakest.k] : null].filter((t): t is string => !!t);
  return [...new Set(topics.length ? topics : ["demoTel"])];
}

const ROWS: [string, Exclude<keyof Funnel, "refusals">, Exclude<keyof PersonWeek["objectives"], "override"> | null][] = [
  ["Démos planifiées", "demos", "demos"],
  ["Appels", "calls", "calls"],
  ["Décrochés", "reached", "reached"],
  ["Démos obtenues au téléphone", "callDemos", null],
  ["Mails envoyés", "mails", "mails"],
  ["Réponses", "replies", "replies"],
  ["Démos obtenues par mail", "mailDemos", null],
];
const RATE_ROWS: [string, Exclude<keyof Funnel, "refusals">, Exclude<keyof Funnel, "refusals">, keyof typeof RATE_TOPIC][] = [
  ["Décroché", "reached", "calls", "reach"],
  ["Démo par conversation", "callDemos", "reached", "callDemo"],
  ["Réponse aux mails", "replies", "mails", "reply"],
  ["Démo par réponse", "mailDemos", "replies", "mailDemo"],
];

/** Partie d'une personne : bilan chiffré, taux, jour par jour, démos, refus, points à améliorer, objectifs de la semaine. */
function personPart(last: PersonWeek, next: PersonWeek, d: Detail, advice: Advice[], nextWeek: { start: Date; end: Date }, workdays: number) {
  const w = last.week;
  const prev = last.previous;
  const o = last.objectives;
  const n = next.objectives;
  const perDay = (v: number) => Math.ceil(v / Math.max(1, workdays));
  const done = (v: number, target: number | null) =>
    target == null ? String(v) : `<b style="color:${v >= target ? "#047857" : v < target / 2 ? "#b91c1c" : "#0f172a"}">${v}</b>${v >= target ? " ✓" : ""}`;
  const rate = (num: number, den: number) => (den ? pctOf(num / den) : "—");
  const days = d.days.filter((x) => !isWeekend(x.day) || x.calls + x.mails > 0);
  const refusals = Object.entries(w.refusals).sort((a, b) => b[1] - a[1]);
  const refusalText = refusals.map(([k, v]) => `${REFUSAL_REASONS.find((x) => x.key === k)?.label ?? "Autre"} ${v}`).join(" · ");
  const demoList = d.demos.map((x) => `${link(`/companies/${x.company.id}`, x.company.name)} (${format(x.at, "EEE d", { locale: fr })})`).join(", ");
  const upcoming = d.upcoming.map((x) => `${x.company ? link(`/companies/${x.company.id}`, x.company.name) : esc(x.title ?? "Démo")} (${format(x.at, "EEE d 'à' HH:mm", { locale: fr })})`).join(", ");
  const objective =
    `<b>${plural(n.demos, "démo")}</b>${n.override ? " (objectif fixé par un administrateur)" : ""} : environ <b>${n.calls} appels</b> (${perDay(n.calls)} par jour ouvré) pour ${n.reached} décrochés, ` +
    `et <b>${n.mails} mails</b> (${perDay(n.mails)} par jour ouvré) pour ${n.replies} réponses.`;

  const html = [
    h2(last.name),
    h3("Bilan de la semaine"),
    table(
      ["", "Réalisé", "Objectif", "Semaine d'avant"],
      ROWS.map(([label, k, ok]) => [esc(label), done(w[k], ok ? o[ok] : null), ok ? String(o[ok]) : "—", String(prev[k])]),
    ),
    table(
      ["Taux", "Semaine", "4 semaines", "Repère"],
      RATE_ROWS.map(([label, num, den, k]) => [esc(label), rate(w[num], w[den]), next.realRates[k] ? pctOf(next.rates[k]) : "volume faible", pctOf(DEFAULTS[k])]),
    ),
    table(
      ["", ...days.map((x) => format(x.day, "EEE d", { locale: fr }))],
      [
        ["Appels", ...days.map((x) => (isOffDay(x.day) && !x.calls ? "férié" : String(x.calls)))],
        ["Mails", ...days.map((x) => (isOffDay(x.day) && !x.mails ? "—" : String(x.mails)))],
      ],
    ),
    p(`Démos obtenues : ${demoList || "aucune"}`),
    ...(refusalText ? [p(`Refus : ${esc(refusalText)}`)] : []),
    h3("À améliorer"),
    ...(advice.length ? advice.map((a) => p(`• ${esc(a.text)}`)) : [p("Rien de bloquant : garde le rythme.")]),
    h3(`Objectifs du ${range(nextWeek)}`),
    p(objective),
    ...(upcoming ? [p(`Démos déjà prévues : ${upcoming}`)] : []),
  ].join("");

  const text = [
    `== ${last.name} ==`,
    "Bilan de la semaine (réalisé / objectif, semaine d'avant)",
    ...ROWS.map(([label, k, ok]) => `- ${label} : ${w[k]}${ok ? `/${o[ok]}` : ""} (${prev[k]})`),
    `Taux de la semaine : ${RATE_ROWS.map(([label, num, den]) => `${label.toLowerCase()} ${rate(w[num], w[den])}`).join(", ")}`,
    `Jour par jour : ${days.map((x) => `${format(x.day, "EEE", { locale: fr })} ${x.calls} appels/${x.mails} mails`).join(" · ")}`,
    `Démos obtenues : ${d.demos.map((x) => x.company.name).join(", ") || "aucune"}`,
    ...(refusalText ? [`Refus : ${refusalText}`] : []),
    "",
    "À améliorer",
    ...(advice.length ? advice.map((a) => `- ${a.text}`) : ["- Rien de bloquant : garde le rythme."]),
    "",
    `Objectifs du ${range(nextWeek)} : ${n.demos} démo(s), environ ${n.calls} appels (${perDay(n.calls)}/jour) et ${n.mails} mails (${perDay(n.mails)}/jour).`,
  ].join("\n");
  return { html, text };
}

/**
 * Rapport du lundi (vercel.json) : un seul mail pour l'équipe, envoyé depuis la boîte Gmail choisie (Gestion › Cycle de vente).
 * Pour chaque personne qui prospecte : bilan chiffré de la semaine passée (objectifs, semaine d'avant, taux, jour par jour, démos, refus),
 * points à améliorer, objectifs de la semaine ; puis des vidéos YouTube sur les sujets difficiles, les deals qui stagnent et le test d'objets.
 * Le week-end, la « semaine passée » est celle qui s'achève (aperçu ou envoi manuel du dimanche).
 */
export async function buildMondayReport(now = new Date()) {
  const setup = await reportSetup(now);
  const reviewed = isWeekend(now) ? now : subWeeks(now, 1);
  const week = weekOf(reviewed);
  const nextWeek = weekOf(addWeeks(reviewed, 1));
  const workdays = workdaysOf(nextWeek);
  const people = setup.users.filter((u) => setup.active.has(u.id)).map((u) => ({ id: u.id, displayName: u.displayName }));
  const ids = people.map((u) => u.id);

  const [last, next, tasks, demos, upcoming, pending, slots, subjects, stale] = await Promise.all([
    weeklyReview(people, reviewed),
    weeklyReview(people, nextWeek.start),
    prisma.calendarEntry.findMany({
      where: { status: "DONE", ownerId: { in: ids }, completedAt: { gte: week.start, lte: week.end }, type: { in: ["CALL", "EMAIL", "FOLLOW_UP"] } },
      select: { ownerId: true, type: true, outcome: true, completedAt: true },
    }),
    prisma.statusChange.findMany({
      where: { status: "DEMO_SCHEDULED", userId: { in: ids }, createdAt: { gte: week.start, lte: week.end } },
      orderBy: { createdAt: "asc" },
      select: { userId: true, createdAt: true, company: { select: { id: true, name: true } } },
    }),
    prisma.calendarEntry.findMany({
      where: { type: "DEMO", status: "PLANNED", ownerId: { in: ids }, date: { gte: nextWeek.start, lte: nextWeek.end } },
      orderBy: { date: "asc" },
      select: { ownerId: true, date: true, title: true, company: { select: { id: true, name: true } } },
    }),
    prisma.calendarEntry.groupBy({ by: ["ownerId"], where: { status: "PLANNED", ownerId: { in: ids }, notes: { startsWith: REPLY_NOTE_PREFIX } }, _count: true }),
    getCallSlots(),
    subjectTestReport(week.start),
    Promise.all(setup.users.map(async (u) => (await staleDeals(u.id)).map((x) => ({ ...x, owner: u.displayName })))).then((l) => l.flat()),
  ]);
  const slotText = andList(slots.map((s) => `${s.start}–${s.end}`));

  const topics = new Map<string, string[]>();
  const parts = people.map((u, i) => {
    const detail: Detail = {
      days: [0, 1, 2, 3, 4, 5, 6].map((k) => {
        const day = addDays(week.start, k);
        const mine = tasks.filter((t) => t.ownerId === u.id && startOfDay(t.completedAt!).getTime() === day.getTime());
        return { day, calls: mine.filter((t) => t.type === "CALL").length, mails: mine.filter((t) => t.type !== "CALL" && t.outcome === "SENT").length };
      }),
      demos: demos.filter((x) => x.userId === u.id).map((x) => ({ company: x.company, at: x.createdAt })),
      upcoming: upcoming.filter((x) => x.ownerId === u.id).map((x) => ({ company: x.company, title: x.title, at: x.date })),
      pendingReplies: pending.find((x) => x.ownerId === u.id)?._count ?? 0,
    };
    const advice = adviceFor(last[i], next[i], detail, slotText, workdays);
    for (const t of topicsOf(advice, last[i], next[i])) topics.set(t, [...(topics.get(t) ?? []), u.displayName]);
    return personPart(last[i], next[i], detail, advice, nextWeek, workdays);
  });

  const team = (f: (p: PersonWeek) => number) => last.reduce((s, x) => s + f(x), 0);
  const names = andList(setup.to.map((u) => u.displayName));
  const videoTopics = [...topics].slice(0, 4);
  const youtube = (id: string) => `https://www.youtube.com/watch?v=${id}`;
  const search = (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  const title = `Bilan prospection du ${range(week)}`;

  const html = layout(title, [
    p(`Bonjour ${esc(names || "l'équipe")}, voici le bilan de la semaine passée, les objectifs de la semaine et ce qu'il faut travailler.`),
    ...(people.length
      ? [
          h2("L'équipe"),
          tiles([
            { label: "Démos", value: team((x) => x.week.demos), before: team((x) => x.previous.demos) },
            { label: "Appels", value: team((x) => x.week.calls), before: team((x) => x.previous.calls) },
            { label: "Décrochés", value: team((x) => x.week.reached), before: team((x) => x.previous.reached) },
            { label: "Mails", value: team((x) => x.week.mails), before: team((x) => x.previous.mails) },
            { label: "Réponses", value: team((x) => x.week.replies), before: team((x) => x.previous.replies) },
          ]),
          p(`<span style="font-size:12px;color:#64748b">▲▼ : écart avec la semaine d'avant.</span>`),
          ...parts.map((x) => x.html),
          h2("Vidéos pour progresser"),
          ...videoTopics.map(([key, who]) => {
            const t = TOPICS[key];
            return `<div style="margin:10px 0"><div style="font-weight:600;color:#0f172a">${esc(t.title)} <span style="font-weight:400;color:#64748b">· pour ${esc(andList(who))}</span></div>${t.videos
              .map((v) => `<div style="margin:2px 0;color:#334155">▶ <a href="${youtube(v.id)}" style="color:#1e40af">${esc(v.title)}</a> <span style="color:#64748b">· ${esc(v.channel)}</span></div>`)
              .join("")}<div style="font-size:12px;margin-top:2px"><a href="${search(t.search)}" style="color:#64748b">Plus de vidéos sur ce sujet</a></div></div>`;
          }),
        ]
      : [p("Aucune prospection enregistrée ces 5 dernières semaines.")]),
    h2(`Deals qui stagnent (rien depuis ${STALE_DAYS} jours ouvrés, ${TRIAL_STALE_DAYS} en test)`),
    stale.length ? stale.map((x) => p(`${link(`/companies/${x.id}`, x.name)} · ${esc(statusName(x.status))} · ${esc(x.owner)}`)).join("") : p("Aucun, bravo."),
    ...(subjects ? [h2("Test d’objets de mail"), p(esc(subjects.headline)), subjectTable(subjects.stats)] : []),
    p(link("/semaine", "Voir la semaine dans le CRM")),
  ].join(""));

  const text = [
    title,
    "",
    `Équipe : ${team((x) => x.week.demos)} démo(s), ${team((x) => x.week.calls)} appels, ${team((x) => x.week.reached)} décrochés, ${team((x) => x.week.mails)} mails, ${team((x) => x.week.replies)} réponses.`,
    "",
    ...parts.map((x) => `${x.text}\n`),
    ...(videoTopics.length ? ["Vidéos pour progresser", ...videoTopics.flatMap(([key, who]) => [`${TOPICS[key].title} (pour ${andList(who)})`, ...TOPICS[key].videos.map((v) => `- ${v.title} : ${youtube(v.id)}`)]), ""] : []),
    `Deals qui stagnent : ${stale.length ? stale.map((x) => `${x.name} (${x.owner})`).join(", ") : "aucun"}`,
    "",
    `${APP_URL}/semaine`,
  ].join("\n");

  return {
    senderId: setup.sender?.id ?? null,
    from: setup.sender?.address ?? null,
    to: setup.to.map((u) => u.email!),
    report: { subject: `${title} · objectifs du ${range(nextWeek)}`, text, html } satisfies Report,
  };
}

/** Envoie le rapport du lundi depuis la boîte Gmail choisie (il reste dans ses « Envoyés ») ; à défaut, par le SMTP du CRM. */
export async function sendMondayReport(now = new Date()) {
  const r = await buildMondayReport(now);
  if (!r.to.length) return { skipped: "Aucun destinataire avec une adresse email", to: [] as string[] };
  const to = r.to.join(", ");
  let gmailError: string | undefined;
  if (r.senderId) {
    try {
      await sendMessage(r.senderId, { to, subject: r.report.subject, body: r.report.text, html: r.report.html });
      return { sent: r.to.length, via: "gmail", from: r.from, to: r.to };
    } catch (e) {
      gmailError = e instanceof Error ? e.message : String(e);
    }
  }
  if (!isSmtpConfigured()) {
    if (gmailError) throw new Error(`Rapport du lundi : envoi Gmail impossible (${gmailError}) et SMTP non configuré`);
    return { skipped: "Aucun Gmail connecté ni SMTP configuré", to: r.to };
  }
  await sendMail({ to, ...r.report });
  return { sent: r.to.length, via: "smtp", gmailError, to: r.to };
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

// Tests de scénarios du moteur de prospection : appelle les vraies actions serveur (via /api/test/action) sur la base de test,
// puis vérifie en base ce qu'elles ont produit (tâches, historique, statuts, relances, annulation).
// Prérequis : node scripts/testdb.mjs + scripts/dev-test.sh en cours d'exécution (port 3100).

// Fonction pure du score de pertinence (aucune dépendance : Node la lit telle quelle).
import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { scoreCompany } from "../src/lib/relevanceScore.ts";
import { dayShuffle } from "../src/lib/dayShuffle.ts";
// Jours ouvrés : les mêmes fonctions que le serveur (week-ends et jours fériés), pour des tests justes quel que soit le jour où ils tournent.
import { isOffDay, workday as serverWorkday } from "../src/lib/dates.ts";
import { sectorOfNaf } from "../src/lib/entreprisesApi.ts";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3100";
const SECRET = process.env.SESSION_SECRET_TEST ?? "local-test-secret-not-for-production";
process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:54329/crm_test";

const prismaModule = await import("../src/generated/prisma/index.js");
const { PrismaClient } = prismaModule.default ?? prismaModule;
const prisma = new PrismaClient();

const b64url = (bytes) => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sessionCookie(name) {
  const user = await prisma.user.findUniqueOrThrow({ where: { name } });
  const payload = { uid: user.id, name: user.name, displayName: user.displayName, role: user.role, prospects: user.prospects, exp: Date.now() + 3600_000 };
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return `crm_session=${body}.${b64url(new Uint8Array(sig))}`;
}

let failures = 0;
let passes = 0;
const ok = (msg) => {
  passes++;
  console.log(`  ✓ ${msg}`);
};
const fail = (msg) => {
  failures++;
  console.log(`  ✗ ${msg}`);
};
const check = (cond, msg, detail = "") => (cond ? ok(msg) : fail(`${msg}${detail ? ` — ${detail}` : ""}`));

let cookie = "";
/** Appelle une action serveur ; `form(obj)` passe un FormData. */
async function act(action, ...args) {
  const res = await fetch(`${BASE}/api/test/action`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ action, args }),
    signal: AbortSignal.timeout(120_000),
  });
  if (res.status === 404) throw new Error("Harnais /api/test/action indisponible (serveur de test sur la base locale ?)");
  return res.json();
}
const form = (obj = {}) => ({ __form: obj });

const PREFIX = "Flow ";
const day = (offset, hour = 9, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, minute, 0, 0);
  return d;
};
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** J+n en jours ouvrés (même règle que le serveur : week-ends et jours fériés ne comptent pas, et un jour off passe au jour ouvré suivant). */
const weekend = (d) => d.getDay() === 0 || d.getDay() === 6;
const workday = (offset) => {
  const d = day(0);
  for (let left = offset; left > 0; ) {
    d.setDate(d.getDate() + 1);
    if (!isOffDay(d)) left--;
  }
  while (isOffDay(d)) d.setDate(d.getDate() + 1);
  return d;
};
/** Dans n jours calendaires, puis le jour ouvré suivant si c'est un jour off (pauses du cycle : « cachée 3 semaines »). */
const afterDays = (n) => serverWorkday(day(n));
const sameDay = (a, b) => ymd(new Date(a)) === ymd(new Date(b));

let owner;
// CA de 5 M€ par défaut : Tier 2, le schéma complet.
async function company(name, { relevance = "VERY", contacts = [{ name: "Jean Test", phone: "06 11 22 33 44", isDecisionMaker: true, isPrimary: true }], status = "TO_CALL", revenue = 5_000_000, ...extra } = {}) {
  return prisma.company.create({
    data: { name: `${PREFIX}${name}`, status, relevance, revenue, assignedToId: owner.id, contacts: { create: contacts }, ...extra },
    include: { contacts: { orderBy: { createdAt: "asc" } } },
  });
}
async function task(c, type, { contact = c.contacts[0], date = day(0), ...extra } = {}) {
  return prisma.calendarEntry.create({ data: { companyId: c.id, contactId: contact?.id ?? null, ownerId: owner.id, type, date, ...extra } });
}
const planned = (companyId, where = {}) => prisma.calendarEntry.findMany({ where: { companyId, status: "PLANNED", ...where }, orderBy: { date: "asc" } });
/** Ancienne cadence (tous les canaux dès J0), réglée comme dans Gestion › Cycle de vente pour les scénarios historiques. */
const OLD_DAYS = {
  T1: { COLD_CALL_4: 20, COLD_CALL_5: 21, COLD_CALL_6: 22, WHATSAPP_2: 20, WHATSAPP_3: 21, COLD_CALL: 0, COLD_CALL_2: 3, COLD_CALL_3: 7, WHATSAPP_1: 2, LINKEDIN_1: 0, LINKEDIN_2: 5, LINKEDIN_3: 10, MAIL_1: 0, MAIL_2: 4, MAIL_3: 9, MAIL_4: 14, MAIL_5: 16, MAIL_6: 18, MAIL_7: 20, MAIL_8: 22, MAIL_9: 24 },
  T2: { COLD_CALL_4: 20, COLD_CALL_5: 21, COLD_CALL_6: 22, WHATSAPP_2: 20, WHATSAPP_3: 21, COLD_CALL: 0, COLD_CALL_2: 1, COLD_CALL_3: 3, WHATSAPP_1: 1, LINKEDIN_1: 0, LINKEDIN_2: 3, LINKEDIN_3: 7, MAIL_1: 0, MAIL_2: 2, MAIL_3: 5, MAIL_4: 7, MAIL_5: 9, MAIL_6: 11, MAIL_7: 13, MAIL_8: 15, MAIL_9: 17 },
  T3: { COLD_CALL_4: 20, COLD_CALL_5: 21, COLD_CALL_6: 22, WHATSAPP_2: 20, WHATSAPP_3: 21, COLD_CALL: 0, COLD_CALL_2: 2, COLD_CALL_3: 4, WHATSAPP_1: 1, LINKEDIN_1: 0, LINKEDIN_2: 3, LINKEDIN_3: 7, MAIL_1: 0, MAIL_2: 2, MAIL_3: 5, MAIL_4: 7, MAIL_5: 9, MAIL_6: 11, MAIL_7: 13, MAIL_8: 15, MAIL_9: 17 },
};
const pinOldDays = () => prisma.setting.upsert({ where: { key: "cycle:days" }, create: { key: "cycle:days", value: JSON.stringify(OLD_DAYS) }, update: { value: JSON.stringify(OLD_DAYS) } });

async function main() {
  owner = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  cookie = await sessionCookie("balthazar");
  await prisma.company.deleteMany({ where: { name: { startsWith: PREFIX } } });
  await prisma.dayPlan.deleteMany({});
  // Les scénarios historiques tournent avec l'ancien fonctionnement (tous les canaux en parallèle) ; la cadence est testée à part.
  const savedCadence = await prisma.setting.findUnique({ where: { key: "cadence" } });
  // Et avec l'ancienne cadence (tous les canaux dès J0) ; la cadence par défaut (le mail d'abord) a son propre bloc.
  await pinOldDays();
  // Le serveur de test peut garder d'anciennes connexions après une réinitialisation : on le réveille d'abord.
  for (let i = 0; i < 3; i++) await act("__ping").catch(() => {});

  console.log("Appel : pas de réponse → appel 2 du schéma à J+1, appel noté");
  {
    const c = await company("NoAnswer");
    const t = await task(c, "CALL");
    const r = await act("recordProspectOutcome", t.id, "NO_ANSWER", form());
    check(r.ok, "résultat enregistré", r.error);
    const done = await prisma.calendarEntry.findUnique({ where: { id: t.id } });
    check(done.status === "DONE", "tâche d'origine faite");
    const next = await planned(c.id, { type: "CALL" });
    check(next.length === 1 && next[0].cycleStage === "COLD_CALL_2" && sameDay(next[0].date, workday(1)), "appel 2 du schéma à J+1", JSON.stringify(next.map((n) => [n.cycleStage, ymd(n.date)])));
    const calls = await prisma.interaction.count({ where: { companyId: c.id, type: "CALL" } });
    check(calls === 1, "appel noté dans l'historique");
  }

  console.log("Appel : rappel demandé → appel à la date et à l'heure choisies");
  {
    const c = await company("Callback");
    const t = await task(c, "CALL");
    const when = day(3, 14, 30);
    const r = await act("recordProspectOutcome", t.id, "CALLBACK", form({ date: ymd(when), time: "14:30", note: "Demande de rappeler après sa réunion" }));
    check(r.ok, "résultat enregistré", r.error);
    const next = await planned(c.id, { type: "CALL" });
    const cb = next.find((n) => Math.floor(new Date(n.date).getTime() / 1000) === Math.floor(when.getTime() / 1000));
    check(!!cb, "rappel planifié à 14:30 le jour choisi", JSON.stringify(next.map((n) => n.date)));
    check(!!cb && (cb.notes ?? "").includes("Demande de rappeler"), "consigne du rappel conservée", cb?.notes);
  }

  console.log("Appel : intéressé → démo planifiée, statut « Call de démo planifié », relances annulées");
  {
    const c = await company("Interested");
    const t = await task(c, "CALL");
    const relance = await task(c, "EMAIL", { date: day(2) });
    const when = day(4, 11);
    const r = await act("recordProspectOutcome", t.id, "INTERESTED", form({ date: ymd(when), time: "11:00", minutes: "30" }));
    check(r.ok, "résultat enregistré", r.error);
    const demo = await planned(c.id, { type: "DEMO" });
    check(demo.length === 1 && new Date(demo[0].date).getTime() === when.getTime(), "démo à la date choisie");
    const fresh = await prisma.company.findUnique({ where: { id: c.id } });
    check(fresh.status === "DEMO_SCHEDULED", "statut « Call de démo planifié »", fresh.status);
    check((await prisma.calendarEntry.findUnique({ where: { id: relance.id } })).status === "CANCELLED", "relance mail devenue inutile annulée");
  }

  console.log("Démos (semaine) : une démo décrochée la semaine dernière, notée en retard, compte dans la semaine dernière ; clic → liste");
  {
    const monday = new Date();
    monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const demosList = async () => {
      const html = (await fetch(`${BASE}/`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
      return html.split('data-testid="kpi-demos-list"')[1]?.split("</details>")[0] ?? "";
    };
    const late = await company("DemoSemainePassee");
    const r = await act("recordProspectOutcome", (await task(late, "CALL")).id, "INTERESTED", form({ date: ymd(day(3, 11)), time: "11:00", minutes: "30", bookedWeek: "last" }));
    const lateChange = await prisma.statusChange.findFirst({ where: { companyId: late.id, status: "DEMO_SCHEDULED" } });
    check(r.ok && lateChange && lateChange.createdAt < monday, "« Démo décrochée la semaine dernière » : comptée dans la semaine dernière", JSON.stringify([r.error, lateChange?.createdAt]));
    const now = await company("DemoCetteSemaine");
    await act("recordProspectOutcome", (await task(now, "CALL")).id, "INTERESTED", form({ date: ymd(day(3, 11)), time: "11:00", minutes: "30" }));
    const list = await demosList();
    check(list.includes(`${PREFIX}DemoCetteSemaine`) && !list.includes(`${PREFIX}DemoSemainePassee`), "Ma journée : la liste des démos de la semaine ne montre que celles décrochées cette semaine");
    const change = await prisma.statusChange.findFirst({ where: { companyId: now.id, status: "DEMO_SCHEDULED" } });
    const moved = await act("moveDemoToLastWeek", change.id);
    const after = await prisma.statusChange.findUnique({ where: { id: change.id } });
    check(moved.ok && after.createdAt < monday && !(await demosList()).includes(`${PREFIX}DemoCetteSemaine`), "« Semaine dernière » : une démo notée par erreur cette semaine passe dans la semaine dernière", JSON.stringify([moved.error, after.createdAt]));
  }

  console.log("Démo sans date (« Date pas encore définie ») : comptée, rien à l'agenda, à dater ensuite");
  {
    const c = await company("DemoSansDate");
    const r = await act("recordProspectOutcome", (await task(c, "CALL")).id, "INTERESTED", form({ dateTbd: "on" }));
    const demos = await planned(c.id, { type: "DEMO" });
    const changed = await prisma.statusChange.count({ where: { companyId: c.id, status: "DEMO_SCHEDULED" } });
    check(r.ok && changed === 1 && demos.length === 0 && (await prisma.company.findUnique({ where: { id: c.id } })).status === "DEMO_SCHEDULED", "appel : « Call de démo planifié » compté, aucune démo à l'agenda", JSON.stringify([r.error, changed, demos.length]));
    const d = await company("DemoSansDateStatut");
    const s = await act("changeStatusWithDetails", d.id, "DEMO_SCHEDULED", form({ dateTbd: "on", prepConfirm: "on", prepCall: "on", prepRecap: "on", demoNotes: "Rappelle pour la date" }));
    const open = await prisma.calendarEntry.count({ where: { companyId: d.id, status: "PLANNED", type: { in: ["DEMO", "EMAIL", "CALL", "OTHER"] }, createdAt: { gte: new Date(Date.now() - 60_000) } } });
    const noted = await prisma.interaction.findFirst({ where: { companyId: d.id, content: { startsWith: "Démo décrochée, date pas encore définie" } } });
    check(s.ok && open === 0 && noted, "changement de statut : ni démo ni actions calées sur une date, noté sur la fiche", JSON.stringify([s.error, open]));
  }

  console.log("À appeler : un contact mis de côté depuis sa fiche apparaît dans la liste de Ma journée, puis en sort");
  {
    const c = await company("AAppeler", { contacts: [{ name: "Noé Appel", phone: "0612345678", isPrimary: true }] });
    const contact = await prisma.contact.findFirst({ where: { companyId: c.id } });
    const page = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const panel = async () => (await page("/")).split('data-testid="call-list-panel"')[1]?.split("</details>")[0] ?? "";
    const added = await act("setCallList", contact.id, true);
    await act("setCallList", contact.id, true);
    const fiche = await page(`/companies/${c.id}`);
    check(added.ok && (await panel()).includes("Noé Appel") && (await prisma.callListItem.count({ where: { contactId: contact.id } })) === 1, "ajouté une seule fois, visible dans Ma journée › À appeler", added.error);
    check(/aria-pressed="true"[^>]*data-testid="call-list-toggle"/.test(fiche), "fiche entreprise : le bouton « À appeler » du contact est enfoncé");
    const removed = await act("setCallList", contact.id, false);
    check(removed.ok && !(await panel()).includes("Noé Appel"), "« Appelé » : retiré de la liste", removed.error);
  }

  console.log("Appel : intéressé, documentation → mail du jour, « En attente », rappel à J+4");
  {
    const c = await company("Docs");
    const t = await task(c, "CALL");
    const r = await act("recordProspectOutcome", t.id, "INTERESTED", form({ next: "docs" }));
    check(r.ok, "résultat enregistré", r.error);
    const mail = await planned(c.id, { type: "EMAIL" });
    check(mail.some((m) => m.notes === "Envoyer la documentation (suite à l'appel)" && sameDay(m.date, new Date())), "tâche « envoyer la documentation » aujourd'hui");
    const call = await planned(c.id, { type: "CALL" });
    check(call.some((m) => sameDay(m.date, workday(4))), "rappel d'appel à J+4");
    check((await prisma.company.findUnique({ where: { id: c.id } })).status === "ON_HOLD", "intéressé sans date : « En attente »");
  }

  console.log("Intéressé sans date (n'importe quel canal) → « En attente » 4 jours, autres canaux arrêtés, relance");
  {
    const c = await company("PasDeDate", { contacts: [{ name: "Lou Date", email: "lou@pasdedate.test", isPrimary: true }], status: "TO_CONTACT" });
    const t = await task(c, "EMAIL", { cycleStage: "MAIL_2", followUpNumber: 1 });
    const li = await task(c, "LINKEDIN", { cycleStage: "LINKEDIN_2", date: day(2) });
    const r = await act("recordProspectOutcome", t.id, "INTERESTED", form({ next: "later", note: "Veut en reparler avec son associé" }));
    const fresh = await prisma.company.findUnique({ where: { id: c.id } });
    const after = await planned(c.id);
    check(
      r.ok && fresh.status === "ON_HOLD" && after.length === 1 && after[0].type === "EMAIL" && sameDay(after[0].date, workday(4)) && (await prisma.calendarEntry.findUnique({ where: { id: li.id } })).status === "CANCELLED",
      "intéressé sans date : « En attente », LinkedIn arrêté, relance par mail à J+4 (pas de numéro)",
      JSON.stringify([r.error, fresh.status, after.map((e) => [e.type, ymd(e.date), e.notes])])
    );
  }

  console.log("Pas intéressé : l'entreprise passe en « Perdu », plus aucune étape du schéma (annulable)");
  {
    const c = await company("NotDecider", {
      contacts: [
        { name: "Chef Décideur", phone: "06 00 00 00 01", isDecisionMaker: true },
        { name: "Assistant Test", phone: "06 00 00 00 02" },
      ],
    });
    const assistant = c.contacts.find((k) => k.name === "Assistant Test");
    const t = await task(c, "CALL", { contact: assistant });
    const other = await task(c, "EMAIL", { date: day(3) });
    const r = await act("recordProspectOutcome", t.id, "NOT_INTERESTED", form({ note: "pas le temps", reason: "BUDGET" }));
    check(r.ok, "résultat enregistré", r.error);
    const fresh = await prisma.company.findUnique({ where: { id: c.id }, include: { contacts: true } });
    check(fresh.status === "LOST" && (await planned(c.id)).length === 0, "pas intéressé : « Perdu », plus aucune tâche prévue", JSON.stringify([fresh.status]));
    check((await prisma.calendarEntry.findUnique({ where: { id: other.id } })).status === "CANCELLED", "les autres tâches de prospection sont annulées");
    const note = await prisma.interaction.findFirst({ where: { companyId: c.id, type: "CALL" }, orderBy: { date: "desc" } });
    check((note?.content ?? "").includes("Pas de budget"), "le motif reste noté dans l'historique", note?.content);
    const u = await act("undoProspectAction", r.result.undo);
    const undone = await prisma.company.findUnique({ where: { id: c.id } });
    check(u.ok && undone.status === "TO_CALL" && (await planned(c.id)).length === 2, "annulation : statut et tâches revenus", JSON.stringify([u.error, undone.status]));
  }

  console.log("Mail envoyé → relance J+2, puis annulation : tout revient comme avant");
  {
    const c = await company("MailSent", { contacts: [{ name: "Marie Mail", email: "marie@flow.test", isPrimary: true }], status: "TO_CONTACT" });
    const t = await task(c, "EMAIL");
    const r = await act("recordProspectOutcome", t.id, "SENT", form());
    check(r.ok, "résultat enregistré", r.error);
    const next = await planned(c.id, { type: "EMAIL" });
    check(next.some((n) => n.followUpNumber === 1 && sameDay(n.date, workday(2))), "relance mail n°1 à J+2");
    const u = await act("undoProspectAction", r.result.undo);
    check(u.ok, "annulation acceptée", u.error);
    const back = await prisma.calendarEntry.findUnique({ where: { id: t.id } });
    check(back.status === "PLANNED", "tâche d'origine rouverte");
    check((await planned(c.id)).length === 1, "relances créées supprimées", String((await planned(c.id)).length));
    check((await prisma.interaction.count({ where: { companyId: c.id } })) === 0, "historique nettoyé");
  }

  console.log("Fin de démo : séduit → « En attente de test », pas séduit → « Perdu », à revoir plus tard → « En attente »");
  {
    const c = await company("DemoDone", { status: "DEMO_SCHEDULED" });
    await task(c, "DEMO", { date: day(0, 10) });
    const t = await task(c, "CALL");
    const next = workday(3);
    const r = await act("recordProspectOutcome", t.id, "ST_DEMO_DONE", form({ date: ymd(next), time: "10:30" }));
    check(r.ok, "résultat enregistré", r.error);
    check((await prisma.company.findUnique({ where: { id: c.id } })).status === "AWAITING_TEST", "séduit : statut « En attente de test »");
    check((await planned(c.id, { type: "DEMO" })).length === 0, "démo notée réalisée");
    const follow = (await planned(c.id, { type: "CALL" }))[0];
    check(!!follow && ymd(follow.date) === ymd(next) && (follow.notes ?? "").includes("essai"), "séduit : « Lancer l'essai » à la date choisie", JSON.stringify(follow && [follow.date, follow.notes]));
    // En attente de test → essai lancé → « En test »
    const started = await act("recordProspectOutcome", follow.id, "ST_TEST_STARTED", form({ date: ymd(workday(2)), time: "10:00" }));
    check(started.ok && (await prisma.company.findUnique({ where: { id: c.id } })).status === "TESTING", "essai lancé : passe « En test »", started.error);

    const lostCo = await company("DemoNotConvinced", { status: "DEMO_SCHEDULED" });
    await task(lostCo, "DEMO", { date: day(0, 11) });
    const lostTask = await task(lostCo, "CALL");
    const rl = await act("recordProspectOutcome", lostTask.id, "ST_DEMO_NOT_CONVINCED", form({ note: "Pas convaincu par le prix" }));
    check(rl.ok && (await prisma.company.findUnique({ where: { id: lostCo.id } })).status === "LOST" && (await planned(lostCo.id)).length === 0, "pas séduit : « Perdu », plus aucune tâche prévue", rl.error);

    const laterCo = await company("DemoLater", { status: "DEMO_SCHEDULED" });
    await task(laterCo, "DEMO", { date: day(0, 14) });
    const laterTask = await task(laterCo, "CALL");
    const back = workday(10);
    const rt = await act("recordProspectOutcome", laterTask.id, "ST_DEMO_LATER", form({ date: ymd(back), time: "09:30" }));
    const laterPlanned = await planned(laterCo.id);
    check(rt.ok && (await prisma.company.findUnique({ where: { id: laterCo.id } })).status === "STANDBY" && laterPlanned.length === 1 && ymd(laterPlanned[0].date) === ymd(back), "démo faite, chaud mais pas le moment : « Chaud à recontacter » + reprise de contact à la date choisie", rt.error);
    // Au réveil : il veut tester → « En attente de test ».
    const wake = await act("recordProspectOutcome", laterPlanned[0].id, "ST_WAKE_TEST", form({ date: ymd(workday(12)), time: "10:00" }));
    check(wake.ok && (await prisma.company.findUnique({ where: { id: laterCo.id } })).status === "AWAITING_TEST", "reprise de contact d'un client chaud à recontacter : « On reprend : veut tester » → En attente de test", wake.error);

    // No show : seule la démo passée est close (sans compter comme faite), la fiche reste en « Call de démo planifié », relance pour un nouveau créneau.
    const ns = await company("DemoNoShow", { status: "DEMO_SCHEDULED" });
    const missed = await task(ns, "DEMO", { date: day(-1, 10) });
    const nsTask = await task(ns, "CALL");
    const retry = workday(1);
    const rn = await act("recordProspectOutcome", nsTask.id, "ST_NO_SHOW", form({ date: ymd(retry), time: "11:00" }));
    const nsPlanned = await planned(ns.id);
    check(
      rn.ok &&
        (await prisma.calendarEntry.findUnique({ where: { id: missed.id } })).status === "CANCELLED" &&
        (await prisma.company.findUnique({ where: { id: ns.id } })).status === "DEMO_SCHEDULED" &&
        nsPlanned.length === 1 &&
        nsPlanned[0].type === "CALL" &&
        ymd(nsPlanned[0].date) === ymd(retry) &&
        /No show/.test(nsPlanned[0].notes ?? "") &&
        /démo notée non tenue/.test(rn.result?.summary ?? ""),
      "no show : démo passée non tenue, reste en « Call de démo planifié », relance à la date choisie pour un nouveau créneau",
      JSON.stringify([rn.error, rn.result?.summary, nsPlanned.map((e) => [e.type, e.date, e.notes])])
    );

    // « À recontacter » depuis la fiche : relances et démo prévues arrêtées, une seule tâche à la date choisie, chaleur (1 à 5) et résumé
    // gardés sur la fiche, une note ; ni « à relancer » ni Prospecter.
    const sb = await company("Veille", { status: "DEMO_SCHEDULED", contacts: [{ name: "Vera Veille", email: "vera@veille.test", isPrimary: true }] });
    await task(sb, "DEMO", { date: day(1, 14) });
    await task(sb, "EMAIL", { date: day(1) });
    await prisma.interaction.createMany({
      data: [
        { companyId: sb.id, contactId: sb.contacts[0].id, type: "EMAIL", subject: "Votre boutique", content: "Mail envoyé depuis le CRM — « Votre boutique »", authorId: owner.id, authorName: owner.displayName, date: day(-6) },
        { companyId: sb.id, contactId: sb.contacts[0].id, type: "EMAIL", subject: "Re: Votre boutique", content: "Intéressée, mais on refait le site, recontactez-moi en mars.", authorName: "Vera Veille", date: day(-5) },
      ],
    });
    const dlgData = await act("statusDialogData", sb.id);
    check(dlgData.result?.mails?.length === 2 && dlgData.result.mails.some((m) => m.who === "Vera Veille (prospect)") && dlgData.result.mails.some((m) => m.who === owner.displayName), "À recontacter : le pop-up montre les échanges de mails (qui a écrit quoi)", JSON.stringify(dlgData.result?.mails));
    const ai = await act("summarizeForRecontact", sb.id);
    check(ai.ok && ai.result === `Résumé de ${PREFIX}Veille : 2 échange(s), intéressé mais pas le moment.`, "À recontacter : résumé des échanges rédigé par l'IA", JSON.stringify(ai));
    const wakeDay = workday(25);
    const noWarmth = await act("changeStatusWithDetails", sb.id, "STANDBY", form({ date: ymd(wakeDay), time: "09:30", nextType: "CALL", summary: "x", assigneeId: owner.id }));
    check(!noWarmth.ok && /chaleur/.test(noWarmth.error ?? "") && (await prisma.company.findUnique({ where: { id: sb.id } })).status === "DEMO_SCHEDULED", "À recontacter : la chaleur (1 à 5) est obligatoire", JSON.stringify(noWarmth));
    const put = await act("changeStatusWithDetails", sb.id, "STANDBY", form({ date: ymd(wakeDay), time: "09:30", nextType: "CALL", warmth: "4", summary: "Refonte du site en cours, budget en mars", assigneeId: owner.id }));
    const sbPlanned = await planned(sb.id);
    const sbNote = await prisma.interaction.findFirst({ where: { companyId: sb.id, content: { startsWith: "Chaud à recontacter le" } } });
    const sbCo = await prisma.company.findUnique({ where: { id: sb.id } });
    check(
      put.ok && sbCo.status === "STANDBY" && sbCo.warmth === 4 && sbCo.recontactSummary === "Refonte du site en cours, budget en mars" && sbPlanned.length === 1 && sbPlanned[0].type === "CALL" && ymd(sbPlanned[0].date) === ymd(wakeDay) && sbPlanned[0].notes.includes("chaleur 4/5") && sbPlanned[0].notes.includes("budget en mars") && sbNote?.content.includes("chaleur 4/5"),
      "« À recontacter » depuis la fiche : tâches prévues arrêtées, une seule tâche à la date choisie, chaleur et résumé gardés, note dans l'historique",
      JSON.stringify([put, sbPlanned.map((e) => [e.type, ymd(e.date), e.notes]), sbCo.warmth, sbCo.recontactSummary])
    );
    const fiche = (await fetch(`${BASE}/companies/${sb.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(fiche.includes('data-testid="recontact"') && fiche.includes('data-warmth="4"') && fiche.includes("Refonte du site en cours, budget en mars") && fiche.includes("Échanges de mails (2)"), "fiche : bloc « À recontacter » (chaleur, résumé, échanges de mails)");
    const clientsPage = async (q) => (await fetch(`${BASE}/suivre${q}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const board = await clientsPage("");
    const group = board.split('data-testid="clients-status-STANDBY"')[1]?.split('data-testid="clients-status-')[0] ?? "";
    const stages = await clientsPage("?vue=etapes");
    const card = stages.slice(Math.max(0, stages.indexOf(`data-stage-card="${sb.id}"`)), stages.indexOf(`data-stage-card="${sb.id}"`) + 3000);
    check(
      group.includes(`${PREFIX}Veille`) && group.includes('data-warmth="4"') && group.includes("budget en mars") && stages.includes("Chaud à recontacter") && card.includes('data-warmth="4"'),
      "page Clients : « À recontacter » avec la chaleur et le résumé du client (vue d'ensemble et par étape)",
      JSON.stringify({ group: group.length, stageCard: stages.includes(`data-stage-card="${sb.id}"`) })
    );
  }

  console.log("Clients : plus de mail de suivi automatique (le prochain contact devient un appel)");
  {
    const c = await company("Client Sans Mail", { status: "TESTING", contacts: [{ name: "Cléa Client", email: "clea@client-sans-mail.test", phone: "06 12 00 00 01", isPrimary: true }] });
    const mailTask = await task(c, "EMAIL");
    const r = await act("recordProspectOutcome", mailTask.id, "ST_TEST_FOLLOWUP", form({}));
    const next = await planned(c.id);
    check(r.ok && next.length === 1 && next[0].type === "CALL" && next[0].notes === "Suivi de l'essai", "client en test : « Mail de suivi envoyé » → le prochain contact est un appel, pas un mail", JSON.stringify([r.error, next.map((e) => [e.type, e.notes])]));
    const callTask = await task(c, "CALL");
    const gone = await act("recordProspectOutcome", callTask.id, "ST_TEST_FOLLOWUP_MAIL", form({ date: ymd(workday(2)), time: "10:00" }));
    check(!gone.ok || gone.result?.ok === false, "client en test : plus de résultat « Point fait, envoyer un mail »", JSON.stringify(gone));
    await prisma.company.delete({ where: { id: c.id } });
  }

  console.log("« En test » : étape flottante, prochain contact choisi à chaque action, puis Pilote 1 → Pilote 2 → Déployé");
  {
    const c = await company("EnTest", { status: "TESTING", contacts: [{ name: "Léa Test", email: "lea@entest.test", phone: "06 12 12 12 12", isPrimary: true }] });
    const t = await task(c, "CALL");
    const d1 = workday(3);
    const r1 = await act("recordProspectOutcome", t.id, "ST_TEST_FOLLOWUP", form({ date: ymd(d1), time: "15:00", note: "Il teste avec son équipe" }));
    const calls = await planned(c.id, { type: "CALL" });
    check(r1.ok && calls.length === 1 && ymd(calls[0].date) === ymd(d1) && calls[0].date.getHours() === 15 && (calls[0].notes ?? "").includes("équipe"), "point fait : prochain appel à la date choisie, note gardée", r1.error ?? JSON.stringify(calls.map((x) => [x.date, x.notes])));
    check((await prisma.company.findUnique({ where: { id: c.id } })).status === "TESTING", "le statut reste « En test » (pas de séquence imposée)");

    // Autre canal, depuis la fiche : plusieurs actions possibles, une tâche suivante par action
    const d2 = workday(5);
    const r2 = await act("recordStageOutcome", c.id, "EMAIL", "ST_TEST_FOLLOWUP_CALL", form({ date: ymd(d2), time: "11:00" }));
    const callsAfter = await planned(c.id, { type: "CALL" });
    check(r2.ok && callsAfter.some((x) => ymd(x.date) === ymd(d2)), "mail de suivi : rappel prévu à la date choisie", r2.error);
    const r3 = await act("recordStageOutcome", c.id, "CALL", "ST_NO_ANSWER", form());
    check(r3.ok && (await prisma.company.findUnique({ where: { id: c.id } })).status === "TESTING", "pas de réponse : toujours « En test », rappel replanifié", r3.error);

    // Pilote 1 → Pilote 2 → Déployé
    const statusOf = async () => (await prisma.company.findUnique({ where: { id: c.id } })).status;
    const p1 = await act("recordStageOutcome", c.id, "CALL", "ST_PILOT_1", form({ date: ymd(workday(7)), time: "10:00" }));
    check(p1.ok && (await statusOf()) === "PILOT_1" && (await planned(c.id, { type: "CALL", notes: "Point pilote" })).length >= 1, "« Pilote 1 lancé » : passe en « Pilote 1 », point pilote prévu", p1.error);
    const p2 = await act("recordStageOutcome", c.id, "EMAIL", "ST_PILOT_2", form({ date: ymd(workday(7)), time: "10:00" }));
    check(p2.ok && (await statusOf()) === "PILOT_2", "« Pilote 2 lancé » : passe en « Pilote 2 »", p2.error);
    const dep = await act("recordStageOutcome", c.id, "CALL", "ST_DEPLOYED", form());
    check(dep.ok && (await statusOf()) === "DEPLOYMENT", "« Déployé » : passe en « Déployé »", dep.error);
    check(!(await act("recordStageOutcome", c.id, "CALL", "ST_PROPOSAL_SENT", form())).ok, "les anciens résultats (proposition, négo, signé) n'existent plus");

    // Déployé directement depuis « Pilote 1 » (sans Pilote 2)
    const direct = await company("PiloteDirect", { status: "PILOT_1" });
    const dt = await task(direct, "CALL");
    const rs = await act("recordProspectOutcome", dt.id, "ST_DEPLOYED", form());
    check(rs.ok && (await prisma.company.findUnique({ where: { id: direct.id } })).status === "DEPLOYMENT", "« Déployé » directement depuis « Pilote 1 »", rs.error);

    // Pop-up de changement de statut : prochain contact, canal, notes, responsable
    const dlg = await company("EnTestDialog", { status: "DEMO_SCHEDULED" });
    const when = workday(2);
    const rd = await act("changeStatusWithDetails", dlg.id, "TESTING", form({ withCall: "on", date: ymd(when), time: "10:00", nextType: "EMAIL", trialNotes: "Teste la recherche conversationnelle", assigneeId: owner.id }));
    const dlgTasks = await planned(dlg.id, { type: "EMAIL" });
    check(rd.ok && (await prisma.company.findUnique({ where: { id: dlg.id } })).status === "TESTING" && dlgTasks.length === 1 && ymd(dlgTasks[0].date) === ymd(when) && (dlgTasks[0].notes ?? "").includes("Point sur l'essai"), "pop-up « En test » avec un mail demandé : statut, prochain contact (mail) à la date choisie", rd.error);
    const rd2 = await act("changeStatusWithDetails", dlg.id, "TESTING", form({ withCall: "on", date: ymd(workday(4)), time: "10:00", nextType: "CALL", trialNotes: "", assigneeId: owner.id }));
    check(rd2.ok && (await planned(dlg.id)).filter((x) => (x.notes ?? "").startsWith("Point sur l'essai")).length === 1, "un seul « prochain contact » posé par le pop-up à la fois", rd2.error);
    const pil = await act("changeStatusWithDetails", dlg.id, "PILOT_1", form({ withCall: "on", date: ymd(workday(3)), time: "10:00", opinion: "Recherche bluffante", next: "yes", trialNotes: "", assigneeId: owner.id }));
    const pilNote = await prisma.interaction.findFirst({ where: { companyId: dlg.id }, orderBy: { createdAt: "desc" } });
    check(
      pil.ok && (await prisma.company.findUnique({ where: { id: dlg.id } })).status === "PILOT_1" && (await planned(dlg.id)).some((x) => x.notes === "Call de fin de test") && /avis : Recherche bluffante.*passage au pilote probable/.test(pilNote?.content ?? ""),
      "pop-up « En attente de pilote » : statut, call de fin de test demandé, avis et suite notés",
      pil.error ?? pilNote?.content
    );
    for (const gone of ["PROPOSAL_TO_SEND", "NEGOTIATION_CALL", "WON"]) check(!(await act("changeStatusWithDetails", dlg.id, gone, form())).ok, `l'ancien statut ${gone} n'existe plus`);

    // Pas de date d'appel imposée après la démo : chaque étape recueille ce qui la concerne.
    const planOfC = async (c) => (await prisma.company.findUnique({ where: { id: c.id } })).clientPlan ?? {};
    const lastNote = async (c) => (await prisma.interaction.findFirst({ where: { companyId: c.id }, orderBy: { createdAt: "desc" } }))?.content ?? "";
    const wait = await company("AttenteTest", { status: "DEMO_SCHEDULED" });
    const since = ymd(day(-3));
    const rw = await act("changeStatusWithDetails", wait.id, "AWAITING_TEST", form({ since, docsField: "1", docs: "on", trialNotes: "Attend le feu vert de la DSI", assigneeId: owner.id }));
    check(
      rw.ok && (await planned(wait.id)).length === 0 && (await planOfC(wait)).awaitingSince === since && /en attente depuis le .*documentation envoyée.*feu vert/.test(await lastNote(wait)),
      "« En attente de test » sans appel : aucune tâche posée, début de l'attente et documentation notés",
      rw.error ?? (await lastNote(wait))
    );
    const rt = await act("changeStatusWithDetails", wait.id, "TESTING", form({ docsField: "1", trialNotes: "", assigneeId: owner.id }));
    const testPlan = (await planOfC(wait)).TESTING ?? {};
    check(rt.ok && (await planned(wait.id)).length === 0 && testPlan.start === ymd(day(0)) && testPlan.end === ymd(day(7)) && /documentation pas encore envoyée/.test(await lastNote(wait)), "« En test » sans appel : une semaine par défaut, sans tâche", JSON.stringify([rt.error, testPlan]));
    const rp = await act("changeStatusWithDetails", wait.id, "PILOT_2", form({ start: ymd(day(1)), traffic: "20", scope: "Vélos électriques", entry: "Barre de recherche", assigneeId: owner.id }));
    const pilotPlan = await planOfC(wait);
    check(
      rp.ok && pilotPlan.PILOT_2?.start === ymd(day(1)) && pilotPlan.settings?.PILOT_2?.traffic === 20 && pilotPlan.settings.PILOT_2.scope === "Vélos électriques" && pilotPlan.TESTING?.end === ymd(day(7)) && /20 % du trafic.*Barre de recherche/.test(await lastNote(wait)),
      "« Pilote » : début et paramétrage (part du trafic, catégorie, point d'entrée) gardés, dates du test intactes",
      JSON.stringify([rp.error, pilotPlan])
    );
    const small = await company("DeploieT3", { status: "TESTING", revenue: 500_000 });
    const rs3 = await act("changeStatusWithDetails", small.id, "DEPLOYMENT", form({ traffic: "50", docsField: "1", docs: "on", trialNotes: "En ligne sur le thème principal", assigneeId: owner.id }));
    check(rs3.ok && !(await planOfC(small)).settings && (await planned(small.id)).length === 0 && /documentation envoyée.*thème principal/.test(await lastNote(small)), "« Déployé » en Tier 3 : sans paramétrage ni date d'appel, avec notes et documentation", JSON.stringify([rs3.error, await planOfC(small)]));
    const rd3 = await act("changeStatusWithDetails", wait.id, "DEPLOYMENT", form({ traffic: "100", entry: "Toutes les pages", assigneeId: owner.id }));
    check(rd3.ok && (await planOfC(wait)).settings?.DEPLOYMENT?.traffic === 100 && (await planOfC(wait)).settings?.PILOT_2?.traffic === 20, "« Déployé » en Tier 2 : paramétrage du déploiement, celui du pilote gardé", rd3.error);
    const lostCo = await company("PerduCause", { status: "TESTING" });
    await task(lostCo, "CALL", { date: day(2), notes: "Point sur l'essai" });
    const noCause = await act("changeStatusWithDetails", lostCo.id, "LOST", form({ reason: "BUDGET", details: "" }));
    check(!noCause.ok && /Précise la cause/.test(noCause.error ?? "") && (await prisma.company.findUnique({ where: { id: lostCo.id } })).status === "TESTING", "« Perdu » sans précision : refusé, rien ne change", JSON.stringify(noCause));
    const lost = await act("changeStatusWithDetails", lostCo.id, "LOST", form({ reason: "BUDGET", details: "Budget gelé jusqu'en juin" }));
    check(
      lost.ok && (await prisma.company.findUnique({ where: { id: lostCo.id } })).status === "LOST" && (await planned(lostCo.id)).length === 0 && (await lastNote(lostCo)) === "Perdu · Pas de budget — Budget gelé jusqu'en juin",
      "« Perdu » : sans date, la cause notée, les tâches prévues arrêtées",
      lost.error ?? (await lastNote(lostCo))
    );
    await prisma.company.deleteMany({ where: { id: { in: [wait.id, small.id, lostCo.id] } } });
  }

  console.log("Agenda : catégories Call Expert et Trajet, créneau réservé à une tâche, rappels de prospects hors de l'agenda");
  {
    const d = ymd(workday(2));
    const expert = await act("quickAddEntry", form({ type: "OTHER", category: "EXPERT", date: d, time: "14:00", title: "Flow Expert-comptable" }));
    const trip = await act("quickAddEntry", form({ type: "OTHER", category: "TRAJET", date: d, time: "08:00", title: "Flow Train Paris – Lyon" }));
    const [ex, tr] = await Promise.all([expert, trip].map((r) => prisma.calendarEntry.findUnique({ where: { id: r.result?.id ?? "" } })));
    check(ex?.category === "EXPERT" && tr?.category === "TRAJET", "nouvelles catégories « Call Expert » et « Trajet » enregistrées", JSON.stringify([expert.error, trip.error]));
    const todo = await prisma.todo.create({ data: { title: "Flow Préparer le devis", category: "ADMIN", day: ymd(day(0)), createdById: owner.id, assignees: { connect: [{ id: owner.id }] } } });
    const slot = await act("quickAddEntry", form({ type: "OTHER", todoId: todo.id, date: d, time: "10:00", duration: "60" }));
    const block = await prisma.calendarEntry.findUnique({ where: { id: slot.result?.id ?? "" } });
    const moved = await prisma.todo.findUnique({ where: { id: todo.id } });
    check(
      slot.ok && block?.title === "Tâche · Flow Préparer le devis" && block.color === "teal" && block.durationMin === 60 && moved.day === d && moved.time === "10:00",
      "créneau réservé à une tâche : titre de la tâche, couleur de sa catégorie, la tâche passe à ce jour et cette heure",
      JSON.stringify([slot.error, block?.title, block?.color, moved?.day, moved?.time])
    );
    await prisma.todo.update({ where: { id: todo.id }, data: { doneAt: new Date() } });
    const doneSlot = await act("quickAddEntry", form({ type: "OTHER", todoId: todo.id, date: d, time: "11:00" }));
    check(!doneSlot.ok && /déjà faite/.test(doneSlot.error ?? ""), "une tâche déjà faite ne se planifie plus", JSON.stringify(doneSlot));
    const prospect = await company("Rappel Prospect", { status: "TO_CALL" });
    const client = await company("Rappel Client", { status: "TESTING" });
    const at = new Date(`${d}T16:30:00.007`);
    await task(prospect, "CALL", { date: at, notes: "Rappel demandé" });
    await task(client, "CALL", { date: at, notes: "Rappel demandé" });
    const page = (await fetch(`${BASE}/calendar?view=day&date=${d}&who=${owner.id}`, { headers: { cookie } }).then((x) => x.text())).replace(/<!-- -->/g, "");
    check(!page.includes(`${PREFIX}Rappel Prospect`) && page.includes(`${PREFIX}Rappel Client`) && page.includes("Tâche · Flow Préparer le devis"), "agenda : le rappel d'un prospect n'y est plus, celui d'un client et le créneau de tâche oui");
    await prisma.calendarEntry.deleteMany({ where: { id: { in: [ex?.id, tr?.id, block?.id].filter(Boolean) } } });
    await prisma.todo.delete({ where: { id: todo.id } });
    await prisma.company.deleteMany({ where: { id: { in: [prospect.id, client.id] } } });
  }

  console.log("Fiche entreprise : résultat sans tâche prévue → même automatisation");
  {
    const c = await company("FromSheet", { contacts: [{ name: "Paul Fiche", email: "paul@flow.test", isPrimary: true }], status: "TO_CONTACT" });
    const r = await act("recordCompanyOutcome", c.id, "EMAIL", "SENT", form());
    check(r.ok, "résultat enregistré", r.error);
    check((await prisma.calendarEntry.count({ where: { companyId: c.id, type: "EMAIL", status: "DONE" } })) === 1, "action notée comme faite");
    check((await planned(c.id, { type: "EMAIL" })).some((n) => n.followUpNumber === 1), "relance planifiée");
  }

  console.log("Décroché, à suivre : relances automatiques arrêtées, suites choisies créées (rappel à heure fixe + mail)");
  {
    const c = await company("Talked");
    const t = await task(c, "CALL");
    const oldRelance = await task(c, "EMAIL", { date: workday(2) });
    const cbDay = ymd(day(3));
    const then = JSON.stringify([{ kind: "CALL", date: cbDay, time: "15:30", note: "Rappeler après son comité" }, { kind: "EMAIL" }]);
    const r = await act("recordProspectOutcome", t.id, "TALKED", form({ note: "Il hésite, veut en parler à son associé", then }));
    check(r.ok, "résultat enregistré", r.error);
    check((await prisma.calendarEntry.findUnique({ where: { id: oldRelance.id } })).status === "CANCELLED", "relance automatique arrêtée");
    const calls = await planned(c.id, { type: "CALL" });
    const cb = calls.find((x) => (x.notes ?? "").includes("comité"));
    check(!!cb && ymd(cb.date) === cbDay && cb.date.getHours() === 15 && cb.date.getMinutes() === 30, "rappel au jour et à l'heure choisis");
    check(!!cb && cb.date.getMilliseconds() === 7, "rappel marqué « heure fixe »");
    const mails = await planned(c.id, { type: "EMAIL" });
    check(mails.some((m) => sameDay(m.date, new Date()) && m.notes === "Envoyer un mail (suite à l'échange)"), "mail à envoyer aujourd'hui");
    check(r.result.summary.includes("rappel"), "résumé lisible", r.result.summary);
    const u = await act("undoProspectAction", r.result.undo);
    check(u.ok && (await planned(c.id)).length === 2, "annulation : tout revient (tâche rouverte, relance reprise, suites supprimées)", String((await planned(c.id)).length));
  }
  {
    const c = await company("TalkedNoNext");
    const t = await task(c, "CALL");
    const r = await act("recordProspectOutcome", t.id, "TALKED", form());
    check(r.ok, "à suivre sans suite choisie : enregistré", r.error);
    const calls = await planned(c.id, { type: "CALL" });
    check(calls.length === 1 && sameDay(calls[0].date, workday(3)) && calls[0].date.getHours() === 10, "à suivre sans suite : point prévu dans 3 jours à 10 h");
  }

  console.log("Et ensuite : une suite ajoutée à n'importe quel résultat, sans doublon");
  {
    const c = await company("NoAnswerPlusMail", { contacts: [{ name: "Luc Test", phone: "06 12 12 12 12", email: "luc@flow.test", isPrimary: true, isDecisionMaker: true }] });
    const t = await task(c, "CALL");
    const then = JSON.stringify([{ kind: "EMAIL" }, { kind: "EMAIL" }]);
    const r = await act("recordProspectOutcome", t.id, "NO_ANSWER", form({ then }));
    check(r.ok, "résultat enregistré", r.error);
    check((await planned(c.id, { type: "CALL" })).some((x) => x.followUpNumber === 1), "relance d'appel toujours planifiée");
    const extra = (await planned(c.id, { type: "EMAIL" })).filter((m) => m.notes === "Envoyer un mail (suite à l'échange)");
    check(extra.length === 1, "mail ajouté une seule fois", String(extra.length));
  }

  console.log("Rappel demandé : marqué « heure fixe »");
  {
    const c = await company("CallbackFixed");
    const t = await task(c, "CALL");
    const r = await act("recordProspectOutcome", t.id, "CALLBACK", form({ date: ymd(day(1)), time: "09:00" }));
    check(r.ok, "résultat enregistré", r.error);
    const cb = (await planned(c.id, { type: "CALL" })).find((x) => sameDay(x.date, day(1)) && x.date.getHours() === 9);
    check(!!cb && cb.date.getMilliseconds() === 7, "rappel à 9 h marqué « heure fixe » (même à l'heure des tâches automatiques)");
  }

  console.log("Anciens boutons : mêmes conséquences que le cockpit");
  {
    const c = await company("LegacyNotDecider", {
      contacts: [
        { name: "Boss Legacy", phone: "06 00 00 00 11", isDecisionMaker: true },
        { name: "Stagiaire Legacy", phone: "06 00 00 00 12" },
      ],
    });
    const intern = c.contacts.find((k) => k.name === "Stagiaire Legacy");
    const t = await task(c, "CALL", { contact: intern });
    const r = await act("completeCallOutcome", t.id, "NOT_INTERESTED", form({ detail: "pas concerné" }));
    check(r.ok, "ancien « Pas intéressé » accepté", r.error);
    check((await prisma.company.findUnique({ where: { id: c.id } })).status === "LOST", "ancien « Pas intéressé » : même règle que le cockpit (« Perdu »)");
    check((await prisma.interaction.count({ where: { companyId: c.id, content: { contains: "pas concerné" } } })) === 1, "raison notée dans l'historique");

    const m = await company("LegacyMail", { contacts: [{ name: "Eve Legacy", email: "eve@flow.test", isPrimary: true }], status: "TO_CONTACT" });
    const tm = await task(m, "EMAIL");
    const r2 = await act("markNoResponse", tm.id);
    check(r2.ok, "ancien « Sans réponse » accepté", r2.error);
    check((await planned(m.id, { type: "EMAIL" })).some((x) => x.followUpNumber === 1), "relance mail planifiée");
    check((await prisma.interaction.count({ where: { companyId: m.id, type: "EMAIL" } })) === 1, "mail noté dans l'historique (compte dans les objectifs)");

    const a = await company("LegacyAnswered");
    const ta = await task(a, "CALL");
    const r3 = await act("completeCallOutcome", ta.id, "ANSWERED", form({ date: ymd(day(5)), time: "10:30" }));
    check(r3.ok, "ancien « Répondu » accepté", r3.error);
    check((await planned(a.id, { type: "DEMO" })).length === 1 && (await prisma.company.findUnique({ where: { id: a.id } })).status === "DEMO_SCHEDULED", "ancien « Répondu » : démo planifiée");
  }

  console.log("« Traiter » : le cockpit s'ouvre sur la tâche, même prévue plus tard");
  {
    const c = await company("FocusLater");
    const t = await task(c, "CALL", { date: day(6) });
    const html = await fetch(`${BASE}/prospecter?canal=CALL&focus=${t.id}&who=all`, { headers: { cookie } }).then((r) => r.text());
    check(html.includes("Flow FocusLater"), "tâche future affichée dans le cockpit");
  }

  console.log("Journée préparée toute seule : relances d'abord, nouveaux prospects jusqu'à remplir le temps de prospection, une seule fois par jour");
  {
    await prisma.user.deleteMany({ where: { name: "flowplan" } });
    const planner = await prisma.user.create({ data: { name: "flowplan", displayName: "Flow Plan", passwordHash: "x", role: "ADMIN" } });
    const saved = cookie;
    const savedOwner = owner;
    owner = planner;
    cookie = await sessionCookie("flowplan");
    await prisma.setting.upsert({
      where: { key: `capacity:${planner.id}` },
      // 30 min, tout en mails (1 min chacun) : 30 mails au plus.
      create: { key: `capacity:${planner.id}`, value: JSON.stringify({ hours: 0.5, mix: { CALL: 0, EMAIL: 100, LINKEDIN: 0 }, auto: true }) },
      update: { value: JSON.stringify({ hours: 0.5, mix: { CALL: 0, EMAIL: 100, LINKEDIN: 0 }, auto: true }) },
    });
    const mk = (name, relevance) => company(name, { relevance, status: "TO_CONTACT", contacts: [{ name: "Plan Test", email: `${name.toLowerCase()}@plan.test`, isPrimary: true }] });
    const relanceCo = await mk("PlanRelance", "VERY");
    // 28 relances dues prennent 28 des 30 minutes : il reste de quoi faire 2 nouveaux mails.
    for (let i = 0; i < 28; i++) await task(relanceCo, "EMAIL", { followUpNumber: 1 });
    const fresh = [await mk("PlanA", "EXTREMELY"), await mk("PlanB", "VERY"), await mk("PlanC", "MEDIUM")];
    const unrated = await mk("PlanUnrated", null);
    const dow = new Date().getDay();
    const html = await fetch(`${BASE}/today`, { headers: { cookie } }).then((r) => r.text());
    if (dow === 0 || dow === 6) {
      check(!(await prisma.dayPlan.findFirst({ where: { userId: planner.id } })), "week-end : pas de journée préparée");
    } else {
      const planRow = await prisma.dayPlan.findFirst({ where: { userId: planner.id } });
      const plan = planRow ? planRow.data : null;
      check(!!plan && plan.minutes === 30 && plan.due.EMAIL === 28 && plan.added.EMAIL === 2, "30 min de mails : 28 relances dues d'abord + 2 nouveaux prospects", JSON.stringify(plan));
      const queued = await prisma.calendarEntry.findMany({ where: { ownerId: planner.id, type: "EMAIL", status: "PLANNED", followUpNumber: 0 }, include: { company: true } });
      check(queued.length === 2 && queued.some((q) => q.companyId === fresh[0].id) && queued.some((q) => q.companyId === fresh[1].id), "les plus pertinents d'abord (Extrêmement, Très)", queued.map((q) => q.company?.name).join(", "));
      check(!queued.some((q) => q.companyId === unrated.id), "jamais une entreprise non classée");
      check(html.includes("Ma journée") && html.includes("Journée préparée à"), "bandeau « Ma journée » avec la préparation affichée");
      check(html.includes("Relances") && html.includes("Nouveaux prospects"), "tâches rangées par priorité (Relances, Nouveaux prospects)");
      await fetch(`${BASE}/today`, { headers: { cookie } }).then((r) => r.text());
      await fetch(`${BASE}/prospecter?canal=EMAIL`, { headers: { cookie } }).then((r) => r.text());
      const again = await prisma.calendarEntry.count({ where: { ownerId: planner.id, type: "EMAIL", status: "PLANNED" } });
      check(again === 30, "une seule préparation par jour (rien d'ajouté en rechargeant)", String(again));
    }
    const off = await act("saveDayCapacity", form({ hours: "6", mixCALL: "70", mixEMAIL: "10", mixLINKEDIN: "20", dayStart: "08:30", dayEnd: "17:00" }));
    check(off.ok, "réglage « Ma journée » enregistré", off.error);
    const capRow = JSON.parse((await prisma.setting.findUnique({ where: { key: `capacity:${planner.id}` } })).value);
    check(capRow.hours === 6 && capRow.mix.CALL === 70 && capRow.mix.EMAIL === 10 && capRow.mix.LINKEDIN === 20 && capRow.auto === false && capRow.dayStart === "08:30", "heures, mix, plage et préparation automatique (décochée) relus", JSON.stringify(capRow));
    await prisma.calendarEntry.deleteMany({ where: { ownerId: planner.id } });
    await prisma.company.deleteMany({ where: { assignedToId: planner.id } });
    await prisma.setting.deleteMany({ where: { key: { contains: planner.id } } });
    await prisma.user.delete({ where: { id: planner.id } });
    cookie = saved;
    owner = savedOwner;
  }

  console.log("Nouveaux prospects : jamais une entreprise déjà contactée (quel que soit le canal), ni « En attente », une seule fois par jour");
  {
    await prisma.user.deleteMany({ where: { name: "flowplan2" } });
    const planner = await prisma.user.create({ data: { name: "flowplan2", displayName: "Flow Plan 2", passwordHash: "x", role: "ADMIN" } });
    const saved = cookie;
    const savedOwner = owner;
    owner = planner;
    cookie = await sessionCookie("flowplan2");
    await prisma.setting.create({ data: { key: `capacity:${planner.id}`, value: JSON.stringify({ hours: 0.5, mix: { CALL: 34, EMAIL: 33, LINKEDIN: 33 }, auto: true }) } });
    const both = (name, extra = {}) => company(name, { status: "TO_CALL", contacts: [{ name: `${name} Contact`, phone: "06 22 33 44 55", email: `${name.toLowerCase()}@pipe.test`, linkedin: `https://linkedin.com/in/${name.toLowerCase()}`, isPrimary: true, isDecisionMaker: true }], ...extra });
    const mailed = await both("PipeMailed");
    await task(mailed, "EMAIL", { date: day(-3), status: "DONE", completedAt: day(-3) });
    await prisma.interaction.create({ data: { companyId: mailed.id, type: "EMAIL", content: "Mail envoyé" } });
    const called = await both("PipeCalled");
    await prisma.interaction.create({ data: { companyId: called.id, type: "CALL", content: "Pas de réponse" } });
    const onHold = await both("PipeOnHold", { status: "ON_HOLD" });
    // Meilleure pertinence et meilleur score : passe avant les fiches de démo d'une base neuve dans la petite journée (30 min) du testeur.
    const cancelledOnly = await both("PipeCancelled", { relevance: "EXTREMELY", score: 999 });
    await task(cancelledOnly, "CALL", { date: day(-2), status: "CANCELLED" });
    // Sans numéro : le cycle commence par Mail 1 (avec un numéro, ce serait un Cold call, posé depuis la file d'appels de toute l'équipe).
    const fresh = await company("PipeFresh", { status: "TO_CONTACT", contacts: [{ name: "PipeFresh Contact", email: "pipefresh@pipe.test", isPrimary: true, isDecisionMaker: true }] });
    // L'étape suivante de la séquence (un appel) d'une entreprise déjà contactée par mail.
    await task(mailed, "CALL", { date: day(0) });
    const html = await fetch(`${BASE}/today`, { headers: { cookie } }).then((r) => r.text());
    const dow = new Date().getDay();
    if (dow !== 0 && dow !== 6) {
      const queued = await prisma.calendarEntry.findMany({ where: { companyId: { in: [mailed.id, called.id, onHold.id, cancelledOnly.id, fresh.id] }, status: "PLANNED" }, select: { companyId: true, type: true } });
      const per = (id) => queued.filter((q) => q.companyId === id);
      check(per(mailed.id).length === 1 && per(mailed.id)[0].type === "CALL", "déjà contactée par mail : pas remise en file (seule l'étape de sa séquence reste)", JSON.stringify(per(mailed.id)));
      check(per(called.id).length === 0, "déjà appelée : pas remise en file comme nouveau prospect");
      check(per(onHold.id).length === 0, "« En attente » : pas remise en file comme nouveau prospect");
      const kinds = (id) => per(id).map((q) => q.type).sort().join(",");
      check(per(cancelledOnly.id).some((q) => q.type === "CALL"), "seulement une tâche annulée (jamais contactée) : reste un nouveau prospect, le schéma démarre", JSON.stringify(per(cancelledOnly.id)));
      check(kinds(fresh.id) === "EMAIL,LINKEDIN", "jamais contactée, sans numéro : le schéma démarre (Mail 1 et LinkedIn 1 le même jour, un seul départ)", JSON.stringify(per(fresh.id)));
      const flat = html.replace(/<!-- -->/g, "");
      check(flat.includes("Déjà contactée (mail) : suite par appel"), "« Ma journée » : l'appel de l'entreprise déjà contactée est une suite de séquence, pas un premier contact");
    }
    await prisma.calendarEntry.deleteMany({ where: { ownerId: planner.id } });
    await prisma.company.deleteMany({ where: { assignedToId: planner.id } });
    await prisma.setting.deleteMany({ where: { key: { contains: planner.id } } });
    await prisma.user.delete({ where: { id: planner.id } });
    cookie = saved;
    owner = savedOwner;
  }

  console.log("Notifications : rappel promis qui approche, rappel manqué, réponse ; jamais celles d'un collègue");
  {
    const c = await company("Notify");
    const soonAt = new Date(Date.now() + 5 * 60_000);
    soonAt.setSeconds(0, 7);
    const soon = await task(c, "CALL", { date: soonAt, notes: "Rappel promis au téléphone" });
    const reply = await task(c, "EMAIL", { notes: "Réponse reçue de Jean Test" });
    const other = await prisma.user.findUniqueOrThrow({ where: { name: "vianney" } });
    const theirs = await prisma.calendarEntry.create({ data: { companyId: c.id, ownerId: other.id, type: "DEMO", date: new Date(Date.now() + 6 * 60_000) } });
    const startToday = new Date();
    startToday.setHours(0, 0, 0, 0);
    const missedAt = new Date(Math.max(startToday.getTime() + 60_000, Date.now() - 60 * 60_000));
    missedAt.setSeconds(0, 7);
    const canMiss = Date.now() - missedAt.getTime() > 15 * 60_000;
    const missed = await task(c, "CALL", { date: missedAt, notes: "Rappel manqué" });
    // Tâche à heure fixe repérée à sa seule marque (pas un « Rappel ») ; la file de prospection du jour, elle, n'est pas relue.
    const markedAt = new Date(Date.now() + 8 * 60_000);
    markedAt.setSeconds(0, 7);
    const marked = await task(c, "EMAIL", { date: markedAt, notes: "Envoyer le devis promis" });
    const list = await fetch(`${BASE}/api/notifications`, { headers: { cookie } }).then((r) => r.json());
    const ids = list.map((n) => n.id);
    check(ids.includes(`soon:${soon.id}`) && list.find((n) => n.id === `soon:${soon.id}`).urgent, "rappel promis dans 5 min : notification urgente");
    check(ids.includes(`soon:${marked.id}`), "tâche à heure fixe (marquée, sans « Rappel ») dans 8 min : notifiée aussi");
    check(ids.includes(`reply:${reply.id}`), "réponse d'un prospect notifiée");
    // Couleur de la réponse d'après le verdict de l'IA écrit dans la tâche : vert, rouge, gris sans verdict.
    const yes = await task(c, "EMAIL", { notes: "Réponse reçue de Ana : « Re: Parcel » — IA : intéressé" });
    const no = await task(c, "EMAIL", { notes: "Réponse reçue de Bob : « Re: Parcel » — IA : pas intéressé (confirme et classe en Perdu si besoin)" });
    const toned = await fetch(`${BASE}/api/notifications`, { headers: { cookie } }).then((r) => r.json());
    const of = (e) => toned.find((n) => n.id === `reply:${e.id}`);
    check(of(yes)?.tone === "positive" && of(yes).title === "Ana a répondu" && of(yes).body.endsWith("intéressé"), "réponse positive : en vert, verdict affiché", JSON.stringify(of(yes)));
    check(of(no)?.tone === "negative" && of(no).body.endsWith("pas intéressé"), "réponse négative : en rouge", JSON.stringify(of(no)));
    check(of(reply)?.tone === "unknown", "réponse sans verdict de l'IA : en gris", JSON.stringify(of(reply)));
    if (canMiss) check(ids.includes(`missed:${missed.id}`), "rappel promis passé de plus de 15 min : signalé");
    // Une notification ne surgit qu'une fois : « fresh » au premier passage, plus ensuite (autre onglet, autre appareil), mais toujours dans la cloche.
    const again = await fetch(`${BASE}/api/notifications`, { headers: { cookie } }).then((r) => r.json());
    const soonOf = (l) => l.find((n) => n.id === `soon:${soon.id}`);
    check(soonOf(list)?.fresh === true && soonOf(toned)?.fresh === false && soonOf(again)?.fresh === false && of(yes)?.fresh === true, "notification : surgit une seule fois, reste dans la cloche", JSON.stringify([soonOf(list), soonOf(again)]));
    check(!ids.includes(`soon:${theirs.id}`), "la démo d'un collègue n'est pas notifiée");
    const legacy = await fetch(`${BASE}/api/reminders`, { headers: { cookie } }).then((r) => r.json());
    check(!legacy.some((r) => r.id === theirs.id), "ancien point d'accès des rappels : plus les rendez-vous des collègues");
  }

  console.log("Agenda : créneaux de prospection conseillés dans le temps libre");
  {
    const { suggestBlocks, freeSlots } = await import("../src/lib/agendaPlan.ts");
    const at = (h, m = 0) => {
      const d = new Date(2030, 0, 7);
      d.setHours(h, m, 0, 0);
      return d;
    };
    const busy = [{ start: at(10), end: at(11) }, { start: at(12, 30), end: at(13, 30) }];
    const free = freeSlots(at(9), at(18), busy);
    check(free.length === 3 && free[0].end.getHours() === 10 && free[1].start.getHours() === 11 && free[2].start.getHours() === 13, "temps libre : 9 h–10 h, 11 h–12 h 30, 13 h 30–18 h");
    const blocks = suggestBlocks({ from: at(9), to: at(18), busy, due: { CALL: 20, EMAIL: 10, LINKEDIN: 0 } });
    const calls = blocks.filter((b) => b.channel === "CALL").reduce((n, b) => n + b.count, 0);
    const mails = blocks.filter((b) => b.channel === "EMAIL").reduce((n, b) => n + b.count, 0);
    check(calls === 20 && mails === 10, "toutes les tâches dues sont placées (20 appels, 10 mails)", JSON.stringify(blocks.map((b) => [b.channel, b.count])));
    check(blocks[0].channel === "CALL" && blocks[0].start.getHours() === 9, "les appels d'abord, dès le début de journée");
    check(!blocks.some((b) => busy.some((x) => b.start < x.end && b.end > x.start)), "aucun créneau sur un rendez-vous ou la pause déjeuner");
    check(blocks.every((b) => (b.end - b.start) / 60_000 <= 90), "pas de session de plus de 90 min");
    const late = suggestBlocks({ from: at(9), to: at(18), busy: [], due: { CALL: 3, EMAIL: 0, LINKEDIN: 0 }, now: at(16, 2) });
    check(late.length === 1 && late[0].start.getHours() === 16 && late[0].start.getMinutes() === 5, "rien avant l'heure actuelle (16 h 02 → 16 h 05)");
  }

  console.log("Extension LinkedIn : clé personnelle, recherche, ajout d'un contact, doublon, révocation");
  {
    const gen = await act("generateExtensionToken");
    check(gen.ok && /^pcrm_[0-9a-f]{48}$/.test(gen.result), "clé créée (affichée une seule fois)");
    const key = gen.result;
    const ext = (path, init = {}) =>
      fetch(`${BASE}/api/extension/${path}`, { ...init, headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...(init.headers ?? {}) }, redirect: "manual" });
    const me = await ext("me");
    check(me.status === 200 && (await me.json()).user.name === "Balthazar", "clé reconnue, sans cookie de session");
    check(me.headers.get("access-control-allow-origin") === "*", "appel possible depuis la page LinkedIn (CORS)");
    const bad = await fetch(`${BASE}/api/extension/me`, { headers: { authorization: "Bearer pcrm_" + "0".repeat(48) }, redirect: "manual" });
    check(bad.status === 401, "mauvaise clé refusée");
    const pre = await fetch(`${BASE}/api/extension/contact`, { method: "OPTIONS" });
    check(pre.status === 204, "pré-vérification CORS acceptée");

    const existingCo = await company("ExtShop", { linkedin: "https://www.linkedin.com/company/extshop-paris/" });
    const look = await (await ext(`lookup?${new URLSearchParams({ profile: "https://www.linkedin.com/in/claire-ext-123/?miniProfile=x", company: "Ext Shop", companyUrl: "https://www.linkedin.com/company/extshop-paris/about/" })}`)).json();
    check(look.ok && !look.existing && look.matches[0]?.id === existingCo.id && look.matches[0].sameLinkedin, "entreprise retrouvée par sa page LinkedIn", JSON.stringify(look).slice(0, 200));

    const add = await ext("contact", { method: "POST", body: JSON.stringify({ profile: "https://www.linkedin.com/in/Claire-Ext-123/", name: "Claire Ext", role: "CEO", isDecisionMaker: true, companyId: existingCo.id, email: "Claire <claire@ext.fr>" }) });
    const added = await add.json();
    check(add.status === 200 && added.ok && !added.created, "contact ajouté à l'entreprise existante", JSON.stringify(added));
    const k = await prisma.contact.findUnique({ where: { id: added.contactId } });
    check(k.linkedin === "https://www.linkedin.com/in/claire-ext-123" && k.email === "claire@ext.fr" && k.isDecisionMaker && k.role === "CEO", "profil normalisé, email nettoyé, décideur, poste");
    check((await prisma.interaction.count({ where: { companyId: existingCo.id, content: { startsWith: "Contact ajouté depuis LinkedIn" } } })) === 1, "ajout noté dans l'historique");

    const dup = await ext("contact", { method: "POST", body: JSON.stringify({ profile: "https://linkedin.com/in/claire-ext-123", name: "Claire Ext", companyId: existingCo.id }) });
    check(dup.status === 409 && (await dup.json()).duplicate, "même profil : pas de doublon, lien vers la fiche");
    const again = await (await ext(`lookup?${new URLSearchParams({ profile: "https://www.linkedin.com/in/claire-ext-123" })}`)).json();
    check(again.existing?.companyId === existingCo.id, "profil déjà présent signalé dès l'ouverture");

    const fresh = await (await ext("contact", { method: "POST", body: JSON.stringify({ profile: "https://www.linkedin.com/in/new-ext-456", name: "Paul Neuf", role: "Head of Growth", newCompany: { name: "Flow NeuveExt", linkedin: "https://www.linkedin.com/company/neuveext/" } }) })).json();
    const newCo = fresh.ok ? await prisma.company.findUnique({ where: { id: fresh.companyId }, include: { contacts: true } }) : null;
    check(fresh.created && newCo && newCo.relevance === null && newCo.linkedin === "https://www.linkedin.com/company/neuveext" && newCo.contacts[0].isPrimary, "nouvelle entreprise créée non classée (passe par Tri), contact principal", JSON.stringify(fresh));

    // Relation proche : le profil (même déjà contact d'une entreprise) devient une fiche personne de son seul propriétaire.
    const rel = await ext("relation", { method: "POST", body: JSON.stringify({ profile: "https://www.linkedin.com/in/claire-ext-123/", name: "Claire Ext", role: "CEO", company: "Ext Shop" }) });
    const relBody = await rel.json();
    const relRow = await prisma.relation.findFirst({ where: { linkedin: "https://www.linkedin.com/in/claire-ext-123" }, include: { owner: true } });
    check(rel.status === 200 && relBody.url?.includes(`/relations/${relRow?.id}`) && relRow.owner.name === "balthazar" && relRow.company === "Ext Shop" && relRow.role === "CEO", "relation ajoutée depuis l'extension (fiche personne, entreprise en texte)", JSON.stringify(relBody));
    const relDup = await ext("relation", { method: "POST", body: JSON.stringify({ profile: "https://linkedin.com/in/claire-ext-123", name: "Claire Ext" }) });
    const relLook = await (await ext(`lookup?${new URLSearchParams({ profile: "https://www.linkedin.com/in/claire-ext-123" })}`)).json();
    check(relDup.status === 409 && relLook.relation?.id === relRow.id && relLook.existing, "relation : pas de doublon, déjà-relation signalée à l'ouverture du profil");
    await prisma.relation.delete({ where: { id: relRow.id } });

    // ChatGPT : la même clé ouvre les routes /api/gpt/* (lecture seule), décrites par un schéma public.
    const gpt = async (path, auth = true) => fetch(`${BASE}/api/gpt/${path}`, { headers: auth ? { authorization: `Bearer ${key}` } : {}, redirect: "manual" });
    const spec = await (await gpt("openapi", false)).json();
    const found = await (await gpt("companies?q=ExtShop")).json();
    const sheet = await (await gpt(`companies/${existingCo.id}`)).json();
    check(spec.paths["/api/gpt/companies/{id}"] && found.companies?.some((c) => c.id === existingCo.id) && sheet.contacts?.some((c) => c.name === "Claire Ext"), "ChatGPT : schéma public, recherche et fiche avec la même clé", JSON.stringify(found).slice(0, 200));
    check((await gpt("tasks", false)).status === 401, "ChatGPT : sans clé, refusé (pas de redirection vers la connexion)");

    const rev = await act("revokeMyExtensionToken");
    check(rev.ok && (await ext("me")).status === 401, "clé révoquée : plus utilisable");
  }

  console.log("Extension LinkedIn : import des décideurs d'une page entreprise, changements de poste");
  {
    const key = (await act("generateExtensionToken")).result;
    const ext = (path, body) =>
      fetch(`${BASE}/api/extension/${path}`, { method: body ? "POST" : "GET", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

    // Import groupé : décideurs ajoutés, profils déjà connus signalés, membres anonymes ignorés.
    const target = await company("Bulk Maison", { linkedin: "https://www.linkedin.com/company/bulk-maison/", contacts: [] });
    const known = await company("Bulk Ailleurs", { contacts: [{ name: "Déjà Connu", linkedin: "https://www.linkedin.com/in/deja-connu", isPrimary: true }] });
    const bulk = await ext("contacts", {
      companyId: target.id,
      people: [
        { profile: "https://www.linkedin.com/in/anne-ceo/", name: "Anne Patronne", role: "CEO & co-fondatrice", isDecisionMaker: true },
        { profile: "https://www.linkedin.com/in/marc-ecom", name: "Marc Ecom", role: "Head of E-commerce" },
        { profile: "https://www.linkedin.com/in/deja-connu/", name: "Déjà Connu", role: "Directeur" },
        { profile: "https://www.linkedin.com/in/anne-ceo", name: "Anne Patronne", role: "CEO" },
        { profile: "https://www.linkedin.com/in/anon", name: "Membre LinkedIn", role: "" },
      ],
    });
    const tc = await prisma.contact.findMany({ where: { companyId: target.id }, orderBy: { createdAt: "asc" } });
    check(bulk.ok && bulk.added === 2 && tc.length === 2 && tc[0].isPrimary && tc.every((k) => k.isDecisionMaker), "import groupé : 2 décideurs ajoutés (doublons et membres anonymes ignorés), le premier en contact principal", JSON.stringify(bulk));
    check(bulk.skipped?.length === 1 && bulk.skipped[0].companyName === `${PREFIX}Bulk Ailleurs`, "profil déjà dans le CRM signalé avec son entreprise", JSON.stringify(bulk.skipped));
    const bulkNew = await ext("contacts", { newCompany: { name: "Flow Bulk Nouvelle", linkedin: "https://www.linkedin.com/company/bulk-nouvelle/people/" }, people: [{ profile: "https://www.linkedin.com/in/zoe-new", name: "Zoé Nouvelle", role: "Gérante" }] });
    const nc = bulkNew.ok ? await prisma.company.findUnique({ where: { id: bulkNew.companyId }, include: { contacts: true } }) : null;
    check(bulkNew.created && nc?.relevance === null && nc.linkedin === "https://www.linkedin.com/company/bulk-nouvelle" && nc.contacts[0].isDecisionMaker, "import vers une nouvelle entreprise : créée non classée (Tri)");

    // Changement d'entreprise : détecté à l'ouverture du profil, puis appliqué.
    const oldCo = await company("Poste Ancienne", {
      status: "TO_CONTACT",
      contacts: [
        { name: "Léo Partant", role: "CEO", email: "leo@ancienne.fr", phone: "06 12 34 56 78", linkedin: "https://www.linkedin.com/in/leo-partant", isDecisionMaker: true, isPrimary: true },
        { name: "Sam Relais", email: "sam@ancienne.fr", isDecisionMaker: false },
      ],
    });
    const leo = oldCo.contacts.find((k) => k.name === "Léo Partant");
    const leoTask = await task(oldCo, "EMAIL", { contact: leo });
    const newCo2 = await company("Poste Nouvelle", { linkedin: "https://www.linkedin.com/company/poste-nouvelle" });
    const same = await ext(`lookup?${new URLSearchParams({ profile: "https://www.linkedin.com/in/leo-partant", company: `${PREFIX}Poste Ancienne`, role: "CEO" })}`);
    check(same.existing && !same.existing.jobChange && !same.existing.roleChange, "même entreprise, même poste : rien à signaler", JSON.stringify(same.existing));
    const roleOnly = await ext(`lookup?${new URLSearchParams({ profile: "https://www.linkedin.com/in/leo-partant", company: `${PREFIX}Poste Ancienne SAS`, role: "Président" })}`);
    check(roleOnly.existing?.roleChange && !roleOnly.existing.jobChange, "nouveau poste dans la même entreprise détecté", JSON.stringify(roleOnly.existing));
    const moved = await ext(`lookup?${new URLSearchParams({ profile: "https://www.linkedin.com/in/leo-partant", company: "Poste Nouvelle", companyUrl: "https://www.linkedin.com/company/poste-nouvelle/", role: "Directeur général" })}`);
    check(moved.existing?.jobChange && moved.matches[0]?.id === newCo2.id && !moved.matches.some((m) => m.id === oldCo.id), "changement d'entreprise détecté, nouvelle entreprise proposée", JSON.stringify(moved).slice(0, 300));
    const jc = await ext("job-change", { contactId: leo.id, role: "Directeur général", companyId: newCo2.id });
    check(jc.ok && jc.companyId === newCo2.id, "changement appliqué", JSON.stringify(jc));
    const leoOld = await prisma.contact.findUnique({ where: { id: leo.id } });
    const leoNew = await prisma.contact.findFirst({ where: { companyId: newCo2.id, name: "Léo Partant" } });
    check(leoNew && leoNew.linkedin === "https://www.linkedin.com/in/leo-partant" && leoNew.role === "Directeur général" && leoNew.isDecisionMaker && leoNew.phone === "06 12 34 56 78" && !leoNew.email, "il suit sa nouvelle entreprise (profil, poste, portable ; pas l'ancien email pro)", JSON.stringify(leoNew));
    check(leoOld.stoppedChannels.length === 3 && !leoOld.linkedin && /a quitté/.test(leoOld.role) && !leoOld.isPrimary, "ancienne fiche : gardé pour l'historique, plus prospecté", JSON.stringify(leoOld));
    check((await prisma.calendarEntry.findUnique({ where: { id: leoTask.id } })).status === "CANCELLED", "ses tâches prévues chez l'ancienne entreprise sont annulées");
    const relay = await planned(oldCo.id);
    // Jamais prospectée (aucune étape faite) : plus de tâche, elle repart des Listes (Cold call ou Mail 1) avec le contact suivant.
    check(relay.every((e) => e.contactId !== leo.id), "plus aucune tâche pour le contact parti", JSON.stringify(relay.map((e) => [e.type, e.contactId])));
    check((await prisma.interaction.count({ where: { subject: "Changement de poste", companyId: { in: [oldCo.id, newCo2.id] } } })) === 2, "le changement est noté sur les deux fiches");
    const again2 = await ext(`lookup?${new URLSearchParams({ profile: "https://www.linkedin.com/in/leo-partant", company: "Poste Nouvelle", role: "Directeur général" })}`);
    check(again2.existing?.companyId === newCo2.id && !again2.existing.jobChange, "son profil pointe maintenant vers la nouvelle fiche");

    const roleUpd = await ext("contact-role", { contactId: tc[1].id, role: "Directeur e-commerce" });
    const marc = await prisma.contact.findUnique({ where: { id: tc[1].id } });
    check(roleUpd.ok && marc.role === "Directeur e-commerce", "nouveau poste enregistré depuis l'extension");
    await act("revokeMyExtensionToken");
  }

  console.log("Extension LinkedIn : entreprise retrouvée malgré les écarts d'écriture");
  {
    const key = (await act("generateExtensionToken")).result;
    const look = async (params) =>
      (await fetch(`${BASE}/api/extension/lookup?${new URLSearchParams(params)}`, { headers: { authorization: `Bearer ${key}` } })).json();
    const lumiere = await company("VERRERIE AURELIENNE SAS");
    const bleu = await company("Atelier Bleu Créations", { website: "https://www.atelierbleu.fr" });
    const kiwi = await company("Kiwi Shop Paris");
    const r1 = await look({ company: "Flow Verrerie Aurélienne" });
    check(r1.matches[0]?.id === lumiere.id && r1.matches[0].best && r1.matches[0].sameName, "accents, majuscules et « SAS » : « Verrerie Aurélienne » retrouve « VERRERIE AURELIENNE SAS »", JSON.stringify(r1.matches?.slice(0, 2)));
    const r1b = await look({ company: "Verrerie Aurélienne" });
    check(r1b.matches[0]?.id === lumiere.id, "nom partiel retrouvé aussi (« Verrerie Aurélienne »)");
    const r2 = await look({ companyUrl: "https://www.linkedin.com/company/atelierbleu/" });
    check(r2.matches[0]?.id === bleu.id, "page LinkedIn « atelierbleu » rapprochée du site atelierbleu.fr", JSON.stringify(r2.matches?.slice(0, 2)));
    const r3 = await look({ company: "Kiwi Shop" });
    check(r3.matches.some((m) => m.id === kiwi.id), "nom plus court sur LinkedIn : « Kiwi Shop » retrouve « Kiwi Shop Paris »");
    const r4 = await look({ company: "Zzyzx Industries" });
    check(r4.matches.length === 0 || !r4.matches.some((m) => [lumiere.id, bleu.id, kiwi.id].includes(m.id)), "aucun faux rapprochement pour un nom sans rapport");
    await act("revokeMyExtensionToken");
  }

  console.log("Agenda : déplacer, reporter, créer depuis un créneau, noter");
  {
    const c = await company("Agenda Glisser");
    const demo = await task(c, "DEMO", { date: day(1, 10, 0) });
    const r = await act("scheduleEntry", demo.id, ymd(day(2)), "14:30");
    const moved = await prisma.calendarEntry.findUnique({ where: { id: demo.id } });
    check(r.ok && sameDay(moved.date, day(2)) && moved.date.getHours() === 14 && moved.date.getMinutes() === 30, "rendez-vous glissé sur la grille : nouveau jour et nouvelle heure", JSON.stringify(r));
    await act("scheduleEntry", demo.id, ymd(day(3)), null);
    const kept = await prisma.calendarEntry.findUnique({ where: { id: demo.id } });
    check(sameDay(kept.date, day(3)) && kept.date.getHours() === 14 && kept.date.getMinutes() === 30, "déplacé sur un autre jour sans heure : l'heure est gardée");
    const call = await task(c, "CALL", { date: day(1, 9, 0) });
    await act("scheduleEntry", call.id, ymd(day(1)), "16:15");
    const fixed = await prisma.calendarEntry.findUnique({ where: { id: call.id } });
    check(fixed.date.getHours() === 16 && fixed.date.getMinutes() === 15 && fixed.date.getMilliseconds() === 7, "tâche de prospection posée à une heure : devient un rappel à heure fixe");
    const bad = await act("scheduleEntry", demo.id, "demain", "25:00");
    check(!bad.ok, "date invalide refusée");
    await act("saveEntryNotes", demo.id, "  Ordre du jour : module IA  ");
    check((await prisma.calendarEntry.findUnique({ where: { id: demo.id } })).notes === "Ordre du jour : module IA", "note enregistrée depuis la fiche de l'agenda");

    const created = await act("quickAddEntry", form({ type: "DEMO", date: ymd(day(4)), time: "11:00", companyId: c.id, contactId: c.contacts[0].id }));
    const q = created.ok ? await prisma.calendarEntry.findUnique({ where: { id: created.result.id } }) : null;
    check(q && q.type === "DEMO" && q.companyId === c.id && q.ownerId === owner.id && q.date.getHours() === 11 && sameDay(q.date, day(4)), "créneau cliqué : démo créée au bon jour, à la bonne heure, pour moi", JSON.stringify(created));
    const titled = await act("quickAddEntry", form({ type: "OTHER", date: ymd(day(4)), time: "15:00", title: "Flow Point d'équipe" }));
    const t = titled.ok ? await prisma.calendarEntry.findUnique({ where: { id: titled.result.id } }) : null;
    check(t && t.companyId === null && t.title === "Flow Point d'équipe", "rendez-vous sans entreprise : un titre suffit");
    const rappel = await act("quickAddEntry", form({ type: "CALL", date: ymd(day(4)), time: "17:00", companyId: c.id }));
    const rp = rappel.ok ? await prisma.calendarEntry.findUnique({ where: { id: rappel.result.id } }) : null;
    check(rp && rp.date.getMilliseconds() === 7, "rappel créé dans l'agenda : à heure fixe");
    check(!(await act("quickAddEntry", form({ type: "DEMO", date: ymd(day(4)), time: "11:00" }))).ok, "démo sans entreprise refusée");
    check(!(await act("quickAddEntry", form({ type: "OTHER", date: ymd(day(4)), time: "11:00" }))).ok, "ni entreprise ni titre : refusé");
    const c2 = await company("Agenda Contact Deux", { contacts: [{ name: "Premier", isPrimary: true }, { name: "Second" }] });
    const ed = await task(c2, "DEMO", { date: day(1, 10, 0) });
    const vianney = await prisma.user.findUniqueOrThrow({ where: { name: "vianney" } });
    const upd = await act("updateAgendaEntry", ed.id, form({ date: ymd(day(2)), time: "15:30", type: "VISIT", contactId: c2.contacts[1].id, ownerId: vianney.id, notes: "Apporter la démo" }));
    const e2 = await prisma.calendarEntry.findUnique({ where: { id: ed.id } });
    check(upd.ok && e2.type === "VISIT" && sameDay(e2.date, day(2)) && e2.date.getHours() === 15 && e2.date.getMinutes() === 30 && e2.contactId === c2.contacts[1].id && e2.ownerId === vianney.id && e2.notes === "Apporter la démo", "fiche de l'agenda : jour, heure, type, contact, responsable et notes modifiés", JSON.stringify(upd));
    const opts = await act("agendaEntryOptions", ed.id);
    check(opts.ok && opts.result.contacts.length === 2 && opts.result.contacts[0].name === "Premier", "fiche de l'agenda : contacts de l'entreprise proposés (principal d'abord)");
    check(!(await act("updateAgendaEntry", ed.id, form({ date: ymd(day(2)), time: "15:30", contactId: c.contacts[0].id }))).ok, "contact d'une autre entreprise refusé");
    if (t) {
      const u2 = await act("updateAgendaEntry", t.id, form({ date: ymd(day(4)), time: "16:00", title: "Flow Point renommé", type: "DEMO" }));
      const t2 = await prisma.calendarEntry.findUnique({ where: { id: t.id } });
      check(!u2.ok && t2.title === "Flow Point d'équipe", "rendez-vous sans entreprise : pas de démo possible");
      await act("updateAgendaEntry", t.id, form({ date: ymd(day(4)), time: "16:00", title: "Flow Point renommé" }));
      check((await prisma.calendarEntry.findUnique({ where: { id: t.id } })).title === "Flow Point renommé", "rendez-vous sans entreprise : titre modifié");
    }
    const cb = await task(c, "CALL", { date: day(1, 9, 0) });
    await act("updateAgendaEntry", cb.id, form({ date: ymd(day(1)), time: "11:45", type: "DEMO" }));
    const cb2 = await prisma.calendarEntry.findUnique({ where: { id: cb.id } });
    check(cb2.type === "CALL" && cb2.date.getMilliseconds() === 7 && cb2.date.getHours() === 11, "tâche de prospection modifiée : reste un appel, à heure fixe");
    if (t) await prisma.calendarEntry.delete({ where: { id: t.id } });

    const saved = cookie;
    cookie = await sessionCookie("alexis");
    check(!(await act("scheduleEntry", demo.id, ymd(day(5)), "10:00")).ok, "profil restreint : ne déplace pas la tâche d'un autre");
    check(!(await act("quickAddEntry", form({ type: "OTHER", date: ymd(day(4)), time: "11:00", title: "Flow interdit" }))).ok, "profil restreint : pas de création");
    cookie = saved;
  }

  console.log("Messagerie : fil d'équipe, conversation privée, non lus, fiche citée, suppression");
  {
    await Promise.all([prisma.message.deleteMany({}), prisma.messageRead.deleteMany({})]);
    const vianney = await prisma.user.findUniqueOrThrow({ where: { name: "vianney" } });
    const alexis = await prisma.user.findUniqueOrThrow({ where: { name: "alexis" } });
    const c = await company("Message Citee");
    const dm = `dm:${[owner.id, vianney.id].sort().join(":")}`;
    const asUser = async (name, fn) => {
      const saved = cookie;
      cookie = await sessionCookie(name);
      try {
        return await fn();
      } finally {
        cookie = saved;
      }
    };
    const api = async (path, name) => {
      const res = await fetch(`${BASE}${path}`, { headers: { cookie: await sessionCookie(name) } });
      return { status: res.status, body: await res.json() };
    };
    const sent = await act("postMessage", dm, "Salut, tu peux reprendre cette démo ?", { kind: "company", id: c.id });
    check(sent.ok && sent.result.ref?.href === `/companies/${c.id}` && sent.result.ref?.label === c.name, "message privé envoyé, avec la fiche citée (lien construit par le serveur)", JSON.stringify(sent).slice(0, 200));
    const vUnread = await api("/api/messages/unread", "vianney");
    check(vUnread.body.total === 1, "le destinataire a 1 message non lu", JSON.stringify(vUnread.body));
    const mineUnread = await api("/api/messages/unread", owner.name);
    check(mineUnread.body.total === 0, "l'expéditeur n'a pas de non lu pour son propre message");
    const notifs = (await api("/api/notifications", "vianney")).body;
    check(Array.isArray(notifs) && notifs.some((n) => n.kind === "message" && n.href === `/messages?c=${encodeURIComponent(dm)}`), "le destinataire est notifié (cloche et alerte)", JSON.stringify(notifs).slice(0, 200));
    const aView = await api(`/api/messages?conv=${encodeURIComponent(dm)}`, "alexis");
    check(aView.status === 403, "une conversation privée est inaccessible aux autres");
    check((await asUser("alexis", () => act("postMessage", dm, "intrus"))).ok === false, "impossible d'écrire dans la conversation des autres");
    const opened = await api(`/api/messages?conv=${encodeURIComponent(dm)}&read=1`, "vianney");
    check(opened.body.messages.length === 1 && opened.body.messages[0].text.startsWith("Salut") && !opened.body.messages[0].mine, "le destinataire lit le message");
    check((await api("/api/messages/unread", "vianney")).body.total === 0, "ouvrir la conversation la marque comme lue");
    const reply = await asUser("vianney", () => act("postMessage", dm, "Oui je m'en occupe 👍"));
    check(reply.ok, "réponse envoyée");
    const after = await api(`/api/messages?conv=${encodeURIComponent(dm)}&after=${sent.result.ts}`, owner.name);
    check(after.body.messages.length === 1 && after.body.messages[0].fromName === vianney.displayName, "seuls les nouveaux messages arrivent (rafraîchissement du fil)");
    await act("postMessage", "team", "Bravo pour la démo d'hier !");
    check((await api("/api/messages/unread", "alexis")).body.total === 1 && (await api("/api/messages/unread", "vianney")).body.total === 1, "un message d'équipe arrive chez tout le monde", "");
    const shared = await act("shareWithColleague", alexis.id, "à rappeler", { kind: "company", id: c.id });
    check(shared.ok && shared.result.conv === `dm:${[owner.id, alexis.id].sort().join(":")}`, "« Partager » une fiche ouvre la conversation privée avec le collègue");
    const fiche = (who) => fetch(`${BASE}/companies/${c.id}`, { headers: { cookie: who } }).then((r) => r.text());
    check((await fiche(cookie)).includes("à rappeler") && !(await fiche(await sessionCookie("vianney"))).includes("à rappeler"), "fiche : le partage apparaît dans « Discussions de l'équipe », seulement pour les membres de la conversation");
    check(!(await act("postMessage", dm, "   ")).ok, "message vide refusé");
    const del = await asUser("alexis", () => act("removeMessage", sent.result.key));
    check(!del.ok, "on ne supprime pas le message d'un autre");
    await act("removeMessage", sent.result.key);
    check(!(await prisma.setting.findUnique({ where: { key: sent.result.key } })), "son propre message supprimé");
    const convs = (await api("/api/messages", owner.name)).body.conversations;
    check(convs[0]?.conv === "team" && convs.length === 3 && convs.every((x) => x.unread >= 0), "liste des conversations : Équipe puis chaque collègue");
    await Promise.all([prisma.message.deleteMany({}), prisma.messageRead.deleteMany({})]);
  }

  console.log("Gestion › Cycle de vente : jours des étapes réglables par Tier");
  {
    const days = (over = {}) => {
      const f = {};
      const base = OLD_DAYS;
      for (const [t, stages] of Object.entries(base)) for (const [st, d] of Object.entries(stages)) f[`${t}:${st}`] = over[`${t}:${st}`] ?? d;
      return form(f);
    };
    const bad = await act("updateCycleDays", null, days({ "T2:MAIL_2": 6 }));
    check(bad.ok && bad.result.ok === false && /Mail 3 \(J\+5\) doit venir après Mail 2 \(J\+6\)/.test(bad.result.message), "jours dans le désordre sur un canal : refusé, avec l'étape en cause", JSON.stringify(bad.result));
    const saved = await act("updateCycleDays", null, days({ "T2:MAIL_2": 3 }));
    check(saved.ok && saved.result.ok && JSON.parse((await prisma.setting.findUnique({ where: { key: "cycle:days" } })).value).T2.MAIL_2 === 3, "jours enregistrés (Tier 2 : Mail 2 à J+3)", JSON.stringify(saved.result));
    // Ils pilotent le cycle : une fiche Tier 2 dont le Mail 1 part a son Mail 2 à J+3.
    const c = await company("Cycle Jours Regles", { status: "TO_CONTACT", tier: "T2", revenue: 5_000_000, contacts: [{ name: "Zoé Reglage", email: "zoe@reglage.test", phone: "01 22 33 44 55", isDecisionMaker: true, isPrimary: true }] });
    await act("recordCycleOutcome", c.id, "NO_ANSWER");
    const m1 = (await planned(c.id)).find((e) => e.cycleStage === "MAIL_1");
    await act("recordProspectOutcome", m1.id, "SENT", form());
    const m2 = (await planned(c.id)).find((e) => e.cycleStage === "MAIL_2");
    check(m2 && sameDay(m2.date, workday(3)), "fiche Tier 2 : Mail 1 envoyé → Mail 2 à J+3, le jour réglé", JSON.stringify(m2?.date));
    const gestion = (await fetch(`${BASE}/gestion`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(gestion.includes('data-testid="cycle-days"') && /name="T2:MAIL_2"[^>]*value="3"|value="3"[^>]*name="T2:MAIL_2"/.test(gestion) && gestion.includes("défaut J+1"), "Gestion : le tableau montre J+3 et rappelle le jour par défaut (J+1)", "");
    const reset = await act("updateCycleDays", null, form({ reset: "1" }));
    check(reset.ok && reset.result.ok && !(await prisma.setting.findUnique({ where: { key: "cycle:days" } })), "« Rétablir les jours par défaut » efface le réglage", JSON.stringify(reset.result));
  }

  console.log("Cohérence entre les canaux : le mail d'abord, un message écrit par jour et par personne, le fil rouge dans les relances");
  {
    // Cadence par défaut (aucun réglage) : une histoire par personne, le mail ouvre.
    await prisma.setting.deleteMany({ where: { key: "cycle:days" } });
    const page = async (q) => (await fetch(`${BASE}/prospecter?${q}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    // Texte affiché seulement (sans les données des scripts ni les balises, où les modèles restent bruts).
    const visible = (h) => h.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
    const dateOf = async (e) => (await prisma.calendarEntry.findUnique({ where: { id: e.id } })).date;
    const c = await company("Fil Rouge", {
      status: "TO_CONTACT",
      contacts: [{ name: "Fanny Fil", email: "fanny@filrouge.test", phone: "06 55 44 33 22", linkedin: "https://www.linkedin.com/in/fanny-fil", isDecisionMaker: true, isPrimary: true }],
    });
    const start = await act("startProspectSession", { ids: [c.id] }, "EMAIL", { claim: true });
    const at = async (stage) => (await planned(c.id)).find((e) => e.cycleStage === stage);
    const [m1, cc, li, wa] = [await at("MAIL_1"), await at("COLD_CALL"), await at("LINKEDIN_1"), await at("WHATSAPP_1")];
    check(
      start.ok && m1 && sameDay(m1.date, day(0)) && li && sameDay(li.date, day(0)) && cc && sameDay(cc.date, workday(2)) && wa && sameDay(wa.date, workday(3)),
      "cadence : Mail 1 et demande LinkedIn aujourd'hui, appel 1 à J+2, WhatsApp à J+3",
      JSON.stringify((await planned(c.id)).map((e) => [e.cycleStage, ymd(e.date)]))
    );
    const call = await act("startProspectSession", { ids: [c.id] }, "CALL", { claim: true });
    check(call.result?.ok === false, "séance d'appels : la fiche n'y entre pas tant que son appel ne tombe pas aujourd'hui (le mail d'abord)", JSON.stringify(call));
    // L'appel tombe aujourd'hui alors que le premier mail n'est pas parti : il attend.
    await prisma.calendarEntry.update({ where: { id: cc.id }, data: { date: day(0, 9) } });
    await page("canal=CALL");
    check(sameDay(await dateOf(cc), workday(1)), "premier mail pas encore parti : l'appel attend le lendemain");
    // Le mail part : l'appel du jour reste, et son script cite le mail.
    await act("recordProspectOutcome", m1.id, "SENT", form());
    await prisma.calendarEntry.update({ where: { id: cc.id }, data: { date: day(0, 9) } });
    const script = visible(await page(`canal=CALL&focus=${cc.id}`));
    check(
      sameDay(await dateOf(cc), day(0)) && /je vous appelle suite à mon mail de tout à l'heure au sujet de/.test(script),
      "mail parti : l'appel du jour reste, et son script cite le mail ([Fil rouge])",
      script.match(/je vous appelle[^<]{0,80}/)?.[0]
    );
    // La demande LinkedIn ne compte pas : elle reste aujourd'hui, même mail parti. Un message écrit de plus (WhatsApp), lui, attend demain.
    await page("canal=LINKEDIN");
    check(sameDay(await dateOf(li), day(0)), "mail parti aujourd'hui : la demande LinkedIn reste (elle ne compte pas comme un message)");
    await prisma.calendarEntry.update({ where: { id: wa.id }, data: { date: day(0, 9) } });
    await page("canal=WHATSAPP");
    check(sameDay(await dateOf(wa), workday(1)), "mail déjà parti aujourd'hui : le WhatsApp attend le lendemain (un seul message écrit par jour et par personne)");
    // Sans contact précédent, le fil rouge disparaît proprement.
    const fresh = await company("Fil Vide", { status: "TO_CALL", contacts: [{ name: "Victor Vide", phone: "06 66 55 44 33", isPrimary: true }] });
    const t = await task(fresh, "CALL", { cycleStage: "COLD_CALL" });
    const blank = visible(await page(`canal=CALL&focus=${t.id}`));
    check(
      /je vous appelle au sujet de/.test(blank) && !blank.includes("[Fil rouge]") && !/je vous appelle suite à/.test(blank),
      "premier contact : « je vous appelle au sujet de… », sans marqueur ni « suite à »",
      blank.match(/je vous appelle[^<]{0,60}/)?.[0]
    );
    await prisma.company.deleteMany({ where: { id: { in: [c.id, fresh.id] } } });
    await pinOldDays();
  }

  console.log("Schéma : trois canaux en parallèle dès J0, chacun à sa date ; un appel décroché arrête les autres ; fin = pause puis nouveau J0");
  {
    const c = await company("Cycle Complet", {
      status: "TO_CONTACT",
      sector: "ZZ Cycle",
      contacts: [
        // Lignes fixes : ce scénario suit les trois canaux sans WhatsApp (testé à part).
        { name: "Ada Decideuse", email: "ada@cycle.test", phone: "01 10 20 30 40", isDecisionMaker: true, isPrimary: true },
        { name: "Basile Second", email: "basile@cycle.test", phone: "01 10 20 30 41" },
      ],
    });
    const [ada, basile] = [c.contacts.find((k) => k.name.startsWith("Ada")), c.contacts.find((k) => k.name.startsWith("Basile"))];
    const lanes = async () => planned(c.id);
    const at = async (stage) => (await lanes()).find((e) => e.cycleStage === stage);
    // Le temps passe : une étape prévue plus tard arrive à son jour (une étape ne se fait jamais avant).
    const arrive = (e) => prisma.calendarEntry.update({ where: { id: e.id }, data: { date: day(0, 9) } });
    const show = (list) => JSON.stringify(list.map((e) => [e.type, e.cycleStage, ymd(e.date), e.contactId === ada.id ? "Ada" : e.contactId === basile.id ? "Basile" : e.contactId, e.notes?.slice(0, 20)]));
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const listeHtml = await get(`/listes?liste=${encodeURIComponent("ZZ Cycle")}`);
    check(listeHtml.includes(c.name) && listeHtml.includes(`data-company="${c.id}" data-stage="COLD_CALL"`) && listeHtml.includes("À démarrer"), "Listes : jamais prospectée, elle attend dans la liste de son secteur", listeHtml.slice(0, 0));
    // Pertinence modifiable depuis la ligne de la liste (même action que la fiche).
    const rowAt = listeHtml.indexOf(`data-company="${c.id}"`);
    check(/<select[^>]*aria-label="Pertinence"/.test(listeHtml.slice(rowAt, listeHtml.indexOf("</li>", rowAt))), "Listes : pertinence modifiable sur la ligne de l'entreprise");

    // Départ depuis la liste (J0) : appel 1, LinkedIn 1 et mail 1 le même jour à la décideuse ; l'appel 1 sans réponse → appel 2 à J+1, à elle.
    // Chaque personne a sa séquence : le second contact démarre la sienne à J+1, sans attendre les relances de la première.
    const r1 = await act("recordCycleOutcome", c.id, "NO_ANSWER");
    let all = await lanes();
    const cc2 = all.find((e) => e.cycleStage === "COLD_CALL_2");
    const li1 = all.find((e) => e.cycleStage === "LINKEDIN_1");
    const m1 = all.find((e) => e.cycleStage === "MAIL_1");
    check(
      r1.ok && cc2 && sameDay(cc2.date, workday(1)) && cc2.contactId === ada.id && li1 && li1.contactId === ada.id && sameDay(li1.date, new Date()) && li1.notes === "Envoyer la demande de connexion LinkedIn" && m1 && m1.contactId === ada.id && sameDay(m1.date, new Date()),
      "J0 : LinkedIn 1 et Mail 1 aujourd'hui ; appel 1 sans réponse → appel 2 à J+1 à la même personne",
      show(all) + (r1.error ?? "")
    );
    const his = all.filter((e) => e.contactId === basile.id);
    check(
      his.map((e) => e.cycleStage).sort().join() === "COLD_CALL,LINKEDIN_1,MAIL_1" && his.every((e) => sameDay(e.date, workday(1))),
      "le second contact démarre sa propre séquence à J+1 (appel 1, LinkedIn 1, mail 1), sans attendre les relances du premier",
      show(his)
    );
    // La suite du scénario suit les canaux d'une seule personne.
    await prisma.calendarEntry.deleteMany({ where: { contactId: basile.id } });
    await prisma.contact.delete({ where: { id: basile.id } });
    // Chaque canal avance seul, à sa date depuis J0.
    await act("recordProspectOutcome", m1.id, "SENT", form());
    await act("recordProspectOutcome", li1.id, "INVITE_SENT", form());
    const m2 = await at("MAIL_2");
    const li2 = await at("LINKEDIN_2");
    check(m2 && sameDay(m2.date, workday(2)) && li2 && sameDay(li2.date, workday(3)), "Mail 1 envoyé → Mail 2 à J+2 ; demande LinkedIn envoyée → LinkedIn 2 à J+3", show(await lanes()));
    const early = await act("recordProspectOutcome", cc2.id, "NO_ANSWER", form());
    check(!early.ok && /prévue le .* le cycle ne s'avance pas/.test(early.error ?? ""), "appel 2 (J+1) refusé aujourd'hui : une étape ne se fait jamais avant son jour", JSON.stringify(early));
    await arrive(cc2);
    await act("recordProspectOutcome", cc2.id, "NO_ANSWER", form());
    const cc3 = await at("COLD_CALL_3");
    // L'appel 2 (J+1) est fait aujourd'hui dans ce test : l'appel 3 (J+3) garde son écart de deux jours ouvrés avec lui.
    check(cc3 && sameDay(cc3.date, workday(2)) && cc3.contactId === ada.id, "appel 2 sans réponse → appel 3 deux jours ouvrés après (J+1 → J+3), toujours à la même personne", show(await lanes()));
    const waiting = await get(`/listes?liste=${encodeURIComponent("ZZ Cycle")}`);
    check(!waiting.includes(`data-company="${c.id}"`), "Listes : étapes prévues plus tard, plus dans la liste du jour");
    const board = await get(`/cycle?secteur=${encodeURIComponent("ZZ Cycle")}`);
    const col = (html, key) => { const i = html.indexOf(`data-column="${key}"`); return i < 0 ? "" : html.slice(i, html.indexOf("data-column=", i + 20)); };
    check(col(board, "MAIL_2").includes(c.name) && !col(board, "COLD_CALL").includes(c.name), "Cycle : dans la colonne de sa prochaine étape (Mail 2)", board.slice(0, 0));

    // Appel 3 décroché, il veut un mail : mails et LinkedIn s'arrêtent, seul part le mail « après appel », puis rappel à J+4.
    await arrive(cc3);
    await act("recordProspectOutcome", cc3.id, "WANTS_MAIL", form());
    all = await lanes();
    const afterCall = all.find((e) => e.type === "EMAIL");
    const back = all.find((e) => e.type === "CALL");
    check(
      all.length === 2 && afterCall && afterCall.cycleStage === null && sameDay(afterCall.date, workday(0)) && afterCall.contactId === ada.id && back && sameDay(back.date, workday(4)) &&
        (await prisma.calendarEntry.findUnique({ where: { id: m2.id } })).status === "CANCELLED" && (await prisma.calendarEntry.findUnique({ where: { id: li2.id } })).status === "CANCELLED",
      "appel décroché, veut un mail : Mail 2 et LinkedIn 2 arrêtés, mail « après appel » aujourd'hui à la personne appelée, rappel à J+4",
      show(all)
    );
    // Il ne répond plus au rappel : les canaux reprennent là où ils s'étaient arrêtés.
    await act("recordProspectOutcome", afterCall.id, "SENT", form());
    await arrive(back);
    await act("recordProspectOutcome", back.id, "NO_ANSWER", form());
    all = await lanes();
    check(all.map((e) => e.cycleStage).sort().join() === "COLD_CALL_4,LINKEDIN_2,MAIL_2", "rappel sans réponse : Mail 2 et LinkedIn 2 reprennent, et l'appel 4", show(all));

    // Les derniers mails et messages sans réponse : fin du schéma, pause de 3 semaines puis nouveau J0 sur les trois canaux.
    let last;
    for (let i = 0; i < 30; i++) {
      if ((await prisma.company.findUnique({ where: { id: c.id } })).snoozedUntil) break;
      const next = (await lanes())[0];
      if (!next) break;
      await arrive(next);
      last = await act("recordProspectOutcome", next.id, next.type === "CALL" ? "NO_ANSWER" : "SENT", form());
    }
    const done = await prisma.company.findUnique({ where: { id: c.id } });
    all = await lanes();
    check(
      done.status === "TO_CONTACT" && done.snoozedUntil && all.length === 3 && all.every((e) => sameDay(e.date, done.snoozedUntil)) && all.map((e) => e.cycleStage).sort().join() === "COLD_CALL,LINKEDIN_1,MAIL_1",
      "plus aucune étape sans réponse : pause de 3 semaines, puis le schéma repart (appel 1, LinkedIn 1, mail 1)",
      show(all) + JSON.stringify(done.status)
    );
    const paused = await get(`/cycle?secteur=${encodeURIComponent("ZZ Cycle")}`);
    check(!col(paused, "COLD_CALL").includes(c.name) && paused.includes("en pause"), "Cycle : en pause, cachée du tableau");
    const undo = await act("undoProspectAction", last.result.undo);
    all = await lanes();
    check(undo.ok && all.length === 1 && (await prisma.company.findUnique({ where: { id: c.id } })).snoozedUntil === null, "annulation du dernier envoi : sa tâche revient, pause levée", show(all));

    // Tâche datée liée à une étape : « revenir dans un mois » = le schéma repart dans un mois, l'étape prévue est remplacée
    const inMonth = ymd(day(30));
    const plan = await act("planCycleTask", c.id, "COLD_CALL", inMonth, "Rappeler après les soldes");
    all = await planned(c.id);
    check(
      plan.ok && all.length === 3 && all.every((x) => ymd(x.date) === inMonth && x.notes === "Rappeler après les soldes") && all.some((x) => x.cycleStage === "COLD_CALL"),
      "tâche datée : le schéma repart dans un mois (trois canaux), remplace l'étape prévue",
      JSON.stringify(all.map((x) => [x.cycleStage, ymd(x.date)]))
    );
    check(!(await act("planCycleTask", c.id, "FAX", inMonth)).ok && !(await act("planCycleTask", c.id, "MAIL_1", "demain")).ok, "étape ou date invalide refusée");
    const cc = all.find((x) => x.cycleStage === "COLD_CALL");
    await prisma.calendarEntry.updateMany({ where: { id: cc.id }, data: { date: day(0, 9) } });
    const today = await get(`/listes?who=all&liste=${encodeURIComponent(c.sector ?? "Généraliste & divers")}`);
    check(today.includes(`data-company="${c.id}"`), "à sa date : elle apparaît dans sa liste");
    const cockpit = await get(`/prospecter?canal=CALL&who=all&focus=${cc.id}`);
    check(/data-testid="cockpit-stage"[^>]*>Cold call</.test(cockpit) && cockpit.includes("Veut un mail"), "cockpit : l'étape du schéma est affichée, résultat « Veut un mail » proposé");
    const fiche = await get(`/companies/${c.id}`);
    check(fiche.includes('data-testid="cycle-strip" data-stage="COLD_CALL"') && fiche.includes('data-lane="LINKEDIN"') && fiche.includes('data-testid="cycle-task-form"'), "fiche : une frise par canal et « Tâche datée »");
    {
      // Nouveau départ (J0) : les compteurs des canaux repartent de zéro, l'appel d'avant reste dans l'historique.
      const z = await company("Compteurs Zero", { contacts: [{ name: "Zélie Zéro", phone: "06 12 12 12 12", isPrimary: true }] });
      const old = await task(z, "CALL", { status: "DONE", date: day(-10), completedAt: day(-10), cycleStage: "COLD_CALL" });
      await prisma.interaction.create({ data: { companyId: z.id, contactId: z.contacts[0].id, type: "CALL", content: "Ancien appel sans réponse", calendarEntryId: old.id, date: day(-10) } });
      const zeros = (html) => (html.match(/Aucune tentative/g) ?? []).length;
      const before = await get(`/companies/${z.id}`);
      await prisma.company.update({ where: { id: z.id }, data: { cycleStartedAt: day(0) } });
      const after = await get(`/companies/${z.id}`);
      check(zeros(after) > zeros(before) && after.includes("Ancien appel sans réponse"), "nouveau départ : compteurs des canaux à zéro, ancien historique toujours affiché", JSON.stringify([zeros(before), zeros(after)]));
      await prisma.company.delete({ where: { id: z.id } });
    }
    {
      // Pilotage › Charge : une fiche qui part demain compte dans les départs, et la suite de sa séquence dans les jours d'après (Mail 2 à J+1,
      // cadence par défaut).
      await prisma.setting.deleteMany({ where: { key: "cycle:days" } });
      const long = (d) => d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
      const read = async () => {
        const html = await get("/charge");
        const num = (re) => Number(html.match(re)?.[1] ?? 0);
        return { ok: html.includes('data-testid="workload"'), starts: num(new RegExp(`${long(workday(1))} : Fiches qui partent (\\d+)`)), mails: num(new RegExp(`${long(workday(2))} : Appels \\d+, Mails (\\d+)`)) };
      };
      const before = await read();
      const w = await company("Charge Demain", { contacts: [{ name: "Wendy Charge", email: "wendy@charge.test", isPrimary: true }], cycleStartedAt: workday(1) });
      await task(w, "EMAIL", { cycleStage: "MAIL_1", date: workday(1) });
      const after = await read();
      check(after.ok && after.starts === before.starts + 1 && after.mails === before.mails + 1, "Charge : la fiche qui part demain compte dans les départs, son Mail 2 le jour d'après", JSON.stringify([before, after]));
      await prisma.company.delete({ where: { id: w.id } });
      // Un mail envoyé aujourd'hui reste dans la colonne du jour (sinon « 28 départs, 7 mails » une fois 21 Mail 1 envoyés).
      if (!isOffDay(day(0))) {
        const todayMails = async () => {
          const html = await get("/charge");
          return { mails: Number(html.match(new RegExp(`${long(day(0))} : Appels \\d+, Mails (\\d+)`))?.[1] ?? -1), cell: /déjà faits : [^)]*Mails \d+ sur \d+/.test(html) };
        };
        const t0 = await todayMails();
        const s = await company("Charge Envoye", { contacts: [{ name: "Sam Charge", email: "sam@charge-envoye.test", isPrimary: true }], cycleStartedAt: day(0) });
        const m1 = await task(s, "EMAIL", { cycleStage: "MAIL_1" });
        const t1 = await todayMails();
        await prisma.calendarEntry.update({ where: { id: m1.id }, data: { status: "DONE", completedAt: new Date(), outcome: "SENT" } });
        const t2 = await todayMails();
        check(t1.mails === t0.mails + 1 && t2.mails === t1.mails && t2.cell, "Charge : un mail envoyé aujourd'hui reste compté dans la colonne du jour (« déjà faits : Mails N sur Y »)", JSON.stringify([t0, t1, t2]));
        await prisma.company.delete({ where: { id: s.id } });
      }
      await pinOldDays();
    }
    {
      // Ma journée : une barre par canal, X envois enregistrés aujourd'hui sur X + ce qui reste dans la file de Prospecter (la file fait foi).
      const LABELS = { EMAIL: "Mails", CALL: "Appels", LINKEDIN: "LinkedIn", WHATSAPP: "WhatsApp" };
      const read = async () => {
        const html = await get("/");
        const out = { ok: Object.keys(LABELS).every((k) => html.includes(`data-testid="now-progress-${k}"`)) };
        for (const [k, label] of Object.entries(LABELS)) {
          const m = html.match(new RegExp(`aria-label="${label} : (\\d+) sur (\\d+)"`));
          const from = html.indexOf(`data-testid="now-progress-${k}"`);
          const text = html.slice(from, html.indexOf('role="progressbar"', from)).replace(/<[^>]+>/g, "");
          out[k] = { done: Number(m?.[1] ?? -1), total: Number(m?.[2] ?? -1), text };
        }
        return out;
      };
      const queue = async () => {
        const html = await get("/prospecter?canal=EMAIL");
        return Object.fromEntries(Object.entries(LABELS).map(([k, label]) => [k, Number(html.match(new RegExp(`>${label} <span class="opacity-60">(\\d+)<`))?.[1] ?? -1)]));
      };
      const rest = (s) => Object.fromEntries(Object.keys(LABELS).map((k) => [k, s[k].total - s[k].done]));
      const mk = async (name, contact, type, extra = {}) => {
        const c = await company(name, { contacts: [{ isPrimary: true, ...contact }] });
        return { c, t: await task(c, type, extra) };
      };
      const before = await read();
      const sent = await mk("Avancement Envoye", { name: "Alma Jour", email: "alma@avancement-envoye.test" }, "EMAIL", { cycleStage: "MAIL_1" });
      const bounced = await mk("Avancement Invalide", { name: "Bob Jour", email: "bob@avancement-invalide.test" }, "EMAIL", { cycleStage: "MAIL_1" });
      const later = await mk("Avancement Report", { name: "Cleo Jour", email: "cleo@avancement-report.test" }, "EMAIL", { cycleStage: "MAIL_1" });
      const invite = await mk("Avancement Invitation", { name: "Dan Jour", linkedin: "https://www.linkedin.com/in/dan-avancement" }, "LINKEDIN", { cycleStage: "LINKEDIN_1", notes: "Envoyer la demande de connexion LinkedIn" });
      // Une tâche hors file (fiche « non classifiée ») ne compte pas : la file de Prospecter fait foi.
      const unrated = await company("Avancement Non Classee", { relevance: null, contacts: [{ name: "Eve Jour", email: "eve@avancement-nc.test", isPrimary: true }] });
      await task(unrated, "EMAIL", { cycleStage: "MAIL_1" });
      const mid = await read();
      const q1 = await queue();
      check(
        mid.ok && mid.EMAIL.done === before.EMAIL.done && mid.EMAIL.total === before.EMAIL.total + 3 && mid.LINKEDIN.total === before.LINKEDIN.total + 1 && JSON.stringify(rest(mid)) === JSON.stringify(q1),
        "Ma journée : le reste de chaque barre est exactement la file de Prospecter (fiche non classée hors file, non comptée)",
        JSON.stringify({ before: rest(before), mid: rest(mid), q1 })
      );
      await act("skipEntry", sent.t.id);
      const skipped = await read();
      await act("recordProspectOutcome", sent.t.id, "SENT", form());
      await act("recordProspectOutcome", bounced.t.id, "BOUNCED", form());
      await act("postponeEntry", later.t.id);
      await act("recordProspectOutcome", invite.t.id, "PENDING_ACCEPT", form());
      const after = await read();
      const q2 = await queue();
      check(skipped.EMAIL.done === mid.EMAIL.done && skipped.EMAIL.total === mid.EMAIL.total, "Ma journée : « Passer » ne compte pas comme un envoi", JSON.stringify([mid.EMAIL, skipped.EMAIL]));
      check(
        after.EMAIL.done === mid.EMAIL.done + 1 && after.EMAIL.total === mid.EMAIL.total - 2 && JSON.stringify(rest(after)) === JSON.stringify(q2),
        "Ma journée : mail envoyé +1 envoyé ; adresse invalide et report retirent de la file sans compter d'envoi",
        JSON.stringify({ mid: mid.EMAIL, after: after.EMAIL, q2 })
      );
      check(after.LINKEDIN.done === mid.LINKEDIN.done + 1 && after.LINKEDIN.total === mid.LINKEDIN.total && /\d+ invitations? · \d+ messages?/.test(after.LINKEDIN.text), "Ma journée : LinkedIn, invitation comptée et détaillée (invitations · messages)", JSON.stringify([mid.LINKEDIN, after.LINKEDIN]));
      const shown = Object.keys(LABELS).map((k) => {
        const s = after[k];
        return s.total === 0 ? /aucune action à traiter/i.test(s.text) : s.total === s.done ? new RegExp(`${s.done} ✓`).test(s.text) : new RegExp(`${s.done} / ${s.total}`).test(s.text);
      });
      check(shown.every(Boolean), "Ma journée : « X / Y », « X ✓ » quand la file est vide, « aucune action à traiter » sans rien", JSON.stringify(Object.keys(LABELS).map((k) => after[k].text)));
      await prisma.company.deleteMany({ where: { id: { in: [sent.c.id, bounced.c.id, later.c.id, invite.c.id, unrated.id] } } });
    }
    {
      // Historique : chaque action dit qui l'a faite (équipe, prospect, ou CRM automatique), dans le cockpit comme dans l'historique de la fiche.
      const h = await company("Historique Qui", { contacts: [{ name: "Hugo Qui", email: "hugo@historique-qui.test", isPrimary: true }] });
      const t = await task(h, "EMAIL", { cycleStage: "MAIL_1" });
      const at = (min) => new Date(Date.now() - min * 60_000);
      await prisma.interaction.createMany({
        data: [
          { companyId: h.id, type: "EMAIL", content: "Mail de la main", authorId: owner.id, authorName: owner.displayName, date: at(30) },
          { companyId: h.id, type: "EMAIL", content: "Mail automatique ancien", authorName: owner.displayName, date: at(20) },
          { companyId: h.id, type: "EMAIL", content: "Réponse du prospect", authorName: "Hugo Qui", date: at(10) },
          { companyId: h.id, type: "NOTE", subject: "LinkedIn", content: "Synchro sans auteur", date: at(5) },
        ],
      });
      const cockpit = await get(`/prospecter?canal=EMAIL&who=all&focus=${t.id}`);
      const whos = [...cockpit.matchAll(/data-testid="last-action-who"[^>]*>([^<]+)</g)].map((m) => m[1]);
      check(
        whos.length >= 4 && whos.includes(owner.displayName) && whos.includes("Hugo Qui (prospect)") && whos.includes("CRM (automatique)") && whos.filter((w) => w === owner.displayName).length >= 2,
        "Prospecter › Dernières actions : la personne de chaque action (équipe, même sans identifiant ; prospect ; CRM automatique)",
        JSON.stringify(whos)
      );
      const fiche = await get(`/companies/${h.id}`);
      check(!fiche.includes(`${owner.displayName} (prospect)`) && fiche.includes("Hugo Qui (prospect)"), "Historique de la fiche : un nom de l'équipe sans identifiant n'est jamais pris pour un prospect");
      const free = await prisma.calendarEntry.create({ data: { companyId: h.id, type: "OTHER", date: day(0), title: "Tâche sans responsable" } });
      await act("updateCalendarEntryStatus", free.id, "DONE");
      check((await prisma.calendarEntry.findUnique({ where: { id: free.id } })).ownerId === owner.id, "tâche sans responsable faite : elle est à celui qui l'a faite (historique : sa personne)");
      await prisma.company.delete({ where: { id: h.id } });
    }
    {
      // Fiche ou séance de cold call : appel noté alors que la prochaine étape d'appel de la cadence est prévue plus tard (erreur vue en production :
      // « Cette étape est prévue le … : le cycle ne s'avance pas »). L'appel est noté « hors cadence », la cadence garde ses dates.
      const oc = await company("Hors Cadence", { cycleStartedAt: day(-8), contacts: [{ name: "Hugo Cadence", phone: "06 94 00 00 01", isPrimary: true }] });
      const step = await task(oc, "CALL", { cycleStage: "COLD_CALL_4", date: workday(10) });
      const plannedBefore = (await planned(oc.id)).length;
      const r = await act("recordCompanyOutcome", oc.id, "CALL", "NO_ANSWER", form());
      const stepAfter = await prisma.calendarEntry.findUnique({ where: { id: step.id } });
      const done = await prisma.calendarEntry.findFirst({ where: { companyId: oc.id, type: "CALL", status: "DONE" } });
      check(
        r.ok && !r.error && stepAfter.status === "PLANNED" && ymd(stepAfter.date) === ymd(workday(10)) && done?.notes?.startsWith("Hors cadence") && done.outcome === "NO_ANSWER" && (await planned(oc.id)).length === plannedBefore,
        "fiche / séance : un appel noté avant la prochaine étape de la cadence est enregistré « hors cadence » (plus d'échec), la cadence garde ses dates",
        JSON.stringify([r.error, stepAfter?.status, done?.notes])
      );
      const hot = await act("recordCompanyOutcome", oc.id, "CALL", "INTERESTED", form({ next: "later" }));
      check(hot.ok && !hot.error && (await prisma.company.findUnique({ where: { id: oc.id } })).status === "ON_HOLD", "fiche / séance : « Intéressé » noté hors cadence s'applique (passage en attente)", JSON.stringify(hot.error));
      await prisma.company.delete({ where: { id: oc.id } });
    }
    {
      // Barre de stats d'appels : appels, discussions et réponses positives du jour, d'où qu'ils viennent (Prospecter, séance, fiche).
      const statsOn = async (path) => {
        const html = await get(path);
        const block = html.split('data-testid="call-stats-today"')[1] ?? "";
        const n = (k) => Number(block.match(new RegExp(`data-stat="${k}"[^>]*>(\\d+)<`))?.[1] ?? -1);
        return { calls: n("calls"), talks: n("talks"), positives: n("positives") };
      };
      const before = await statsOn("/prospecter?canal=CALL");
      const mk = async (name, phone) => {
        const c = await company(name, { contacts: [{ name: `${name} Contact`, phone, isPrimary: true }] });
        return { c, t: await task(c, "CALL") };
      };
      const a = await mk("Stats Sans Reponse", "06 93 00 00 01");
      const b = await mk("Stats Rappel", "06 93 00 00 02");
      const c = await mk("Stats Interesse", "06 93 00 00 03");
      const fiche = await company("Stats Fiche", { contacts: [{ name: "Fiona Fiche", phone: "06 93 00 00 04", isPrimary: true }] });
      await act("recordProspectOutcome", a.t.id, "NO_ANSWER", form());
      await act("recordProspectOutcome", b.t.id, "CALLBACK", form({ date: ymd(workday(2)), time: "10:00" }));
      await act("recordProspectOutcome", c.t.id, "INTERESTED", form({ next: "later" }));
      // Appel passé à la main, noté depuis la fiche (sans tâche prévue).
      await act("recordCompanyOutcome", fiche.id, "CALL", "NO_ANSWER", form());
      const after = await statsOn("/prospecter?canal=CALL");
      const cold = await statsOn("/prospecter/cold-call");
      const landing = await get("/prospecter");
      check(
        before.calls >= 0 && after.calls === before.calls + 4 && after.talks === before.talks + 2 && after.positives === before.positives + 1 && cold.calls === after.calls && landing.includes('data-testid="call-stats"'),
        "barre de stats : appels de Prospecter et de la fiche comptés, discussions (rappel, intéressé) et réponses positives (intéressé) ; aussi dans la séance de cold call et sur Prospecter",
        JSON.stringify({ before, after, cold })
      );
      await prisma.company.deleteMany({ where: { id: { in: [a.c.id, b.c.id, c.c.id, fiche.id] } } });
    }
    {
      // Séance de cold call : un secteur, des numéros au hasard, jamais deux fois le même dans la journée (ni un numéro déjà appelé aujourd'hui).
      const servedKey = `coldcall:${ymd(new Date())}`;
      await prisma.setting.deleteMany({ where: { key: servedKey } });
      const chooser = await get("/prospecter");
      check(chooser.includes('href="/prospecter/cold-call"') && chooser.includes("Séance de cold call"), "Prospecter : bouton « Séance de cold call » sous les Tiers");
      const SECTOR = "Animaux";
      const a = await company("Cold Animalerie", { sector: SECTOR, contacts: [{ name: "Ana Cold", phone: "06 91 00 00 01", phone2: "+33 1 91 00 00 02", isPrimary: true, isDecisionMaker: true }, { name: "Standard", phone: "01 91 00 00 02" }] });
      const b = await company("Cold Croquettes", { sector: SECTOR, contacts: [{ name: "Ben Cold", phone: "06 91 00 00 03", isPrimary: true }] });
      const called = await company("Cold Deja Appelee", { sector: SECTOR, contacts: [{ name: "Cid Cold", phone: "06 91 00 00 04", isPrimary: true }] });
      await prisma.interaction.create({ data: { companyId: called.id, contactId: called.contacts[0].id, type: "CALL", content: "Appel du matin", authorId: owner.id, authorName: owner.displayName } });
      // Toute l'équipe et toutes les fiches jamais passées en call de démo : celle de Vianney, une non classée ; pas une ancienne démo, ni une perdue.
      const vianneyUser = await prisma.user.findUniqueOrThrow({ where: { name: "vianney" } });
      const ofVianney = await company("Cold Vianney", { sector: SECTOR, assignedToId: vianneyUser.id, contacts: [{ name: "Vic Cold", phone: "06 91 00 00 07", isPrimary: true }] });
      const unrated = await company("Cold Non Classee", { sector: SECTOR, relevance: null, contacts: [{ name: "Uma Cold", phone: "06 91 00 00 08", isPrimary: true }] });
      const hadDemo = await company("Cold Deja Demo", { sector: SECTOR, status: "ON_HOLD", contacts: [{ name: "Dan Cold", phone: "06 91 00 00 05", isPrimary: true }] });
      await prisma.statusChange.create({ data: { companyId: hadDemo.id, status: "DEMO_SCHEDULED", createdAt: day(-10) } });
      const lostCo = await company("Cold Perdue", { sector: SECTOR, status: "LOST", contacts: [{ name: "Lou Cold", phone: "06 91 00 00 06", isPrimary: true }] });
      const lowCo = await company("Cold Peu", { sector: SECTOR, relevance: "LOW", contacts: [{ name: "Leo Cold", phone: "06 91 00 00 09", isPrimary: true }] });
      const pausedCo = await company("Cold Pause", { sector: SECTOR, snoozedUntil: day(14), contacts: [{ name: "Pia Cold", phone: "06 91 00 00 10", isPrimary: true }] });
      const sectors = await get("/prospecter/cold-call");
      const row = sectors.slice(sectors.indexOf(`data-testid="cold-launch-${SECTOR}"`), sectors.indexOf(`data-testid="cold-launch-${SECTOR}"`) + 1500).replace(/<[^>]+>/g, " ");
      const free = Number(row.match(/(\d+) numéros?\s+Lancer la session/)?.[1] ?? 0);
      check(sectors.includes(`data-testid="cold-launch-${SECTOR}"`) && free >= 5, "Séance de cold call : chaque secteur avec ses numéros libres et « Lancer la session »", row.replace(/\s+/g, " ").slice(0, 120));
      const picks = [];
      const tels = [];
      const pickedContacts = [];
      for (let i = 0; i < free + 3; i++) {
        const r = await act("nextColdCall", SECTOR);
        const q = new URLSearchParams((r.result?.url ?? "").split("?")[1] ?? "");
        if (q.get("fin")) break;
        picks.push(q.get("num"));
        tels.push(r.result.tel);
        pickedContacts.push(q.get("contact"));
      }
      const pickedCompanies = (await prisma.contact.findMany({ where: { id: { in: pickedContacts } }, select: { companyId: true } })).map((c) => c.companyId);
      const again = await act("nextColdCall", SECTOR);
      check(
        new Set(picks).size === picks.length &&
          new Set(pickedCompanies).size === pickedCompanies.length &&
          ["0691000003", "0691000007", "0691000008"].every((n) => picks.includes(n)) &&
          ["0691000001", "0191000002"].filter((n) => picks.includes(n)).length === 1 &&
          !["0691000004", "0691000005", "0691000006", "0691000009", "0691000010"].some((n) => picks.includes(n)) &&
          (again.result?.url ?? "").includes("fin=1") && again.result?.tel === null && tels.every((t) => /^(\+33|0)\d{9}$/.test(t)),
        "Séance de cold call : toute l'équipe (fiches de Vianney, non classées), jamais une fiche déjà passée en démo, perdue, « Peu » ou en pause ; une entreprise une seule fois par jour (un seul de ses numéros), composé dès le tirage, puis « plus aucun numéro »",
        JSON.stringify({ picks, tels, again: again.result })
      );
      const first = await act("nextColdCall", "");
      const view = picks.length ? await get(`/prospecter/cold-call?secteur=${encodeURIComponent(SECTOR)}&contact=${a.contacts[0].id}&num=0691000001`) : "";
      check(view.includes('data-testid="cold-call"') && view.includes('href="tel:0691000001"') && view.includes("Pas de réponse") && view.includes("Historique") && (first.result?.url ?? "").startsWith("/prospecter/cold-call?secteur=tous") && view.includes("Client suivant"), "Séance de cold call : la fiche, le numéro à appeler, les résultats d'appel et l'historique");
      await prisma.company.deleteMany({ where: { id: { in: [a.id, b.id, called.id, ofVianney.id, unrated.id, hadDemo.id, lostCo.id, lowCo.id, pausedCo.id] } } });
      await prisma.setting.deleteMany({ where: { key: servedKey } });
    }

    // Pas de numéro : le schéma part sur LinkedIn et le mail (appels sautés)
    const mailOnly = await company("Cycle Sans Numero", { status: "TO_CONTACT", sector: "ZZ Cycle", contacts: [{ name: "Mia Mail", email: "mia@cycle.test", isPrimary: true }] });
    const s1 = await act("recordCycleOutcome", mailOnly.id, "INVITE_SENT");
    const mo = await planned(mailOnly.id);
    check(s1.ok && mo.map((e) => e.cycleStage).sort().join() === "LINKEDIN_2,MAIL_1" && !mo.some((e) => e.type === "CALL"), "sans numéro : LinkedIn et mails seulement (appels sautés)", JSON.stringify([s1.error, mo.map((e) => e.cycleStage)]));
    check(!(await act("recordCycleOutcome", mailOnly.id, "NO_ANSWER")).ok, "résultat d'appel refusé sur une étape de mail");

    // Les Sales (profils restreints) arrivent sur les Listes
    const alexis = await sessionCookie("alexis");
    const home = await fetch(`${BASE}/`, { headers: { cookie: alexis }, redirect: "manual" });
    check(home.status >= 300 && home.status < 400 && (home.headers.get("location") ?? "").includes("/listes"), "profil Sales : la page d'accueil est la page des Listes", String(home.status));
    const admin = await fetch(`${BASE}/`, { headers: { cookie }, redirect: "manual" });
    check(admin.status === 200, "admin : garde « Suivi »", String(admin.status));
    await prisma.company.deleteMany({ where: { id: { in: [c.id, mailOnly.id] } } });
  }

  console.log("Doublons : fusion automatique seulement quand deux critères concordent");
  {
    const a = await company("Doublon Sûr", { siren: "123 456 789", website: "https://www.doublon-sur.fr", status: "DEMO_SCHEDULED", contacts: [{ name: "Alice Garde", email: "alice@doublon-sur.fr", isPrimary: true }] });
    const b = await company("DOUBLON SÛR", { siren: "123456789", website: "doublon-sur.fr/boutique", status: "TO_CONTACT", contacts: [{ name: "Bruno Repris", phone: "06 00 00 00 01", isPrimary: true }] });
    const bTask = await task(b, "CALL");
    const c = await company("Marque Une", { siren: "987654321", website: "https://marque-une.fr" });
    const d = await company("Marque Deux", { siren: "987654321", website: "https://marque-deux.fr" });
    const e = await company("Boutique Insta", { website: "https://www.instagram.com/boutique" });
    const f = await company("Boutique Insta", { website: "https://instagram.com/boutique" });
    const sv = cookie;
    cookie = await sessionCookie("alexis");
    check(!(await act("autoMergeDuplicates")).ok, "profil restreint : pas de fusion");
    cookie = sv;
    const r = await act("autoMergeDuplicates");
    check(r.ok && r.result.removed >= 1, "fusion lancée", JSON.stringify(r).slice(0, 300));
    const exists = async (x) => !!(await prisma.company.findUnique({ where: { id: x.id } }));
    check((await exists(a)) && !(await exists(b)), "même SIREN + même nom : fusionnées, la fiche la plus avancée (démo) est gardée");
    const kept = await prisma.company.findUnique({ where: { id: a.id }, include: { contacts: true } });
    check(kept.contacts.some((k) => k.name === "Bruno Repris") && (await prisma.calendarEntry.findUnique({ where: { id: bTask.id } })).companyId === a.id, "contacts et tâches de l'autre fiche repris");
    check((await prisma.interaction.count({ where: { companyId: a.id, subject: "Fusion automatique" } })) === 1, "note « Fusion automatique » sur la fiche gardée");
    check((await exists(c)) && (await exists(d)), "même SIREN seul (deux marques) : pas fusionnées");
    check((await exists(e)) && (await exists(f)), "même nom + lien de réseau social : pas fusionnées");
  }

  console.log("Droits vérifiés côté serveur, corbeille, connexion");
  {
    const saved = cookie;
    const c = await company("Corbeille", { contacts: [{ name: "Jean Corbeille", phone: "06 55 44 33 22", isPrimary: true }] });
    await prisma.interaction.create({ data: { companyId: c.id, type: "NOTE", content: "note à garder" } });
    const theirs = await task(c, "CALL");

    cookie = await sessionCookie("alexis");
    check(!(await act("bulkDelete", { ids: [c.id] })).ok && !(await act("deleteCompany", c.id)).ok, "profil restreint : suppression de fiches refusée par le serveur");
    check(!(await act("updateCalendarEntryStatus", theirs.id, "DONE")).ok, "profil restreint : pas de modification de la tâche d'un autre");
    cookie = saved;

    const del = await act("deleteCompany", c.id);
    const trashId = new URLSearchParams((del.redirect ?? "").split("?")[1] ?? "").get("supprime");
    check(del.ok && !!trashId && !(await prisma.company.findUnique({ where: { id: c.id } })), "suppression : la fiche part à la corbeille, la liste propose « Annuler »", JSON.stringify(del));
    const back = await act("restoreDeletedCompany", trashId);
    const restored = await prisma.company.findUnique({ where: { id: c.id }, include: { contacts: true, interactions: true, calendarEntries: true } });
    check(back.ok && restored?.contacts.length === 1 && restored.interactions.length === 1 && restored.calendarEntries.length === 1 && !(await prisma.deletedCompany.findUnique({ where: { id: trashId } })), "restauration : même fiche, contacts, historique et tâches", JSON.stringify(back));

    const bad = (pwd) => act("login", form({ name: "vianney", password: pwd }));
    for (let i = 0; i < 4; i++) await bad("mauvais");
    const fifth = await bad("mauvais");
    const goodWhileLocked = await bad("test1234");
    check(/bloqu/.test(decodeURIComponent(fifth.redirect ?? "")) && /essais/.test(decodeURIComponent(goodWhileLocked.redirect ?? "")), "connexion : bloquée 15 min après 5 échecs, même avec le bon mot de passe", JSON.stringify([fifth.redirect, goodWhileLocked.redirect]));
    await prisma.user.update({ where: { name: "vianney" }, data: { failedLogins: 0, lockedUntil: null } });
    const ok = await bad("test1234");
    check(ok.redirect === "/", "connexion : bon mot de passe accepté une fois le blocage levé", JSON.stringify(ok));

    const cron = await fetch(`${BASE}/api/cron/backup`, { redirect: "manual" });
    check(cron.status === 503 || cron.status === 401, `tâche planifiée sans secret : refusée (${cron.status}), jamais renvoyée vers la connexion`);
  }

  console.log("Données : source du lead, auteurs, note reliée à sa tâche");
  {
    const created = await act("createCompany", form({ name: `${PREFIX}Source Manuelle`, source: "REFERRAL" }));
    const manual = await prisma.company.findFirst({ where: { name: `${PREFIX}Source Manuelle` }, include: { statusChanges: true } });
    check(created.ok && manual?.source === "REFERRAL" && manual.statusChanges[0]?.userId === owner.id, "création : source choisie enregistrée, statut initial signé par son auteur", JSON.stringify(created));
    const c = await company("Auteurs");
    await act("createNote", c.id, form({ content: "note signée" }));
    const note = await prisma.interaction.findFirst({ where: { companyId: c.id, content: "note signée" } });
    check(note?.authorId === owner.id, "note : reliée à la personne qui l'a écrite (pas seulement son nom)");
    await act("updateCompanyStatus", c.id, "DEMO_SCHEDULED");
    const change = await prisma.statusChange.findFirst({ where: { companyId: c.id, status: "DEMO_SCHEDULED" } });
    check(change?.userId === owner.id, "changement de statut : on sait qui l'a fait");
    const t = await task(c, "CALL");
    await act("recordProspectOutcome", t.id, "VOICEMAIL", form({}));
    const fromTask = await prisma.interaction.findFirst({ where: { companyId: c.id, calendarEntryId: t.id } });
    check(!!fromTask && fromTask.authorId === owner.id, "résultat d'un appel : l'entrée d'historique est reliée à sa tâche et à son auteur");
  }

  console.log("Automatisations, deals qui stagnent, congés, rapports");
  {
    const waitFor = async (fn, ms = 8000) => {
      for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 250))) {
        const v = await fn();
        if (v) return v;
      }
      return null;
    };
    // Règle : quand le statut passe à « Proposition à envoyer », tâche mail à J+1 pour le responsable.
    await prisma.rule.deleteMany({});
    const made = await act("createRule", form({ name: "Proposition après démo", when: "STATUS_CHANGED|TESTING", action: "CREATE_TASK", type: "EMAIL", days: "1", owner: "owner", notes: "Envoyer la proposition" }));
    check(made.ok, "automatisation créée", JSON.stringify(made));
    const c = await company("Regles", { status: "DEMO_SCHEDULED" });
    await act("updateCompanyStatus", c.id, "TESTING");
    const created = await waitFor(() => prisma.calendarEntry.findFirst({ where: { companyId: c.id, notes: "Envoyer la proposition", status: "PLANNED" } }));
    const trace = await waitFor(() => prisma.interaction.findFirst({ where: { companyId: c.id, subject: "Automatisation" } }));
    check(!!created && created.type === "EMAIL" && created.ownerId === owner.id && sameDay(created.date, workday(1)) && !!trace, "règle : la tâche se crée seule à J+1 ouvré, avec une note « 🤖 » sur la fiche", JSON.stringify(created));
    // Deux règles qui se renvoient la balle : l'enchaînement s'arrête (deux niveaux au plus).
    await act("createRule", form({ name: "Ping", when: "STATUS_CHANGED|PILOT_2", action: "SET_STATUS", status: "DEPLOYMENT" }));
    await act("createRule", form({ name: "Pong", when: "STATUS_CHANGED|DEPLOYMENT", action: "SET_STATUS", status: "PILOT_2" }));
    await act("updateCompanyStatus", c.id, "PILOT_2");
    await new Promise((r) => setTimeout(r, 2500));
    const runs = await prisma.rule.findMany({ where: { name: { in: ["Ping", "Pong"] } } });
    check(runs.reduce((n, r) => n + r.runs, 0) <= 2, "règles en boucle : l'enchaînement s'arrête tout seul", JSON.stringify(runs.map((r) => [r.name, r.runs])));
    await act("createRule", form({ name: "Signature", when: "TASK_DONE|DEMO", action: "NOTIFY", text: "démo faite" }));
    const demo = await task(c, "DEMO");
    await act("updateCalendarEntryStatus", demo.id, "DONE");
    const msg = await waitFor(() => prisma.message.findFirst({ where: { conv: "team", text: { contains: "démo faite" } } }));
    check(!!msg && msg.fromId === null, "règle « prévenir l'équipe » : message de l'Automatisation dans le fil Équipe");
    await prisma.rule.deleteMany({});

    // Deal sans activité depuis plus de 7 jours ouvrés et sans tâche : alerte.
    const stale = await company("Stagne", { status: "DEMO_SCHEDULED", contacts: [{ name: "Zoé Stagne", phone: "06 10 10 10 10", isPrimary: true }] });
    await prisma.statusChange.create({ data: { companyId: stale.id, status: "DEMO_SCHEDULED", createdAt: day(-20) } });
    // En test (étape flottante) : 14 jours ouvrés avant l'alerte de stagnation, et « à trancher » après 21 jours.
    const trialRecent = await company("EssaiRecent", { status: "TESTING", contacts: [{ name: "Max Essai", phone: "06 20 20 20 20", isPrimary: true }] });
    await prisma.statusChange.create({ data: { companyId: trialRecent.id, status: "TESTING", createdAt: day(-10) } });
    const trialLong = await company("EssaiLong", { status: "TESTING", contacts: [{ name: "Eve Essai", phone: "06 30 30 30 30", isPrimary: true }] });
    // 30 jours pleins, quelle que soit l'heure du test (une date à 9 h, lue avant 9 h, n'en ferait que 29).
    await prisma.statusChange.create({ data: { companyId: trialLong.id, status: "TESTING", createdAt: new Date(Date.now() - 30 * 86_400_000 - 60_000) } });
    const notes = await fetch(`${BASE}/api/notifications`, { headers: { cookie } }).then((r) => r.json());
    check(notes.some((n) => n.kind === "stale" && n.href?.includes(stale.id) && n.title.includes("7 jours ouvrés")), "deal qui stagne : alerte dans les notifications");
    check(!notes.some((n) => n.href?.includes(trialRecent.id)), "en test depuis 10 jours : pas d'alerte (14 jours ouvrés avant la stagnation)");
    check(notes.some((n) => n.href?.includes(trialLong.id) && n.title.includes("en test depuis")), "en test depuis plus de 21 jours : alerte « à trancher »");
    const follow = await fetch(`${BASE}/suivre?vue=etapes`, { headers: { cookie } }).then((r) => r.text());
    const followText = follow.replace(/<!-- -->/g, "");
    check(/À trancher : en test depuis 30 jours/.test(followText), "Clients : « à trancher » et « en test depuis N jours » sur l'étape En test", followText.match(/EssaiLong[\s\S]{0,4000}?alert\\?"?:(\{[^}]*\}|null)/)?.[1] ?? "alerte introuvable");

    // Congé : les tâches de prospection prévues pendant l'absence passent au retour.
    const leaveCo = await company("Conge");
    const during = await task(leaveCo, "CALL", { date: workday(1) });
    const from = ymd(workday(1));
    const leave = await act("createLeave", form({ userId: owner.id, start: from, end: from }));
    const moved = await prisma.calendarEntry.findUnique({ where: { id: during.id } });
    check(leave.ok && moved.date > workday(1) && sameDay(moved.date, workday(2)), "congé : la tâche prévue ce jour-là passe au premier jour ouvré du retour", JSON.stringify([leave, moved?.date]));
    await prisma.leave.deleteMany({ where: { userId: owner.id } });

    // Rapports par mail : contenu HTML.
    // Rapport du lundi : un seul mail d'équipe depuis le Gmail de l'administrateur, bilan chiffré, objectifs, points à améliorer, vidéos.
    const ownerMail = owner.email ?? "balthazar@example.test";
    await prisma.user.update({ where: { id: owner.id }, data: { email: ownerMail } });
    const now = new Date();
    const reviewedWed = new Date(now.getDay() === 0 || now.getDay() === 6 ? now : now.getTime() - 7 * 864e5);
    reviewedWed.setDate(reviewedWed.getDate() - ((reviewedWed.getDay() + 6) % 7) + 2);
    reviewedWed.setHours(12, 0, 0, 0);
    const demoWon = await company("Rapport Demo Gagnee");
    await prisma.statusChange.create({ data: { companyId: demoWon.id, status: "DEMO_SCHEDULED", userId: owner.id, createdAt: reviewedWed } });
    await prisma.calendarEntry.create({ data: { type: "CALL", status: "DONE", outcome: "NO_ANSWER", ownerId: owner.id, companyId: demoWon.id, date: reviewedWed, completedAt: reviewedWed } });
    await prisma.setting.deleteMany({ where: { key: { in: ["weekly-report-sender", "weekly-report-to"] } } });
    const monday = await act("buildMondayReport");
    const html = monday.result?.report.html ?? "";
    check(
      monday.ok && monday.result.senderId === owner.id && monday.result.to.includes(ownerMail) && html.includes("Bilan de la semaine") && html.includes("Rapport Demo Gagnee") && html.includes("À améliorer") && html.includes("Objectifs du") && html.includes("Vidéos pour progresser") && /youtube\.com\/watch\?v=[\w-]{11}/.test(html),
      "rapport du lundi : depuis le Gmail de l'administrateur, bilan chiffré (démos obtenues), points à améliorer, objectifs, vidéos YouTube",
      JSON.stringify({ ok: monday.ok, sender: monday.result?.senderId, to: monday.result?.to, error: monday.error }),
    );
    await act("saveMondayReport", form({ sender: owner.id, to: [owner.id] }));
    const sentBefore = await fetch("http://localhost:54330/__control/sent").then((r) => r.json());
    const sendReport = await act("sendMondayReport");
    const sentAfter = await fetch("http://localhost:54330/__control/sent").then((r) => r.json());
    const reportMail = sentAfter.slice(sentBefore.length).find((m) => m.decoded.headers.subject?.startsWith("Bilan prospection"));
    check(sendReport.ok && sendReport.result.via === "gmail" && JSON.stringify(sendReport.result.to) === JSON.stringify([ownerMail]) && reportMail?.decoded.headers.to === ownerMail, "rapport du lundi : envoyé depuis Gmail aux seuls destinataires choisis", JSON.stringify({ r: sendReport.result, to: reportMail?.decoded.headers.to }));
    const preview = await fetch(`${BASE}/gestion/rapport`, { headers: { cookie } });
    const previewHtml = await preview.text();
    check(preview.status === 200 && previewHtml.includes(`<b>À :</b> ${ownerMail}`) && previewHtml.includes("Bilan prospection"), "rapport du lundi : aperçu dans Gestion (expéditeur, destinataires, objet)", String(preview.status));
    await prisma.setting.deleteMany({ where: { key: { in: ["weekly-report-sender", "weekly-report-to"] } } });
    const digest = await act("buildDailyDigest", { id: owner.id, displayName: owner.displayName });
    check(digest.ok && (digest.result === null || digest.result.html.includes("Ta journée")), "récap du matin : construit (ou rien à signaler)");
  }

  console.log("Agenda : durée, redimensionnement, création avec durée");
  {
    const c = await company("Agenda Duree");
    const demo = await act("quickAddEntry", form({ type: "DEMO", companyId: c.id, date: ymd(workday(1)), time: "10:00", duration: "90" }));
    const created = await prisma.calendarEntry.findUnique({ where: { id: demo.result.id } });
    check(demo.ok && created.durationMin === 90, "création depuis l'agenda : la durée balayée est enregistrée (1 h 30)", JSON.stringify(demo));
    const resized = await act("resizeEntry", demo.result.id, 45);
    check(resized.ok && (await prisma.calendarEntry.findUnique({ where: { id: demo.result.id } })).durationMin === 45, "bord bas tiré : nouvelle durée enregistrée");
    check(!(await act("resizeEntry", demo.result.id, 5)).ok, "durée trop courte refusée");
    const week = await fetch(`${BASE}/calendar?view=week&date=${ymd(workday(1))}&who=all`, { headers: { cookie } }).then((r) => r.text());
    check(week.includes("10:00–10:45") || week.includes("10:00 – 10:45") || week.includes("10:00&#x2013;10:45"), "agenda : l'événement s'affiche avec sa vraie durée");
  }

  console.log("Profil restreint : pas de génération de file");
  {
    const saved = cookie;
    cookie = await sessionCookie("alexis");
    const r = await act("fillProspectQueue", "CALL", 5);
    check(!r.ok, "remplissage refusé au profil restreint");
    cookie = saved;
  }

  console.log("Organisation des journées : 8 h max, mix des canaux, indisponibilités, tâches à plusieurs");
  {
    await prisma.user.deleteMany({ where: { name: "flowplanner" } });
    const planner = await prisma.user.create({ data: { name: "flowplanner", displayName: "Flow Planner", passwordHash: "x", role: "ADMIN" } });
    const saved = cookie;
    cookie = await sessionCookie("flowplanner");

    // Réglages ramenés aux règles : 8 h au plus, mix à 100 %, pas après 19 h.
    await act("saveDayCapacity", form({ hours: "12", mixCALL: "50", mixEMAIL: "50", mixLINKEDIN: "50", dayStart: "09:00", dayEnd: "21:00", auto: "on" }));
    const capRow = JSON.parse((await prisma.setting.findUnique({ where: { key: `capacity:${planner.id}` } })).value);
    check(capRow.hours === 8 && capRow.mix.CALL + capRow.mix.EMAIL + capRow.mix.LINKEDIN === 100 && capRow.dayEnd === "19:00", "réglages : 8 h au plus, mix ramené à 100 %, fin de journée à 19 h au plus tard", JSON.stringify(capRow));
    await act("saveDayCapacity", form({ hours: "8", mixCALL: "60", mixEMAIL: "20", mixLINKEDIN: "20", dayStart: "09:00", dayEnd: "18:00", auto: "on" }));

    // Tâche à plusieurs : créée avec « Avec aussi », visible dans l'agenda de la personne ajoutée.
    const c = await company("Equipe Demo");
    const today = ymd(day(0));
    const meet = await act("quickAddEntry", form({ type: "DEMO", companyId: c.id, date: today, time: "10:00", duration: "60", ownerId: owner.id, participantIds: `${planner.id},${owner.id}` }));
    const withPeople = await prisma.calendarEntry.findUnique({ where: { id: meet.result.id }, include: { participants: true } });
    check(meet.ok && withPeople.participants.length === 1 && withPeople.participants[0].id === planner.id, "tâche à plusieurs : la personne ajoutée est enregistrée (le responsable n'est pas compté deux fois)", JSON.stringify(meet));
    const agenda = await fetch(`${BASE}/calendar?view=week&date=${today}&who=${planner.id}`, { headers: { cookie } }).then((r) => r.text());
    check(agenda.includes(`${PREFIX}Equipe Demo`), "tâche à plusieurs : elle apparaît dans l'agenda de la personne ajoutée");
    const edited = await act("updateAgendaEntry", meet.result.id, form({ date: today, time: "10:00", type: "DEMO", ownerId: owner.id, participantIds: "" }));
    check(edited.ok && (await prisma.calendarEntry.findUnique({ where: { id: meet.result.id }, include: { participants: true } })).participants.length === 0, "tâche à plusieurs : on peut retirer les personnes ajoutées");
    await act("updateAgendaEntry", meet.result.id, form({ date: today, time: "10:00", type: "DEMO", ownerId: owner.id, participantIds: planner.id }));

    // Plage horaire indisponible : ne déplace rien, mais réduit le temps de prospection.
    const partial = await act("createLeave", form({ userId: planner.id, start: today, end: today, fromTime: "16:00", toTime: "17:00", note: "Médecin" }));
    check(partial.ok && partial.result.moved === 0, "indisponibilité à l'heure : aucune tâche déplacée", JSON.stringify(partial));

    if (weekend(day(0))) {
      ok("journée préparée : pas testée le week-end");
    } else {
      // Sa propre démo de 14 h à 16 h, la démo où il est invité (10 h – 11 h), l'indisponibilité (16 h – 17 h) et la pause de midi :
      // 9 h – 18 h = 540 min − 60 − 120 − 60 − 60 = 240 min de prospection, réparties 60/20/20 (appel 5 min, mail et LinkedIn 1 min).
      await prisma.calendarEntry.create({ data: { companyId: c.id, ownerId: planner.id, type: "DEMO", date: day(0, 14), durationMin: 120 } });
      await prisma.company.createMany({
        data: Array.from({ length: 40 }, (_, i) => ({ name: `${PREFIX}Plan ${i}`, status: "TO_CALL", relevance: "VERY", revenue: 5_000_000, assignedToId: planner.id })),
      });
      const mine = await prisma.company.findMany({ where: { name: { startsWith: `${PREFIX}Plan ` } } });
      await prisma.contact.createMany({ data: mine.map((m, i) => ({ companyId: m.id, name: `Paul Plan${i}`, phone: `06 20 30 ${String(i).padStart(2, "0")} 00`, email: `paul.plan${i}@plan${i}.fr`, isPrimary: true, isDecisionMaker: true })) });
      // L'enregistrement des réglages a déjà préparé la journée : on repart d'une journée vide pour mesurer.
      await prisma.calendarEntry.deleteMany({ where: { ownerId: planner.id, type: { in: ["CALL", "EMAIL", "LINKEDIN", "FOLLOW_UP"] } } });
      await prisma.dayPlan.deleteMany({ where: { userId: planner.id } });
      await fetch(`${BASE}/today`, { headers: { cookie } }).then((r) => r.text());
      const plan = (await prisma.dayPlan.findUnique({ where: { userId_day: { userId: planner.id, day: today } } }))?.data;
      check(plan?.minutes === 240, "journée préparée : temps de prospection = temps libre hors démos (y compris en invité), indisponibilité et pause de midi", JSON.stringify(plan));
      check(plan?.added.CALL === 28, "mix 60 % cold call : 144 min d'appels = 28 appels", JSON.stringify(plan?.added));
      const minutes = plan ? (plan.due.CALL + plan.added.CALL) * 5 + plan.due.EMAIL + plan.added.EMAIL + plan.due.LINKEDIN + plan.added.LINKEDIN : Infinity;
      check(minutes <= 240 && plan.added.EMAIL <= 48 && plan.added.LINKEDIN <= 48, "journée préparée : jamais plus que le temps disponible (mails et LinkedIn à 20 % chacun au plus)", JSON.stringify(plan));
      const calls = await prisma.calendarEntry.findMany({ where: { ownerId: planner.id, type: "CALL", status: "PLANNED" }, include: { company: true } });
      check(calls.length === 28 && calls.every((e) => e.company.relevance === "VERY" || e.company.relevance === "EXTREMELY"), "nouveaux prospects : les plus pertinents d'abord");
    }

    // Journée non travaillée chaque semaine : les tâches de prospection de ce jour-là passent au jour travaillé suivant, semaine après semaine.
    const weekly = await company("Hebdo");
    const d1 = workday(1);
    const d1next = new Date(d1);
    d1next.setDate(d1next.getDate() + 7);
    const t3 = await prisma.calendarEntry.create({ data: { companyId: weekly.id, ownerId: planner.id, type: "CALL", date: d1 } });
    const t2 = await prisma.calendarEntry.create({ data: { companyId: weekly.id, ownerId: planner.id, type: "EMAIL", date: d1next } });
    const w = await act("createLeave", form({ userId: planner.id, start: ymd(d1), weekly: "on", note: "Temps partiel" }));
    const [m1, m2] = await Promise.all([t3, t2].map((t) => prisma.calendarEntry.findUnique({ where: { id: t.id } })));
    const leaveRow = await prisma.leave.findFirst({ where: { userId: planner.id, weekly: true } });
    check(w.ok && leaveRow?.end === "9999-12-31" && !sameDay(m1.date, d1) && !sameDay(m2.date, d1next) && !weekend(new Date(m1.date)) && !weekend(new Date(m2.date)), "jour non travaillé chaque semaine : les tâches de ce jour-là (cette semaine et la suivante) passent au jour travaillé suivant", JSON.stringify([w, m1.date, m2.date]));
    const off = await fetch(`${BASE}/today?date=${ymd(d1next)}`, { headers: { cookie } }).then((r) => r.text());
    check(off.includes("Jour non travaillé"), "jour non travaillé : « Aujourd'hui » l'indique au lieu de proposer des tâches");

    // Toute l'équipe : une indisponibilité pour chacun.
    const users = await prisma.user.count();
    const before = await prisma.leave.count();
    const all = await act("createLeave", form({ userId: "all", start: ymd(workday(30)), fromTime: "09:00", toTime: "10:00", note: "Séminaire" }));
    check(all.ok && (await prisma.leave.count()) - before === users, "indisponibilité pour toute l'équipe : posée pour chacun");
    await prisma.leave.deleteMany({ where: { note: "Séminaire" } });
    check(!(await act("createLeave", form({ userId: planner.id, start: today, fromTime: "15:00" }))).ok, "indisponibilité : une heure de début sans heure de fin est refusée");

    cookie = saved;
    await prisma.calendarEntry.deleteMany({ where: { ownerId: planner.id } });
    await prisma.user.delete({ where: { id: planner.id } });
  }

  console.log("Plafond de la journée : un gros arriéré est ramené à 8 h, le reste étalé sur les jours suivants");
  {
    await prisma.user.deleteMany({ where: { name: "flowbacklog" } });
    const u = await prisma.user.create({ data: { name: "flowbacklog", displayName: "Flow Backlog", passwordHash: "x", role: "ADMIN" } });
    const saved = cookie;
    cookie = await sessionCookie("flowbacklog");
    const c = await company("Arriere");
    // 300 appels en retard (≈ 25 h) et une journée préparée avant le plafond (ancienne version).
    await prisma.calendarEntry.createMany({ data: Array.from({ length: 300 }, (_, i) => ({ companyId: c.id, ownerId: u.id, type: "CALL", date: day(-1 - (i % 5)) })) });
    const today = ymd(day(0));
    await prisma.dayPlan.create({ data: { userId: u.id, day: today, data: { day: today, due: { CALL: 300, EMAIL: 0, LINKEDIN: 0 }, added: { CALL: 0, EMAIL: 0, LINKEDIN: 0 }, freeRatio: 1, busyMinutes: 0, at: new Date().toISOString() } } });
    if (weekend(day(0))) {
      ok("plafond : pas testé le week-end");
    } else {
      await fetch(`${BASE}/today`, { headers: { cookie } }).then((r) => r.text());
      const dueToday = await prisma.calendarEntry.count({ where: { ownerId: u.id, status: "PLANNED", date: { lte: day(0, 23, 59) } } });
      // 8 h, dont 60 % d'appels de 5 min : 57 appels au plus.
      check(dueToday === 57, "journée déjà préparée : plafond appliqué au passage suivant (57 appels = 60 % de 8 h)", String(dueToday));
      const all = await prisma.calendarEntry.findMany({ where: { ownerId: u.id, status: "PLANNED" }, select: { date: true } });
      // Les jours suivants (les 57 gardées aujourd'hui gardent leur date de retard d'origine).
      const perDay = new Map();
      for (const e of all.filter((e) => e.date > day(0, 23, 59))) perDay.set(ymd(e.date), (perDay.get(ymd(e.date)) ?? 0) + 1);
      check(all.length === 300, "aucune tâche perdue : toutes reportées", String(all.length));
      check([...perDay.values()].every((n) => n <= 57) && ![...perDay.keys()].some((k) => weekend(new Date(`${k}T12:00`))), "reports : jamais plus de 8 h par jour, jamais le week-end", JSON.stringify([...perDay]));
      const r = await act("saveDayCapacity", form({ hours: "20", mixCALL: "60", mixEMAIL: "20", mixLINKEDIN: "20", dayStart: "09:00", dayEnd: "18:00", auto: "on" }));
      check(r.ok && r.result.text.includes("limité à 8 h") && r.result.text.includes("Aujourd'hui recalculé"), "enregistrement : confirmation affichée, 20 h ramenées à 8 h, journée recalculée", JSON.stringify(r));
      const r2 = await act("saveDayCapacity", form({ hours: "4", mixCALL: "60", mixEMAIL: "20", mixLINKEDIN: "20", dayStart: "09:00", dayEnd: "18:00", auto: "on" }));
      const after = await prisma.calendarEntry.count({ where: { ownerId: u.id, type: "CALL", status: "PLANNED", date: { lte: day(0, 23, 59) } } });
      check(r2.ok && after === 28 && r2.result.text.includes("reportée"), "passage à 4 h : la journée est recalculée tout de suite (28 appels)", `${after} ${JSON.stringify(r2)}`);
    }
    cookie = saved;
    await prisma.calendarEntry.deleteMany({ where: { ownerId: u.id } });
    await prisma.user.delete({ where: { id: u.id } });
  }

  console.log("Tâches en retard : reprogrammées à aujourd'hui (prochaine action, pipeline), pas les rendez-vous");
  {
    // Un numéro et une adresse : ni l'appel ni le mail ne sont impossibles sur leur canal.
    const c = await company("Retard", { contacts: [{ name: "Jean Retard", phone: "06 11 22 33 44", email: "jean@retard.test", isPrimary: true, isDecisionMaker: true }] });
    const late = await task(c, "CALL", { date: new Date(day(-3, 14, 30).getTime() + 7) });
    const lateMail = await task(c, "EMAIL", { date: day(-10) });
    const pastDemo = await task(c, "DEMO", { date: day(-2, 10) });
    await prisma.setting.deleteMany({ where: { key: "rollover:lastRun" } });
    await fetch(`${BASE}/companies`, { headers: { cookie } }).then((r) => r.text());
    const [l, m, d] = await Promise.all([late, lateMail, pastDemo].map((t) => prisma.calendarEntry.findUnique({ where: { id: t.id } })));
    const target = workday(0);
    check(sameDay(l.date, target) && l.date.getHours() === 14 && l.date.getMinutes() === 30 && l.date.getMilliseconds() === 7, "appel en retard : ramené à aujourd'hui, même heure (rappel à heure fixe conservé)", String(l.date));
    check(sameDay(m.date, target), "mail en retard de 10 jours : ramené à aujourd'hui", String(m.date));
    check(sameDay(d.date, day(-2)), "démo passée : pas déplacée (à noter à la main)", String(d.date));
    const list = await fetch(`${BASE}/companies?q=${encodeURIComponent(`${PREFIX}Retard`)}`, { headers: { cookie } }).then((r) => r.text());
    check(!/en retard/i.test(list.slice(list.indexOf(`${PREFIX}Retard`), list.indexOf(`${PREFIX}Retard`) + 3000)), "liste des entreprises : la prochaine action n'est plus « en retard »");
  }

  console.log("Un mail envoyé depuis une autre tâche répond à la réponse du prospect restée à traiter");
  {
    const co = await company("Loewi Test", {
      status: "TO_CONTACT",
      relevance: "VERY",
      contacts: [
        { name: "Tanguy Test", email: "tanguy@loewi.test", isPrimary: true, isDecisionMaker: true },
        { name: "Francis Test", email: "francis@loewi.test" },
      ],
    });
    const [tanguy, francis] = co.contacts;
    const reply = await task(co, "EMAIL", { contact: tanguy, notes: "Réponse reçue de Tanguy Test : « Re: Suite à notre appel »" });
    const first = await task(co, "EMAIL", { contact: francis });
    const r = await act("recordProspectOutcome", first.id, "SENT", form());
    const replyAfter = await prisma.calendarEntry.findUnique({ where: { id: reply.id } });
    const relances = await prisma.calendarEntry.findMany({ where: { companyId: co.id, status: "PLANNED", type: { in: ["EMAIL", "FOLLOW_UP"] } } });
    check(r.ok && replyAfter.status === "DONE" && relances.length === 1 && relances[0].followUpNumber === 1 && /réponse\(s\) à traiter terminée/.test(r.result?.summary ?? ""), "mail envoyé à un autre contact : la tâche « Répondre » est terminée, une seule relance prévue", JSON.stringify([r.result?.summary, replyAfter.status, relances.map((x) => x.notes)]));
    const u = await act("undoProspectAction", r.result.undo);
    const back = await prisma.calendarEntry.findUnique({ where: { id: reply.id } });
    check(u.ok && back.status === "PLANNED", "annulation : la réponse à traiter revient");
    // Depuis la tâche « Répondre » elle-même : comme avant (« J'ai répondu », relance dans 3 jours).
    await prisma.calendarEntry.updateMany({ where: { companyId: co.id, status: "PLANNED", id: { not: reply.id } }, data: { status: "CANCELLED" } });
    const own = await act("recordProspectOutcome", reply.id, "REPLIED", form());
    const sansNouvelle = await prisma.calendarEntry.count({ where: { companyId: co.id, status: "PLANNED", notes: { startsWith: "Relance : pas de nouvelle" } } });
    check(own.ok && sansNouvelle === 1, "depuis la tâche « Répondre » : « J'ai répondu », relance « pas de nouvelle » inchangée", JSON.stringify(own));
    await prisma.company.deleteMany({ where: { id: co.id } });
  }

  console.log("Tri › PrestaShop : catégories de boutiques (secteur, ou suggestion déduite du nom et du site)");
  {
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const P = { cms: "PRESTASHOP", status: "TO_CONTACT", relevance: null, contacts: [] };
    const fx = {
      velo: await company("CatVélo Passion", { ...P, website: "https://www.velo-passion.fr" }),
      croquettes: await company("CatCroquettes Gourmandes", { ...P, website: "https://croquettes-chien.fr" }),
      matelas: await company("CatMatelas Bio", { ...P, website: "https://matelas-bio.fr" }),
      inconnue: await company("CatZorglub", { ...P, website: "https://zorglub.fr" }),
      secteur: await company("CatPied Sport", { ...P, website: "https://pied-sport.fr", sector: "Mode & accessoires" }),
      shopify: await company("CatShopifyVélo", { ...P, cms: "SHOPIFY", website: "https://velo-shopify.fr" }),
    };
    const inList = (html, c) => html.includes(c.name);
    const page = await get("/tri?mode=presta");
    check(page.includes("Catégorie de boutique") && page.includes("Généraliste &amp; divers") && !page.includes("Sans catégorie") && page.includes("Sport &amp; outdoor") && page.includes("Animaux") && page.includes("(suggéré)"), "onglet PrestaShop : filtre « Catégorie de boutique » avec effectifs et suggestions, plus aucune boutique « Sans catégorie »");
    const sport = await get(`/tri?mode=presta&sector=${encodeURIComponent("Sport & outdoor")}`);
    check(inList(sport, fx.velo) && !inList(sport, fx.croquettes) && !inList(sport, fx.matelas) && !inList(sport, fx.inconnue) && !inList(sport, fx.secteur) && !inList(sport, fx.shopify), "catégorie « Sport & outdoor » : la boutique de vélos seulement (ni le secteur déjà renseigné, ni une boutique Shopify)");
    const animaux = await get(`/tri?mode=presta&sector=Animaux`);
    const maison = await get(`/tri?mode=presta&sector=${encodeURIComponent("Maison & déco")}`);
    check(inList(animaux, fx.croquettes) && !inList(animaux, fx.velo) && inList(maison, fx.matelas) && !inList(maison, fx.croquettes), "catégories « Animaux » (croquettes pour chien) et « Maison & déco » (matelas)");
    const general = await get(`/tri?mode=presta&sector=${encodeURIComponent("Généraliste & divers")}`);
    check(inList(general, fx.inconnue) && !inList(general, fx.velo) && !inList(general, fx.secteur), "« Généraliste & divers » : les boutiques où rien ne se reconnaît (jamais « sans catégorie »)");
    const mode = await get(`/tri?mode=presta&sector=${encodeURIComponent("Mode & accessoires")}`);
    check(inList(mode, fx.secteur) && !inList(mode, fx.velo), "un secteur déjà renseigné l'emporte sur la suggestion");
    await prisma.company.deleteMany({ where: { id: { in: Object.values(fx).map((c) => c.id) } } });
  }

  console.log("WhatsApp : canal de contact dès qu'il y a un numéro");
  {
    const page = async (c) => (await fetch(`${BASE}/companies/${c.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const card = (html) => {
      const i = html.indexOf('data-channel="WHATSAPP"');
      return i < 0 ? "" : html.slice(i, html.indexOf("</li>", i) + 5);
    };
    const num = (v) => Number(String(v ?? "").replace(/[\s\u202f\u00a0]/g, ""));
    const triContacts = async () => {
      const html = (await fetch(`${BASE}/tableau-de-bord`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
      const m = html.match(/data-stat="tri-contacts"[^>]*>([\d\s\u202f\u00a0]+)</);
      return m ? num(m[1]) : null;
    };
    const wa = await company("Wa Fiche", { status: "TO_CONTACT", relevance: "VERY", contacts: [{ name: "Wanda Test", phone: "06 12 34 56 78", email: "wanda@wa.test", isPrimary: true }] });
    const html = await page(wa);
    check(html.includes('href="https://wa.me/33612345678"') && /Écrire sur WhatsApp/.test(html), "fiche : lien WhatsApp à côté du numéro (en-tête et onglet Contacts)");
    check(card(html).includes('data-state="Pas démarré"') && card(html).includes("dont WhatsApp à J+1"), "pipeline par canal : WhatsApp étape du schéma des fiches A (J+1), pas encore démarrée", card(html).slice(0, 300));
    const landline = await company("Wa Fixe", { status: "TO_CONTACT", relevance: "VERY", contacts: [{ name: "Fixe Test", phone: "01 23 45 67 89", isPrimary: true }] });
    check((await page(landline)).includes('href="https://wa.me/33123456789"'), "numéro fixe : le lien WhatsApp est proposé aussi");
    const none = await company("Wa Sans numéro", { status: "TO_CONTACT", relevance: "VERY", contacts: [{ name: "Sans Numero", email: "sn@wa.test", isPrimary: true }] });
    const noneHtml = await page(none);
    check(card(noneHtml).includes('data-state="Indisponible"') && !noneHtml.includes("https://wa.me/"), "aucun numéro : WhatsApp « Indisponible », aucun lien");
    // Noter un message : historique, pipeline, et la fiche n'est plus « jamais contactée »
    const before = await triContacts();
    const r = await act("logWhatsappMessage", wa.id, wa.contacts[0].id);
    const note = await prisma.interaction.findFirst({ where: { companyId: wa.id, subject: "WhatsApp" } });
    const after = await triContacts();
    const html2 = await page(wa);
    check(r.ok && note?.contactId === wa.contacts[0].id && card(html2).includes('data-state="Message envoyé"') && card(html2).includes("1 tentative"), "message WhatsApp noté : historique et pipeline à jour", JSON.stringify([r, card(html2).slice(0, 200)]));
    check(after === before - 1, "une fiche contactée par WhatsApp n'est plus « jamais contactée » (sort de Tri › À contacter)", JSON.stringify([before, after]));
    const savedCookie = cookie;
    cookie = await sessionCookie("alexis");
    const refused = await act("logWhatsappMessage", wa.id, null);
    cookie = savedCookie;
    check(!refused.ok, "message WhatsApp noté : refusé à un profil restreint");
    await prisma.company.deleteMany({ where: { id: { in: [wa.id, landline.id, none.id] } } });
  }

  console.log("Adresse invalide / LinkedIn introuvable : plus jamais proposés, sur aucune fiche");
  {
    await prisma.setting.deleteMany({ where: { key: { startsWith: "dead:EMAIL:jo.dead" } } });
    await prisma.setting.deleteMany({ where: { key: "dead:LINKEDIN:jo-dead-test" } });
    const mk = (name) =>
      company(name, { status: "TO_CONTACT", contacts: [{ name: "Jo Dead", email: "Jo.Dead@deadmail.test", linkedin: "https://www.linkedin.com/in/jo-dead-test/", isPrimary: true, isDecisionMaker: true }] });
    const a = await mk("Dead A");
    const b = await mk("Dead B"); // doublon : même adresse, même profil
    const ta = await task(a, "EMAIL");
    const tb = await task(b, "EMAIL");
    const lb = await task(b, "LINKEDIN");
    const r = await act("recordProspectOutcome", ta.id, "BOUNCED", form());
    const cb = await prisma.contact.findFirst({ where: { companyId: b.id } });
    const tbAfter = await prisma.calendarEntry.findUnique({ where: { id: tb.id } });
    const caAfter = await prisma.contact.findFirst({ where: { companyId: a.id } });
    check(r.ok && !caAfter.email && !cb.email && !cb.stoppedChannels.includes("EMAIL") && tbAfter.status === "CANCELLED", "adresse invalide : retirée de la fiche et du doublon, sa tâche mail annulée", JSON.stringify([r.result?.summary, caAfter.email, cb.email, cb.stoppedChannels, tbAfter.status]));
    // Contact ajouté plus tard ailleurs avec la même adresse : arrêté d'office.
    const c = await company("Dead C", { status: "TO_CONTACT", contacts: [] });
    await act("createContact", c.id, form({ name: "Jo Dead", email: "jo.dead@deadmail.test", phone: "06 55 44 33 22" }));
    const cc = await prisma.contact.findFirst({ where: { companyId: c.id } });
    check(cc && !cc.email && cc.phone && !cc.stoppedChannels.includes("CALL"), "nouveau contact avec une adresse déjà invalide : adresse retirée d'office (le numéro reste utilisable)", JSON.stringify([cc?.email, cc?.phone, cc?.stoppedChannels]));
    const queued = await act("fillProspectQueue", "EMAIL", 50);
    const mailTasks = await prisma.calendarEntry.count({ where: { companyId: { in: [a.id, b.id, c.id] }, type: "EMAIL", status: "PLANNED" } });
    check(queued.ok && mailTasks === 0, "file de mails : aucune des trois fiches n'est reproposée", String(mailTasks));
    // Annulation : l'adresse redevient utilisable.
    const u = await act("undoProspectAction", r.result.undo);
    check(u.ok && !(await prisma.setting.findFirst({ where: { key: "dead:EMAIL:jo.dead@deadmail.test" } })), "annulation : l'adresse n'est plus marquée invalide");
    await act("recordProspectOutcome", ta.id, "BOUNCED", form());

    // LinkedIn introuvable : le même profil ailleurs n'est plus proposé.
    const tlA = await task(a, "LINKEDIN");
    const nf = await act("recordProspectOutcome", tlA.id, "NOT_FOUND", form());
    const lbAfter = await prisma.calendarEntry.findUnique({ where: { id: lb.id } });
    const cbAfter = await prisma.contact.findFirst({ where: { companyId: b.id } });
    check(nf.ok && lbAfter.status === "CANCELLED" && cbAfter.stoppedChannels.includes("LINKEDIN"), "profil introuvable : arrêté aussi sur le doublon, sa tâche LinkedIn annulée", JSON.stringify([lbAfter.status, cbAfter.stoppedChannels]));

    // « Reprendre » : décision explicite, l'interdiction est levée.
    await act("resumeContact", cbAfter.id);
    const resumed = await prisma.contact.findUnique({ where: { id: cbAfter.id } });
    const still = await prisma.setting.count({ where: { key: { in: ["dead:EMAIL:jo.dead@deadmail.test", "dead:LINKEDIN:jo-dead-test"] } } });
    check(resumed.stoppedChannels.length === 0 && still === 0, "« Reprendre » : l'adresse et le profil sont de nouveau utilisables", JSON.stringify([resumed.stoppedChannels, still]));
    await prisma.setting.deleteMany({ where: { key: { in: ["dead:EMAIL:jo.dead@deadmail.test", "dead:LINKEDIN:jo-dead-test"] } } });
  }

  console.log("Adresse invalide retirée de la fiche : pas de « Perdu », la fiche repasse dans Tri › Contacts, le mail repart avec la nouvelle adresse");
  {
    await prisma.setting.deleteMany({ where: { key: { in: ["dead:EMAIL:solo.dead@deadmail.test", "dead:EMAIL:legacy.dead@deadmail.test"] } } });
    const num = (v) => Number(String(v ?? "").replace(/[\s\u202f\u00a0]/g, ""));
    const triContacts = async () => {
      const html = (await fetch(`${BASE}/tableau-de-bord`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
      const m = html.match(/data-stat="tri-contacts"[^>]*>([\d\s\u202f\u00a0]+)</);
      return m ? num(m[1]) : null;
    };
    const solo = await company("Dead Solo", { status: "TO_CONTACT", relevance: "VERY", contacts: [{ name: "Solo Dead", email: "solo.dead@deadmail.test", isPrimary: true, isDecisionMaker: true }] });
    await task(solo, "LINKEDIN", { status: "DONE", completedAt: new Date() });
    const mail = await task(solo, "EMAIL");
    const before = await triContacts();
    const r = await act("recordProspectOutcome", mail.id, "BOUNCED", form());
    const k = await prisma.contact.findFirst({ where: { companyId: solo.id } });
    const co = await prisma.company.findUnique({ where: { id: solo.id } });
    const note = await prisma.interaction.findFirst({ where: { companyId: solo.id, content: { startsWith: "Adresse invalide" } } });
    check(r.ok && !k.email && !k.email2 && k.stoppedChannels.length === 0, "adresse invalide sans 2e adresse : retirée de la fiche contact, canal mail non arrêté", JSON.stringify([r.result?.summary, k.email, k.stoppedChannels]));
    check(co.status === "TO_CONTACT" && !!note, "plus aucune adresse : la fiche n'est pas passée en « Perdu », l'historique garde la trace", JSON.stringify([co.status, !!note]));
    const after = await triContacts();
    check(after === before + 1, "la fiche repasse dans Tri › Contacts (compteur +1)", JSON.stringify([before, after]));
    const page = (await fetch(`${BASE}/companies/${solo.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(page.includes('data-channel="EMAIL" data-state="Adresse à renouveler"') && page.includes("Ouvrir Tri"), "fiche : le canal mail affiche « Adresse à renouveler » avec un lien vers Tri", "carte absente");
    // Nouvelle adresse saisie dans Tri : le mail repart demain, une seule tâche.
    const add = await act("triSaveContactDetail", k.id, "email", "solo.nouveau@deadmail.test");
    const again = await act("triSaveContactDetail", k.id, "email", "solo.second@deadmail.test");
    const mails = await prisma.calendarEntry.findMany({ where: { companyId: solo.id, type: "EMAIL", status: "PLANNED" } });
    check(add.ok && again.ok && mails.length === 1 && mails[0].contactId === k.id, "nouvelle adresse saisie dans Tri : premier mail planifié (une seule tâche)", JSON.stringify([add.ok, add.error, again.ok, mails.map((m) => [m.date, m.contactId === k.id])]));
    // Anciennes fiches (adresse restée sur le contact, mails arrêtés) : nettoyées au prochain passage.
    const legacy = await company("Dead Legacy", { status: "TO_CONTACT", relevance: "VERY", contacts: [{ name: "Leg Acy", email: "legacy.dead@deadmail.test", phone: "06 12 34 56 78", stoppedChannels: ["EMAIL"], isPrimary: true }] });
    await prisma.setting.create({ data: { key: "dead:EMAIL:legacy.dead@deadmail.test", value: JSON.stringify({ at: new Date().toISOString(), reason: "test" }) } });
    const filler = await company("Dead Filler", { status: "TO_CONTACT", contacts: [] });
    await act("createContact", filler.id, form({ name: "Autre Personne", phone: "06 99 88 77 66" }));
    const lk = await prisma.contact.findFirst({ where: { companyId: legacy.id } });
    check(!lk.email && lk.stoppedChannels.length === 0 && lk.phone, "ancienne adresse invalide restée sur la fiche : retirée, canal de nouveau ouvert", JSON.stringify([lk.email, lk.stoppedChannels]));
    await prisma.setting.deleteMany({ where: { key: { in: ["dead:EMAIL:solo.dead@deadmail.test", "dead:EMAIL:legacy.dead@deadmail.test"] } } });
    await prisma.company.deleteMany({ where: { id: { in: [solo.id, legacy.id, filler.id] } } });
  }

  console.log("Fiche : état des lieux de la pipeline par canal (fait, prochaine tâche, suite automatique)");
  {
    const page = async (c) => (await fetch(`${BASE}/companies/${c.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const card = (html, channel) => {
      const i = html.indexOf(`data-channel="${channel}"`);
      const j = html.indexOf("data-channel=", i + 20);
      return i < 0 ? "" : html.slice(i, j < 0 ? i + 4000 : j);
    };
    const a = await company("Pipe Canaux", { status: "TO_CONTACT", relevance: "VERY", contacts: [{ name: "Pia Pipe", email: "pia@pipe.test", phone: "06 12 34 56 78", isPrimary: true, isDecisionMaker: true }] });
    await task(a, "EMAIL", { status: "DONE", completedAt: new Date(Date.now() - 86_400_000), date: day(-1) });
    await task(a, "EMAIL", { date: day(2), followUpNumber: 1 });
    const html = await page(a);
    const mail = card(html, "EMAIL");
    check(mail.includes('data-state="En cours"') && mail.includes("Prochain : Mail 2") && mail.includes("1 tentative") && mail.includes("Mail envoyé : Mail 3 à J+5") && mail.includes("Ensuite, automatiquement"), "mail : en cours, Mail 2 prochain, Mail 3 annoncé ensuite (J+5)", mail.replace(/<[^>]+>/g, " ").slice(0, 400));
    check(card(html, "CALL").includes('data-state="Pas démarré"') && card(html, "LINKEDIN").includes("LinkedIn 1 au prochain départ du schéma"), "appel et LinkedIn pas démarrés : ils partiront au prochain J0 du schéma");
    check(html.includes('data-testid="cycle-strip" data-stage="MAIL_2"'), "fiche : étape « Mail 2 » mise en avant dans le cycle");
    const unrated = await company("Pipe Non classée", { status: "TO_CONTACT", relevance: null, contacts: [{ name: "Una Rated", email: "una@pipe.test", isPrimary: true }] });
    check(card(await page(unrated), "EMAIL").includes('data-state="Pas dans la file"'), "fiche non classée : « Pas dans la file », à classer dans Tri");
    const client = await company("Pipe Client", { status: "DEPLOYMENT", relevance: "VERY", contacts: [{ name: "Cli Ent", email: "cli@pipe.test", isPrimary: true }] });
    check(card(await page(client), "EMAIL").includes('data-state="Prospection terminée"'), "client en suivi : « Prospection terminée »");
    const noPhone = await company("Pipe Sans numéro", { status: "TO_CONTACT", relevance: "VERY", contacts: [{ name: "Sans Tel", email: "st@pipe.test", isPrimary: true }] });
    check(card(await page(noPhone), "CALL").includes('data-state="Indisponible"'), "aucun numéro : appel « Indisponible »");
    await prisma.company.deleteMany({ where: { id: { in: [a.id, unrated.id, client.id, noPhone.id] } } });
  }

  console.log("Historique : tout est tracé (qui, quoi, avant → après) et visible par toute l'équipe");
  {
    const saved = cookie;
    const vianney = await prisma.user.findUniqueOrThrow({ where: { name: "vianney" } });
    cookie = await sessionCookie("vianney");
    const c = await company("Histo", { city: "Lyon", contacts: [{ name: "Léa Histo", email: "lea@histo.test", phone: "06 12 12 12 12", isPrimary: true }] });
    // Vianney modifie la fiche, le contact, déplace une tâche, écrit puis supprime une note.
    const edit = await act("updateCompany", c.id, form({ name: `${PREFIX}Histo`, city: "Paris", website: "histo.test" }));
    const contact = c.contacts[0];
    await act("updateContact", contact.id, form({ name: "Léa Histo", email: "lea.histo@histo.test", phone: "06 12 12 12 12" }));
    const t = await task(c, "CALL", { date: workday(1) });
    await act("scheduleEntry", t.id, ymd(workday(2)));
    await act("createNote", c.id, form({ content: "Note qui sera supprimée" }));
    const note = await prisma.interaction.findFirst({ where: { companyId: c.id, content: "Note qui sera supprimée" } });
    await act("deleteInteraction", note.id);
    const acts = await prisma.activity.findMany({ where: { companyId: c.id }, orderBy: { at: "asc" } });
    const byVianney = acts.filter((a) => a.userId === vianney.id);
    const city = acts.find((a) => a.kind === "company" && a.action === "update");
    check(edit.ok && city && JSON.stringify(city.changes).includes("Lyon") && JSON.stringify(city.changes).includes("Paris") && city.userId === vianney.id, "fiche modifiée : tracée avec l'auteur et l'avant → après (Lyon → Paris)", JSON.stringify(city));
    check(acts.some((a) => a.kind === "contact" && a.summary.includes("Léa Histo") && JSON.stringify(a.changes).includes("lea.histo@histo.test")), "contact modifié : nouvel email tracé");
    check(acts.some((a) => a.kind === "task" && a.summary.includes("déplacé")), "tâche déplacée : tracée", JSON.stringify(acts.map((a) => a.summary)));
    check(acts.some((a) => a.kind === "history" && a.action === "delete" && JSON.stringify(a.changes).includes("Note qui sera supprimée")), "entrée d'historique supprimée : tracée avec son contenu");
    check(byVianney.length >= 4, "toutes ces actions sont attribuées à Vianney", String(byVianney.length));

    // Balthazar voit tout ce qu'a fait Vianney, sur la page Historique et sur la fiche.
    cookie = saved;
    const page = await fetch(`${BASE}/historique?period=today&who=${vianney.id}`, { headers: { cookie } }).then((r) => r.text());
    const flat = page.replace(/<!-- -->/g, "");
    check(flat.includes("Fiche modifiée") && flat.includes("Vianney") && flat.includes(`${PREFIX}Histo`), "page Historique : les actions d'un autre utilisateur sont visibles, filtrées par personne");
    const onlyNotes = await fetch(`${BASE}/historique?period=today&cat=note&q=${encodeURIComponent(`${PREFIX}Histo`)}`, { headers: { cookie } }).then((r) => r.text());
    check(!onlyNotes.includes("Fiche modifiée"), "page Historique : filtre par type");
    const fiche = (await fetch(`${BASE}/companies/${c.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(!fiche.includes("Fiche modifiée") && !fiche.includes("Entrée d&#x27;historique supprimée") && !fiche.includes("Entrée d'historique supprimée"), "fiche : historique des échanges et statuts seulement (les modifications restent dans la page Historique)");
    // Profil restreint : seulement ce qu'il a fait lui-même.
    cookie = await sessionCookie("alexis");
    const restricted = await fetch(`${BASE}/historique?period=today`, { headers: { cookie } }).then((r) => r.text());
    check(!restricted.includes(`${PREFIX}Histo`), "profil restreint : ne voit pas les actions des autres");
    cookie = saved;
  }

  console.log("Pain points : grille par secteur › sous-secteur › sous-sous-secteur (Gestion), choisis et précisés sur chaque fiche");
  {
    const grid = async () => JSON.parse((await prisma.setting.findUnique({ where: { key: "pain-grid" } }))?.value ?? '{"nodes":[]}').nodes;
    const find = async (name) => (await grid()).find((n) => n.name === name);
    await act("addPainProblem", "sector:Sport & outdoor", form({ text: "Flow pain : le client ne sait pas quel produit choisir" }));
    await act("addPainSegment", "sector:Sport & outdoor", form({ name: "Flow Vélo" }));
    const velo = await find("Flow Vélo");
    await act("addPainSegment", velo.id, form({ name: "Flow VTT" }));
    const vtt = await find("Flow VTT");
    await act("addPainProblem", vtt.id, form({ text: "Flow pain : taille du cadre selon la morphologie" }));
    const sport = (await grid()).find((n) => n.parentId === null && n.name === "Sport & outdoor");
    check(
      sport?.problems.some((p) => p.text.startsWith("Flow pain : le client")) && velo.parentId === sport.id && vtt.parentId === velo.id && (await find("Flow VTT")).problems.length === 1,
      "grille : problème du secteur, sous-secteur « Vélo », sous-sous-secteur « VTT » et son problème"
    );
    const gestion = await fetch(`${BASE}/gestion`, { headers: { cookie } }).then((r) => r.text());
    check(gestion.includes('data-testid="pain-grid"') && gestion.includes("Flow VTT") && gestion.includes("taille du cadre"), "Gestion › Pain points : la grille s'affiche avec ses segments et problèmes");

    const co = await prisma.company.create({ data: { name: `${PREFIX}Pain Vélo`, sector: "Sport & outdoor", status: "TO_CONTACT", relevance: "VERY" } });
    const seg = await act("setCompanyPainSegment", co.id, vtt.id);
    const vttProblem = (await find("Flow VTT")).problems[0];
    const sportProblem = sport.problems.find((p) => p.text.startsWith("Flow pain : le client"));
    await act("toggleCompanyPain", co.id, vttProblem.id, true);
    await act("toggleCompanyPain", co.id, sportProblem.id, true);
    const own = await act("addCompanyPain", co.id, "Flow pain : retours produits trop nombreux", vtt.id);
    const withNote = await act("setCompanyPainNote", co.id, own.result.points.find((p) => p.problemId === vttProblem.id).id, "200 modèles, aucun guide de taille");
    const saved = await prisma.company.findUnique({ where: { id: co.id } });
    check(
      seg.ok && own.ok && withNote.ok && saved.painSegmentId === vtt.id && saved.painPoints.length === 3 && saved.painPoints.some((p) => p.note === "200 modèles, aucun guide de taille") &&
        (await find("Flow VTT")).problems.some((p) => p.text === "Flow pain : retours produits trop nombreux"),
      "fiche : segment VTT, problèmes cochés (VTT et secteur), pain point à la main ajouté aussi à la grille, précision notée",
      JSON.stringify(saved.painPoints)
    );
    const fiche = (await fetch(`${BASE}/companies/${co.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(fiche.includes('data-testid="pain-points"') && fiche.includes("taille du cadre selon la morphologie") && fiche.includes("200 modèles, aucun guide de taille"), "fiche entreprise : partie « Pain points » avec les problèmes et leurs précisions");
    // Import CSV (Gestion › Pain points) : secteur reconnu sans tenir compte de la casse, problème existant complété, nouveaux ajoutés, réimport sans doublon.
    const csv = [
      "Secteur;Pertinence pour Parcel;Moment;Problème;Description;Question de découverte;Apport de Parcel;Vigilance secteur",
      "sport & OUTDOOR;Forte;Pendant l'achat;Flow pain : le client ne sait pas quel produit choisir;Trop de choix;Comment choisissent-ils ?;Match recommande;\"Vigilance ; démo outdoor\"",
      "Sport & outdoor;Forte;Avant l'achat;Flow pain : import projet complexe;Tour du Mont-Blanc;Liste ou projet ?;Project compose le kit;\"Vigilance ; démo outdoor\"",
      "Flow Import Secteur;Faible;Après l'achat;Flow pain : import SAV;Questions répétitives;Quelles questions ?;Répond depuis les fiches;Au cas par cas",
    ].join("\n");
    const file = { __file: { name: "pains.csv", content: csv } };
    const imp = await act("importPainCsv", form({ file }));
    const g1 = await grid();
    const sportRoot = g1.find((n) => n.parentId === null && n.name === "Sport & outdoor");
    const existing = sportRoot?.problems.find((p) => p.id === sportProblem.id);
    const added = sportRoot?.problems.find((p) => p.text === "Flow pain : import projet complexe");
    const otherRoot = g1.find((n) => n.parentId === null && n.name === "Flow Import Secteur");
    check(
      imp.ok && /3 ligne\(s\) lue\(s\), 2 secteur\(s\) : 2 problème\(s\) ajouté\(s\), 1 complété\(s\)/.test(imp.result) &&
        sportRoot.fit === "Forte" && sportRoot.caution === "Vigilance ; démo outdoor" &&
        existing?.moment === "Pendant l'achat" && existing.question === "Comment choisissent-ils ?" && existing.answer === "Match recommande" &&
        added?.moment === "Avant l'achat" && added.description === "Tour du Mont-Blanc" && otherRoot?.fit === "Faible" && otherRoot.problems.length === 1,
      "import CSV : secteur reconnu, problème existant complété (moment, question, apport), nouveaux problèmes et secteur ajoutés, pertinence et vigilance du secteur",
      JSON.stringify([imp, sportRoot?.fit, existing, added, otherRoot])
    );
    const again = await act("importPainCsv", form({ file }));
    check(again.ok && /0 problème\(s\) ajouté\(s\), 3 complété\(s\)/.test(again.result) && (await grid()).find((n) => n.id === sportRoot.id).problems.length === sportRoot.problems.length, "réimport du même fichier : aucun doublon", JSON.stringify(again));
    const bad = await act("importPainCsv", form({ file: { __file: { name: "x.csv", content: "Nom;Ville\nA;Paris" } } }));
    check(!bad.ok && /Secteur.*Problème/.test(bad.error ?? ""), "import CSV sans colonnes Secteur / Problème : refusé avec un message clair", JSON.stringify(bad));
    const ficheWithPitch = (await fetch(`${BASE}/companies/${co.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(ficheWithPitch.includes('data-testid="pain-pitch"') && ficheWithPitch.includes("Comment choisissent-ils ?") && ficheWithPitch.includes("Match recommande") && ficheWithPitch.includes('data-testid="pain-sector-info"'), "fiche : question de découverte et apport de Parcel sous le pain point retenu, pertinence et vigilance du secteur");
    await act("toggleCompanyPain", co.id, sportProblem.id, false);
    const removed = await act("removeCompanyPain", co.id, (await prisma.company.findUnique({ where: { id: co.id } })).painPoints.find((p) => p.text.includes("retours")).id);
    check(removed.ok && removed.result.points.length === 1, "décocher et retirer : il reste un pain point");
    const restricted = await sessionCookie("alexis").catch(() => null);
    if (restricted) {
      const r = await fetch(`${BASE}/api/test/action`, { method: "POST", headers: { "content-type": "application/json", cookie: restricted }, body: JSON.stringify({ action: "addPainProblem", args: ["sector:Sport & outdoor", { __form: { text: "Flow pain : interdit" } }] }) }).then((x) => x.json());
      check(!r.ok, "profil restreint : la grille ne se modifie pas (Gestion seulement)");
    }
    await act("deletePainSegment", velo.id);
    await act("deletePainProblem", sportProblem.id);
    await act("deletePainProblem", added.id);
    await act("deletePainSegment", otherRoot.id);
    const after = await grid();
    check(!after.some((n) => n.name.startsWith("Flow ")) && !after.flatMap((n) => n.problems).some((p) => p.text.startsWith("Flow pain")), "segment supprimé avec ses sous-segments ; problème supprimé");
    const kept = await prisma.company.findUnique({ where: { id: co.id } });
    check(kept.painPoints.length === 1 && kept.painPoints[0].text.includes("taille du cadre"), "la fiche garde le texte du problème même si la grille change");
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Mails : modèle du secteur, un problème du secteur différent à chaque relance, focus selon la fonction du contact");
  {
    const S = "Flow Secteur Mail";
    const csv = [
      "Secteur;Pertinence pour Parcel;Moment;Problème;Description;Question de découverte;Apport de Parcel;Vigilance secteur",
      `${S};Forte;Avant l'achat;Flow mail : choisir sans conseil;Avant desc;Question avant ?;Apport avant;`,
      `${S};Forte;Pendant l'achat;Flow mail : panier incomplet;Pendant desc;Question pendant ?;Apport pendant;`,
      `${S};Forte;Après l'achat;Flow mail : réachat oublié;Après desc;Question après ?;Hors périmètre direct : votre CRM;`,
    ].join("\n");
    await act("importPainCsv", form({ file: { __file: { name: "mail.csv", content: csv } } }));
    const favKey = `favoriteTemplate:${owner.id}:EMAIL`;
    const savedFav = await prisma.setting.findUnique({ where: { key: favKey } });
    const generic = await prisma.emailTemplate.create({ data: { name: "Premier contact Flow générique", subject: "Flow générique", body: "Bonjour [Prénom], générique" } });
    const forSector = await prisma.emailTemplate.create({ data: { name: "Premier contact Flow secteur", subject: "Flow secteur [Entreprise]", body: "Bonjour [Prénom], [Problème] — [Description problème] — [Question découverte] — [Apport Parcel]", sectors: [S] } });
    const elsewhere = await prisma.emailTemplate.create({ data: { name: "Premier contact Flow autre secteur", subject: "Flow autre secteur", body: "Bonjour, autre secteur", sectors: ["Flow Autre Secteur"] } });
    const relance = await prisma.emailTemplate.create({ data: { name: "Relance Flow secteur", subject: "Flow relance", body: "Relance : [Problème]", sectors: [S] } });
    // Le favori (★) est le modèle générique : le modèle du secteur passe quand même avant.
    await prisma.setting.upsert({ where: { key: favKey }, create: { key: favKey, value: generic.id }, update: { value: generic.id } });
    const boss = await company("Mail Secteur Dirigeant", { sector: S, status: "TO_CONTACT", contacts: [{ name: "Paul Patron", role: "Gérant", email: "paul@mailsecteur.test", isPrimary: true, isDecisionMaker: true }] });
    const preview = async (c) => fetch(`${BASE}/api/mail/preview`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ companyId: c.id }) }).then((r) => r.json());
    const sendOne = async (c) => {
      await prisma.interaction.create({ data: { companyId: c.id, contactId: c.contacts[0].id, type: "EMAIL", content: "Mail envoyé : test" } });
      await prisma.calendarEntry.create({ data: { companyId: c.id, contactId: c.contacts[0].id, ownerId: owner.id, type: "EMAIL", date: new Date(), status: "DONE", outcome: "SENT" } });
    };
    const m1 = await preview(boss);
    check(
      m1.ok && m1.subject === `Flow secteur ${boss.name}` && m1.body.includes("Flow mail : panier incomplet — Pendant desc — Question pendant ? — Apport pendant"),
      "Mail 1 à un dirigeant : modèle du secteur (avant le favori et le générique), problème « pendant l'achat » en premier, avec sa description, sa question et l'apport de Parcel",
      JSON.stringify([m1.subject, m1.body, m1.error])
    );
    await sendOne(boss);
    const r1 = await preview(boss);
    await sendOne(boss);
    const r2 = await preview(boss);
    check(
      r1.ok && r1.subject === "Flow relance" && r1.body.includes("Relance : Flow mail : choisir sans conseil") && r2.body.includes("Relance : Flow mail : panier incomplet") && ![r1, r2].some((r) => r.body.includes("réachat")),
      "Relance 1 puis 2 : modèle de relance du secteur, un autre problème à chaque fois ; un problème « hors périmètre » n'est jamais mis en avant",
      JSON.stringify([r1.body, r2.body])
    );
    const mkt = await company("Mail Secteur Marketing", { sector: S, status: "TO_CONTACT", contacts: [{ name: "Mia Market", role: "Responsable marketing", email: "mia@mailsecteur.test", isPrimary: true }] });
    const mm = await preview(mkt);
    check(mm.ok && mm.body.includes("Flow mail : choisir sans conseil — Avant desc"), "Mail 1 au marketing : le problème « avant l'achat » d'abord (focus de la fonction)", JSON.stringify(mm.body));
    // Pain point retenu sur la fiche : il passe avant ceux du secteur, même hors périmètre.
    const grid1 = JSON.parse((await prisma.setting.findUnique({ where: { key: "pain-grid" } })).value).nodes;
    const root = grid1.find((n) => n.parentId === null && n.name === S);
    await act("toggleCompanyPain", mkt.id, root.problems.find((p) => p.text.includes("réachat")).id, true);
    const kept = await preview(mkt);
    check(kept.ok && kept.body.includes("Flow mail : réachat oublié — Après desc"), "pain point retenu sur la fiche : mis en avant dans le Mail 1", JSON.stringify(kept.body));
    const other = await company("Mail Autre Secteur", { sector: "Sport & outdoor", status: "TO_CONTACT", contacts: [{ name: "Olga Autre", role: "Gérante", email: "olga@mailsecteur.test", isPrimary: true }] });
    const om = await preview(other);
    check(om.ok && !/Flow (secteur|autre secteur)/.test(om.subject), "entreprise d'un autre secteur : jamais un modèle écrit pour un autre secteur", JSON.stringify(om.subject));
    if (savedFav) await prisma.setting.update({ where: { key: favKey }, data: { value: savedFav.value } });
    else await prisma.setting.deleteMany({ where: { key: favKey } });
    await prisma.emailTemplate.deleteMany({ where: { id: { in: [generic.id, forSector.id, elsewhere.id, relance.id] } } });
    await prisma.company.deleteMany({ where: { id: { in: [boss.id, mkt.id, other.id] } } });
    await act("deletePainSegment", root.id);
  }

  console.log("Agenda : Event (titre, lieu, lien du site, sans entreprise) ; plus de chiffres sous les vues ni de sous-titre");
  {
    const d = ymd(day(3));
    const r = await act("quickAddEntry", form({ type: "VISIT", date: d, time: "10:00", title: "Flow Salon", location: "Porte de Versailles", siteUrl: "https://salon.test", ownerId: owner.id }));
    const e = await prisma.calendarEntry.findUnique({ where: { id: r.result?.id ?? "" } });
    check(r.ok && e?.type === "VISIT" && !e.companyId && e.title === "Flow Salon" && e.location === "Porte de Versailles" && e.siteUrl === "https://salon.test", "Event créé sans entreprise : titre, lieu, lien du site", JSON.stringify([r.error, e]));
    const bad = await act("quickAddEntry", form({ type: "DEMO", date: d, time: "10:00", title: "Démo sans entreprise" }));
    check(!bad.ok && /concerne une entreprise/.test(bad.error), "une démo reste liée à une entreprise", JSON.stringify(bad));
    const up = await act("updateAgendaEntry", e.id, form({ date: d, time: "11:00", type: "VISIT", title: "Flow Salon Modifié", location: "Eurexpo, Lyon", siteUrl: "" }));
    const e2 = await prisma.calendarEntry.findUnique({ where: { id: e.id } });
    check(up.ok && e2.title === "Flow Salon Modifié" && e2.location === "Eurexpo, Lyon" && e2.siteUrl === null, "Event modifié : titre et lieu changés, lien retiré", JSON.stringify([up.error, e2.title, e2.location, e2.siteUrl]));
    const page = (await fetch(`${BASE}/calendar?view=agenda&date=${d}`, { headers: { cookie } }).then((x) => x.text())).replace(/<!-- -->/g, "");
    check(page.includes("Flow Salon Modifié") && page.includes(">Event<") && page.includes("Appel de Suivi") && !page.includes("au même endroit") && !page.includes("de prospection</span>") && !page.includes(">Visite<") && !page.includes(">Rappel promis<"), "agenda : Event et Appel de Suivi dans la légende, sans sous-titre ni chiffres sous les vues");
    await prisma.calendarEntry.delete({ where: { id: e.id } });
  }

  console.log("Historique : tâches automatiques cachées, seuls les échanges et les modifications de fiche comptés, couleur par canal");
  {
    const co = await company("Histo Couleurs");
    const list = async (q = "") => (await fetch(`${BASE}/historique?period=today&q=${encodeURIComponent(co.name)}${q}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const total = (html) => Number(html.match(new RegExp(`data-user="${owner.id}"[^>]*data-total="(\\d+)"`))?.[1]);
    const before = total(await list());
    const by = { companyId: co.id, authorId: owner.id, authorName: owner.displayName };
    await prisma.interaction.create({ data: { ...by, type: "EMAIL", content: "Mail coloré" } });
    await prisma.interaction.create({ data: { ...by, type: "CALL", content: "Appel coloré" } });
    await prisma.interaction.create({ data: { ...by, type: "NOTE", subject: "LinkedIn", content: "LinkedIn coloré" } });
    await prisma.interaction.create({ data: { ...by, type: "NOTE", content: "Note non comptée" } });
    await prisma.activity.create({ data: { companyId: co.id, companyName: co.name, kind: "company", action: "update", summary: "Fiche colorée", userId: owner.id } });
    await prisma.activity.create({ data: { companyId: co.id, companyName: co.name, kind: "task", action: "update", summary: "Appel déplacé par le cycle", userId: owner.id } });
    await prisma.activity.create({ data: { companyId: co.id, companyName: co.name, kind: "task", action: "update", summary: "Report automatique", userId: null } });
    const html = await list();
    check(["Mail coloré", "Appel coloré", "LinkedIn coloré", "Fiche colorée", "Note non comptée"].every((t) => html.includes(t)) && !html.includes("Appel déplacé par le cycle") && !html.includes("Report automatique"), "par défaut : échanges, notes et modifications de fiche, pas de tâches");
    check(["bg-red-50 text-red-800", "bg-violet-50 text-violet-800", "bg-blue-50 text-blue-800", "bg-orange-50 text-orange-800"].every((c) => html.includes(c)), "couleurs : rouge mail, violet appel, bleu LinkedIn, orange fiche");
    check(total(html) === before + 4 && /Aujourd(&#x27;|')hui · 4</.test(html), "comptés : 3 échanges + 1 modification de fiche (ni la note, ni les tâches)", JSON.stringify([before, total(html)]));
    const tasks = await list("&cat=task");
    check(tasks.includes("Appel déplacé par le cycle") && !tasks.includes("Report automatique") && (await list("&cat=task&auto=1")).includes("Report automatique"), "tâches à cocher ; ce que le CRM fait tout seul reste caché sans « Actions automatiques »");
    await prisma.activity.deleteMany({ where: { companyId: co.id } });
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Pipeline : ligne verte = un 06/07, pas appelée aujourd'hui, pas eue au téléphone les 3 jours d'avant");
  {
    const mobile = [{ name: "Marc Mobile", phone: "06 12 12 12 12", isPrimary: true }];
    const done = (c, daysAgo, outcome) =>
      prisma.calendarEntry.create({ data: { companyId: c.id, contactId: c.contacts[0].id, ownerId: owner.id, type: "CALL", status: "DONE", outcome, date: day(-daysAgo), completedAt: new Date(Date.now() - daysAgo * 86_400_000) } });
    const never = await company("Vert Jamais Appelee", { contacts: mobile });
    const today = await company("Vert Appelee Ce Jour", { contacts: mobile });
    await done(today, 0, "NO_ANSWER");
    const reached = await company("Vert Eue Avant Hier", { contacts: mobile });
    await done(reached, 2, "TALKED");
    const missed = await company("Vert Pas De Reponse", { contacts: mobile });
    await done(missed, 2, "NO_ANSWER");
    const old = await company("Vert Eue Il Y A 5 Jours", { contacts: mobile });
    await done(old, 5, "INTERESTED");
    const fixe = await company("Vert Ligne Fixe", { contacts: [{ name: "Fanny Fixe", phone: "01 44 44 44 44", isPrimary: true }] });
    const lost = await company("Vert Perdue", { contacts: mobile, status: "LOST" });
    const html = await fetch(`${BASE}/companies?q=${encodeURIComponent(`${PREFIX}Vert`)}&size=100`, { headers: { cookie } }).then((r) => r.text());
    const green = (c) => new RegExp(`data-company="${c.id}"[^>]*data-to-call="1"`).test(html);
    check(html.includes(`data-company="${never.id}"`) && green(never) && green(missed) && green(old), "en vert : jamais appelée, appel sans réponse il y a 2 jours, eue au téléphone il y a 5 jours");
    check(!green(today) && !green(reached) && !green(fixe) && !green(lost), "pas en vert : appelée aujourd'hui, eue au téléphone avant-hier, ligne fixe seulement, perdue");
    await prisma.company.deleteMany({ where: { id: { in: [never, today, reached, missed, old, fixe, lost].map((c) => c.id) } } });
  }

  console.log("Listes : Prospection, Pipeline, Liste ; Cycle de vente dans Pilotage ; « À trier » et « À prospecter » sans doublon ; glisser sans rien programmer");
  {
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const both = await company("Colonne Deux", { status: "TO_CONTACT", contacts: [{ name: "Bea Both", phone: "06 31 31 31 31", email: "bea@both.test", isPrimary: true }] });
    const vide = await company("Colonne Vide", { status: "TO_CONTACT", contacts: [] });
    const step = await task(both, "CALL", { cycleStage: "COLD_CALL" });
    const q = encodeURIComponent(`${PREFIX}Colonne`);
    const board = await get(`/companies?view=pipeline&q=${q}`);
    check(board.split(`href="/companies/${both.id}"`).length - 1 === 1 && board.includes(">À prospecter<") && board.includes(">À trier<") && board.includes(`href="/companies/${vide.id}"`) && !board.includes(">À appeler<"), "Pipeline : une fiche avec email et numéro une seule fois, dans « À prospecter » ; « À trier » pour les autres");
    check(!board.includes('href="/companies/duplicates"') && !board.includes('href="/companies/corbeille"') && board.includes('data-testid="space-nav-listes"') && board.includes(">Pipeline</h1>"), "Pipeline : ni Doublons, ni Secteurs, ni Nettoyage, ni Corbeille");
    const t1Board = await get(`/companies?view=pipeline&tier=T1&q=${q}`);
    const t3Board = await get(`/companies?view=pipeline&tier=T3&q=${q}`);
    check(t1Board.includes(">En test<") && t1Board.includes(">En attente de pilote<") && t1Board.includes(">Pilote<") && t3Board.includes(">En test<") && !t3Board.includes(">En attente de pilote<") && !t3Board.includes(">Pilote<"), "Pipeline filtré sur un Tier : mêmes noms d'étapes pour tous, pas de pilotes en Tier 3");
    const list = await get(`/companies?q=${q}`);
    check(list.includes('href="/companies/duplicates"') && list.includes('href="/companies/corbeille"') && list.includes(">Entreprises</h1>"), "Liste : Doublons, Secteurs, Nettoyage et Corbeille");
    const nav = list.match(/data-testid="space-nav-listes"[\s\S]*?<\/nav>/)?.[0] ?? "";
    check(nav.includes(">À prospecter<") && nav.includes(">Pipeline<") && nav.includes(">Entreprises<") && !nav.includes("Cycle de vente"), "sous-navigation Listes : Prospection, Pipeline, Liste", nav.slice(0, 200));
    const cycle = await get("/cycle");
    check((cycle.match(/data-testid="space-nav-pilotage"[\s\S]*?<\/nav>/)?.[0] ?? "").includes(">Cycle de vente<"), "Cycle de vente dans Pilotage");
    const moved = await act("updateCompanyStatus", both.id, "TESTING");
    const after = await prisma.company.findUnique({ where: { id: both.id }, select: { status: true } });
    const stepAfter = await prisma.calendarEntry.findUnique({ where: { id: step.id } });
    check(moved.ok && after.status === "TESTING" && stepAfter.status === "CANCELLED" && !(await prisma.calendarEntry.count({ where: { companyId: both.id, status: "PLANNED" } })), "glisser une fiche en test : statut changé sans rien programmer, ses étapes de prospection tombent", JSON.stringify([moved.error, after, stepAfter.status]));
    const back = await act("updateCompanyStatus", both.id, "TO_CONTACT");
    check(back.ok && (await prisma.company.findUnique({ where: { id: both.id } })).status === "TO_CONTACT", "glisser une fiche dans « À prospecter » : de nouveau prospect");
    await prisma.company.deleteMany({ where: { id: { in: [both.id, vide.id] } } });
  }

  console.log("Prospection : couleur de la ligne selon les appels, sans pastilles d'étape ni emojis ; Mes listes / Toutes listes");
  {
    const S = "Sport & outdoor";
    const done = (c, daysAgo, outcome) =>
      prisma.calendarEntry.create({ data: { companyId: c.id, contactId: c.contacts[0].id, ownerId: owner.id, type: "CALL", status: "DONE", outcome, date: day(-daysAgo), completedAt: new Date(Date.now() - daysAgo * 86_400_000) } });
    const mk = async (name) => {
      const c = await company(name, { sector: S });
      await task(c, "CALL", { cycleStage: "COLD_CALL" });
      return c;
    };
    const green = await mk("Ligne Verte");
    const today = await mk("Ligne Appelee Ce Jour");
    await done(today, 0, "NO_ANSWER");
    const reached = await mk("Ligne Eue");
    await done(reached, 3, "TALKED");
    const missed = await mk("Ligne Sans Reponse");
    await done(missed, 2, "NO_ANSWER");
    const old = await mk("Ligne Ancienne");
    await done(old, 3, "NO_ANSWER");
    await act("refreshTiers");
    const html = (await fetch(`${BASE}/listes?who=all&liste=${encodeURIComponent(S)}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const tone = (c, t) => new RegExp(`data-company="${c.id}"[^>]*data-tone="${t}"`).test(html);
    check(tone(today, "red") && tone(reached, "red"), "rouge : appelée aujourd'hui (même sans réponse), ou eue au téléphone ces 3 derniers jours");
    check(tone(missed, "orange"), "orange : appel sans réponse hier ou avant-hier");
    check(tone(green, "green") && tone(old, "green"), "vert : sinon");
    check(!html.includes("Tâches du jour") && !html.includes("Comme nos clients") && !html.includes("Toute l&#x27;équipe") && !/📅|🆕|⭐|🎯|✉|🟢/.test(html.replace(/<script[\s\S]*?<\/script>/g, "")) && html.includes('data-testid="list-scope"') && html.includes("Toutes listes") && html.includes('data-testid="list-tier-filter"'), "Prospection : ni « Tâches du jour », ni « Comme nos clients », ni emojis ; menus Tier et Mes listes / Toutes listes");
    await prisma.company.deleteMany({ where: { id: { in: [green, today, reached, missed, old].map((c) => c.id) } } });
  }

  console.log("Prospecter : choix du Tier avant le cockpit, trois blocs avec ce qu'il y a à faire");
  {
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const stat = (html, t, k) => Number((html.match(new RegExp(`data-stat="${t}-${k}"[\\s\\S]*?(?:<dd[^>]*>|<strong[^>]*>)([\\d\\s\u202f\u00a0]+)<`))?.[1] ?? "").replace(/\D/g, ""));
    const before = await get("/prospecter");
    check(before.includes('data-testid="tier-chooser"') && ["T3", "T2", "T1"].every((t) => before.includes(`data-tier="${t}"`)) && before.includes("Petits marchands") && before.includes("Grandes enseignes"), "Prospecter : trois blocs, un par Tier");
    const small = await company("Choix Petit", { revenue: 300_000, contacts: [{ name: "Pia Petit", role: "Fondatrice", phone: "06 41 41 41 41", email: "pia@choixpetit.fr", isDecisionMaker: true, isPrimary: true }] });
    const big = await company("Choix Grand", { revenue: 50_000_000 });
    await act("refreshTiers");
    await task(small, "CALL", { cycleStage: "COLD_CALL" });
    await task(small, "EMAIL", { cycleStage: "MAIL_1" });
    await task(small, "LINKEDIN", { cycleStage: "LINKEDIN_1" });
    await task(big, "CALL", { cycleStage: "COLD_CALL" });
    const html = await get("/prospecter");
    check(stat(html, "T3", "CALL") === stat(before, "T3", "CALL") + 1 && stat(html, "T3", "EMAIL") === stat(before, "T3", "EMAIL") + 1 && stat(html, "T3", "MAIL_1") === stat(before, "T3", "MAIL_1") + 1 && stat(html, "T3", "LINKEDIN") === stat(before, "T3", "LINKEDIN") + 1 && stat(html, "T1", "CALL") === stat(before, "T1", "CALL") + 1, "blocs : appels, mails (dont Mail 1), LinkedIn comptés par Tier", JSON.stringify(["CALL", "EMAIL", "MAIL_1", "LINKEDIN"].map((k) => [k, stat(before, "T3", k), stat(html, "T3", k)]).concat([["T1", stat(before, "T1", "CALL"), stat(html, "T1", "CALL")]])));
    const cockpit = await get("/prospecter?tier=T3&canal=CALL");
    check(cockpit.includes(small.name) && !cockpit.includes(big.name) && cockpit.includes("tier=T3") && cockpit.includes('data-testid="cockpit-tier-switch"'), "cockpit : seulement le Tier choisi, gardé d'un canal à l'autre, avec de quoi en changer");
    check((await get("/prospecter?canal=CALL")).includes(big.name), "un lien vers un canal va droit au cockpit, tous Tiers confondus");
    await prisma.company.deleteMany({ where: { id: { in: [small.id, big.id] } } });
  }

  console.log("Cockpit Prospecter : sobre (pastilles neutres, pas de compteurs ni de choix d'équipe), la réponse s'affiche à la place du modèle de mail");
  {
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
    const co = await company("Cockpit Reponse", { contacts: [{ name: "Rita Reponse", role: "Gérante", phone: "06 51 51 51 51", email: "rita@cockpit.test", isDecisionMaker: true, isPrimary: true }] });
    await prisma.interaction.create({ data: { companyId: co.id, contactId: co.contacts[0].id, type: "EMAIL", subject: "Réponse reçue", content: "Réponse reçue de rita@cockpit.test : Bonjour, parlons-en mardi." } });
    const reply = await task(co, "EMAIL", { notes: "Réponse reçue de Rita Reponse : « Re: Votre site »" });
    const html = await get(`/prospecter?canal=EMAIL&focus=${reply.id}`);
    check(html.includes('data-testid="cockpit-reply"') && html.includes("parlons-en mardi") && html.includes("Répondre par mail") && !html.includes("Mail qui sera dans le brouillon"), "réponse du prospect : affichée à la place du modèle de mail, au-dessus de « Répondre par mail »");
    check(!html.includes("À faire :") && !html.includes("</strong> à traiter") && !html.includes("Ma file") && !html.includes("Toute l&#x27;équipe") && !html.includes('data-testid="day-goal"'), "cockpit : ni « À faire », ni compteurs, ni choix Ma file / Toute l'équipe");
    check(html.includes("pill-mono") && html.includes("ink-mono") && !/[\u{1F300}-\u{1FAFF}]/u.test(html), "cockpit : pastilles et chiffres neutres, aucun emoji");
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Ma journée : plus de sous-pages ni de soleil, agenda 8 h – 20 h dans la hauteur de l'écran");
  {
    const home = (await fetch(`${BASE}/`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(!home.includes("Toutes les tâches du jour") && !home.includes("Maintenant<") && !home.includes("☀") && !home.includes("space-nav-journee") && home.includes('data-testid="day-timeline"') && home.includes("100dvh"), "Ma journée : ni sous-navigation, ni soleil ; agenda à la hauteur de l'écran");
  }

  console.log("« J'ai fait… » : WhatsApp noté comme les autres canaux");
  {
    const co = await prisma.company.create({ data: { name: `${PREFIX}Jai Fait WhatsApp`, relevance: "VERY", status: "TO_CONTACT", contacts: { create: [{ name: "Nina Whats", phone: "06 12 34 56 78", isPrimary: true }] } } });
    const r = await act("recordCompanyOutcome", co.id, "WHATSAPP", "SENT", form({ note: "Envoyé depuis mon téléphone" }));
    const done = await prisma.calendarEntry.findFirst({ where: { companyId: co.id, type: "WHATSAPP", status: "DONE" } });
    check(r.ok && done?.outcome === "SENT", "« J'ai fait… » WhatsApp : message noté (tâche WhatsApp terminée « Message envoyé »)", JSON.stringify(r));
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Compte rendu de la semaine : Tri, Prospection, Clients, notes et améliorations à la main, PDF, envoi");
  {
    const week = ymd(new Date(Date.now() - ((new Date().getDay() + 6) % 7) * 86_400_000));
    const co = await prisma.company.create({ data: { name: `${PREFIX}Compte Rendu`, status: "TO_CONTACT" } });
    await act("triSetRelevance", co.id, "VERY");
    const page = async () => (await fetch(`${BASE}/semaine/rapport?s=${week}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    let html = await page();
    check(
      ["report-tri", "report-prospection", "report-clients", "report-improvements"].every((t) => html.includes(`data-testid="${t}"`)) &&
        html.includes("Pertinence donnée cette semaine") && !html.includes("Aucune fiche classée cette semaine.") && html.includes("Par canal") && html.includes("Grandes avancées") && html.includes("Calls reportés"),
      "compte rendu : parties Tri (fiche classée comptée), Prospection (par canal), Clients (avancées, calls reportés), Améliorations"
    );
    const semaine = await fetch(`${BASE}/semaine?s=${week}`, { headers: { cookie } }).then((r) => r.text());
    check(semaine.includes('data-testid="week-report-link"'), "Semaine : lien « Compte rendu de la semaine »");
    const note = await act("saveReportNote", week, "prospection", form({ text: "Note test du compte rendu" }));
    const added = await act("addReportImprovement", week, form({ text: "Amélioration test du compte rendu" }));
    html = await page();
    check(note.ok && added.ok && html.includes("Note test du compte rendu") && html.includes("Amélioration test du compte rendu"), "notes et améliorations ajoutées à la main, affichées dans le compte rendu");
    const pdf = await fetch(`${BASE}/semaine/rapport/pdf?s=${week}`, { headers: { cookie } });
    const bytes = Buffer.from(await pdf.arrayBuffer());
    const dl = await fetch(`${BASE}/semaine/rapport/pdf?s=${week}&download=1`, { headers: { cookie } });
    check(
      pdf.status === 200 && pdf.headers.get("content-type") === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-" && bytes.length > 3000 && /^attachment/.test(dl.headers.get("content-disposition") ?? ""),
      "PDF : affiché dans le navigateur, et téléchargeable",
      `${pdf.status} ${pdf.headers.get("content-type")} ${bytes.length}`
    );
    const sent = await act("sendWeekReport", week, form({ to: "vianney@parcel-ia.com" }));
    html = await page();
    const mail = (await fetch("http://localhost:54330/__control/sent").then((r) => r.json())).filter((m) => /^Compte rendu de la semaine/.test(m.decoded.headers.subject ?? "")).pop();
    const file = mail?.decoded.files.find((f) => f.type === "application/pdf");
    check(
      sent.ok && html.includes('data-testid="report-sent"') && /vianney@parcel-ia\.com/.test(mail?.decoded.headers.to ?? "") && file?.disposition === "attachment" && file.head.startsWith("%PDF") && /^compte-rendu-.*\.pdf$/.test(file.filename),
      "envoi à vianney@parcel-ia.com : PDF en pièce jointe, envoi noté sur le compte rendu",
      JSON.stringify([sent, mail?.decoded.headers.to, file])
    );
    const bad = await act("sendWeekReport", week, form({ to: "pas-une-adresse" }));
    check(!bad.ok, "adresse invalide refusée");
    const setting = await prisma.setting.findUnique({ where: { key: `compte-rendu:${week}` } });
    const imp = JSON.parse(setting.value).improvements.find((i) => i.text === "Amélioration test du compte rendu");
    await act("removeReportImprovement", week, imp.id);
    await act("saveReportNote", week, "prospection", form({ text: "" }));
    html = await page();
    check(!html.includes("Amélioration test du compte rendu") && !html.includes("Note test du compte rendu"), "amélioration retirée, note effacée");
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Commissaires aux comptes : jamais ajoutés comme contacts, ceux déjà présents retirés par la migration");
  {
    await prisma.company.deleteMany({ where: { name: { startsWith: `${PREFIX}CAC` } } });
    const a = await prisma.company.create({ data: { name: `${PREFIX}CAC A`, status: "TO_CONTACT" } });
    const cac = await prisma.contact.create({ data: { companyId: a.id, name: "Paul Audit", role: "Commissaire aux comptes titulaire", isPrimary: true, createdAt: new Date(Date.now() - 60_000) } });
    const boss = await prisma.contact.create({ data: { companyId: a.id, name: "Marie Gérante", role: "Gérante", createdAt: new Date(Date.now() - 30_000) } });
    const accountant = await prisma.contact.create({ data: { companyId: a.id, name: "Léa Compta", role: "Comptable" } });
    const todo = await prisma.calendarEntry.create({ data: { companyId: a.id, contactId: cac.id, type: "EMAIL", date: new Date() } });
    const note = await prisma.interaction.create({ data: { companyId: a.id, contactId: cac.id, type: "NOTE", content: "Échange avec le CAC" } });
    const b = await prisma.company.create({ data: { name: `${PREFIX}CAC B`, status: "TO_CONTACT", contacts: { create: [{ name: "Luc Compta", role: "COMMISSAIRE AUX COMPTES SUPPLÉANT", isPrimary: true }] } } });
    // La migration, rejouée telle quelle (sans danger : elle ne touche que les commissaires aux comptes).
    const sql = readFileSync(new URL("../prisma/migrations/20261104120000_remove_auditor_contacts/migration.sql", import.meta.url), "utf8").replace(/^--.*$/gm, "");
    for (const statement of sql.split(";").map((x) => x.trim()).filter(Boolean)) await prisma.$executeRawUnsafe(statement);
    const left = await prisma.contact.findMany({ where: { companyId: { in: [a.id, b.id] } } });
    check(
      left.length === 2 && left.find((c) => c.id === boss.id)?.isPrimary && left.some((c) => c.id === accountant.id) && !left.find((c) => c.id === accountant.id).isPrimary,
      "commissaires aux comptes retirés (« titulaire », « SUPPLÉANT » en majuscules), le plus ancien autre contact devient principal, le comptable reste",
      JSON.stringify(left.map((c) => [c.name, c.isPrimary]))
    );
    const [task, kept] = await Promise.all([prisma.calendarEntry.findUnique({ where: { id: todo.id } }), prisma.interaction.findUnique({ where: { id: note.id } })]);
    check(task?.contactId === boss.id && kept && kept.contactId === null, "sa tâche prévue passe au nouveau contact principal, ses échanges restent dans l'historique", JSON.stringify([task?.contactId, kept?.contactId]));
    await prisma.company.deleteMany({ where: { name: { startsWith: `${PREFIX}CAC` } } });
  }

  console.log("À contacter : recherche Pappers / annuaire sur la fiche, « rien trouvé » signalé");
  {
    await prisma.company.deleteMany({ where: { name: { in: ["Casambu", `${PREFIX}Introuvable Zq`] } } });
    const known = await prisma.company.create({ data: { name: "Casambu", relevance: "VERY", status: "TO_CONTACT", contacts: { create: [{ name: "Standard", phone: "0145000000", isPrimary: true }] } } });
    const unknown = await prisma.company.create({ data: { name: `${PREFIX}Introuvable Zq`, relevance: "MEDIUM", status: "TO_CONTACT" } });
    const a = await act("triCompleteFiche", known.id);
    const after = await prisma.company.findUnique({ where: { id: known.id }, include: { contacts: true } });
    const bosses = after.contacts.filter((c) => c.isDecisionMaker).map((c) => c.name);
    check(
      a.ok && a.result.registry === "found" && after.siren === "900315151" && after.city === "Paris" && after.registryCheckedAt && bosses.length === 1 && bosses[0] === "Oriana Peel" && !after.contacts.find((c) => c.name === "Standard").isDecisionMaker,
      "fiche trouvée : SIREN, ville et dirigeant (personne, pas la holding) ajoutés, contacts existants gardés",
      JSON.stringify([a, after.siren, after.city, bosses])
    );
    const again = await act("triCompleteFiche", known.id);
    check(again.ok && (await prisma.contact.count({ where: { companyId: known.id } })) === 2, "deuxième recherche : pas de dirigeant en double");
    const b = await act("triCompleteFiche", unknown.id);
    const miss = await prisma.company.findUnique({ where: { id: unknown.id } });
    check(b.ok && b.result.registry === "none" && miss.registryCheckedAt && !miss.siren, "fiche introuvable : notée « rien trouvé » (à compléter à la main)", JSON.stringify(b));
    const fiche = await fetch(`${BASE}/companies/${unknown.id}`, { headers: { cookie } }).then((r) => r.text());
    check(fiche.includes('data-testid="registry-none"') && fiche.includes("Chercher sur Pappers"), "fiche entreprise : « Pappers : rien trouvé » avec le lien de recherche");
    const tri = await fetch(`${BASE}/tri?mode=contacts&relevance=MEDIUM`, { headers: { cookie } }).then((r) => r.text());
    check(tri.includes('data-testid="tri-relevance-filter"') && tri.includes(`${PREFIX}Introuvable Zq`) && !tri.includes(">Casambu<"), "À contacter : filtre par pertinence (Moyennement seulement)");
    await prisma.company.deleteMany({ where: { id: { in: [known.id, unknown.id] } } });
  }

  console.log("À contacter : lien Pappers collé à la main → SIREN enregistré et fiche remplie depuis l'annuaire");
  {
    const co = await prisma.company.create({ data: { name: `${PREFIX}Pappers Main`, relevance: "VERY", status: "TO_CONTACT" } });
    const auto = await act("triCompleteFiche", co.id);
    check(auto.ok && auto.result.registry === "none", "recherche automatique : rien trouvé (nom inconnu de l'annuaire)");
    const bad = await act("triSetPappers", co.id, "pas un lien");
    check(!bad.ok && /non reconnu/.test(bad.error), "lien non reconnu : refusé avec un exemple");
    const r = await act("triSetPappers", co.id, "https://www.pappers.fr/entreprise/casambu-900315151");
    const after = await prisma.company.findUnique({ where: { id: co.id }, include: { contacts: true } });
    check(
      r.ok && r.result.registry === "found" && !r.result.warning && after.siren === "900315151" && after.legalName === "Casambu" && after.city === "Paris" && after.contacts.some((c) => c.name === "Oriana Peel" && c.isDecisionMaker),
      "lien Pappers : SIREN enregistré, raison sociale, ville et dirigeant remplis",
      JSON.stringify([r, after.siren, after.legalName, after.city])
    );
    check(after.revenue === 152000 && after.netIncome === 9000 && after.netIncomeYear === "2023", "CA publié : le résultat net publié est repris à côté", JSON.stringify([after.revenue, after.netIncome, after.netIncomeYear]));
    const fiche = (await fetch(`${BASE}/companies/${co.id}`, { headers: { cookie } }).then((x) => x.text())).replace(/<!-- -->/g, "");
    check(fiche.includes("Chiffre d&#x27;affaires") && fiche.includes("Résultat net") && fiche.includes("(2023)"), "fiche : chiffre d'affaires et résultat net affichés côte à côte");
    const noCa = await prisma.company.create({ data: { name: `${PREFIX}Sans CA`, relevance: "VERY", status: "TO_CONTACT" } });
    const rn = await act("triSetPappers", noCa.id, "443061841");
    const net = await prisma.company.findUnique({ where: { id: noCa.id } });
    const netPage = await fetch(`${BASE}/companies/${noCa.id}`, { headers: { cookie } }).then((x) => x.text());
    check(
      rn.ok && net.revenue === null && net.netIncome === -12000 && net.netIncomeYear === "2023" && netPage.includes("Résultat net") && netPage.includes("−12 k€ (2023)"),
      "pas de CA publié : résultat net de la dernière année repris et affiché à la place du CA",
      JSON.stringify([rn.error, net.revenue, net.netIncome, net.netIncomeYear])
    );
    await prisma.company.delete({ where: { id: noCa.id } });
    const unknown = await act("triSetPappers", co.id, "732829320");
    check(unknown.ok && unknown.result.siren === "732829320" && /pas de fiche/.test(unknown.result.warning ?? ""), "SIREN absent de l'annuaire : enregistré, avec un avertissement", JSON.stringify(unknown));
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Fiche › Informations : lien Pappers à copier, lien collé = fiche mise à jour depuis l'annuaire (le lien collé fait foi)");
  {
    const co = await company("Pappers Fiche", { sector: "Mode & accessoires", siren: "123456789", legalName: "Ancienne Raison", city: "Lyon", revenue: 999999, revenueYear: "2020" });
    const page = (await fetch(`${BASE}/companies/${co.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(page.includes('data-testid="pappers-link"') && page.includes("pappers.fr/entreprise/123456789"), "fiche › Informations : lien Pappers de l'entreprise et case pour coller le bon lien");
    const r = await act("triSetPappers", co.id, "https://www.pappers.fr/entreprise/casambu-900315151");
    const a = await prisma.company.findUnique({ where: { id: co.id } });
    check(
      r.ok && a.siren === "900315151" && a.legalName === "Casambu" && a.city === "Paris" && a.revenue === 152000 && a.sector === "Mode & accessoires" && r.result.filled.includes("legalName"),
      "lien collé : SIREN, raison sociale, ville et CA remplacés par ceux de l'annuaire ; le secteur choisi dans le CRM reste",
      JSON.stringify([r.error, a.siren, a.legalName, a.city, a.revenue, a.sector])
    );
    await act("triSetPappers", co.id, "443061841");
    const b = await prisma.company.findUnique({ where: { id: co.id } });
    check(b.siren === "443061841" && b.revenue === null && b.revenueYear === null && b.netIncome === -12000, "autre lien sans CA publié : l'ancien CA disparaît, le résultat net de la nouvelle entreprise s'affiche", JSON.stringify([b.revenue, b.netIncome]));
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("À contacter : SIREN lu dans les mentions légales (même dans le n° de TVA, page PrestaShop par défaut), fiche remplie par Pappers, secteur déduit");
  {
    const co = await prisma.company.create({ data: { name: `${PREFIX}Atelier Velo`, website: "http://localhost:54334", relevance: "VERY", status: "TO_CONTACT" } });
    const r = await act("triCompleteFiche", co.id);
    const f = await prisma.company.findUnique({ where: { id: co.id }, include: { contacts: true } });
    check(
      r.ok && f.siren === "812345676" && r.result.registry === "found" && f.legalName === "Atelier Velo Test" && f.city === "Lyon" && f.revenue === 420000 && f.contacts.some((c) => c.name === "Marc Dupont" && c.isDecisionMaker),
      "SIREN trouvé dans le n° de TVA des mentions légales, fiche remplie par Pappers (raison sociale, ville, CA, dirigeant)",
      JSON.stringify([r.error, f.siren, f.legalName, f.city, f.revenue])
    );
    check(f.sector === "Sport & outdoor" && r.result.sector === "Sport & outdoor", "secteur déduit du site et renvoyé à la carte", JSON.stringify([f.sector, r.result?.sector]));
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("À contacter : mentions légales du site → contact « Contact » (email, numéro) et SIREN ; la fiche reste à contacter ; rien trouvé signalé");
  {
    await prisma.company.deleteMany({ where: { name: { startsWith: `${PREFIX}Mentions` } } });
    const mk = (k, website) => prisma.company.create({ data: { name: `${PREFIX}Mentions ${k}`, website, relevance: "VERY", status: "TO_CONTACT" } });
    const [w, p, v] = await Promise.all([mk("Woo", "http://localhost:54332"), mk("Presta", "http://localhost:54333"), mk("Vide", "http://localhost:54331")]);
    const rw = await act("triCompleteFiche", w.id);
    const woo = await prisma.company.findUnique({ where: { id: w.id }, include: { contacts: true } });
    const legal = woo.contacts.find((c) => c.role === "Mentions légales");
    check(
      rw.ok && rw.result.legal === "found" && legal?.name === "Contact" && legal.email === "contact@casambu.fr" && legal.phone === "01 23 45 67 89" && !legal.email2 && !legal.phone2 && woo.siren === "900315151" && woo.legalFound === true,
      "mentions légales : contact « Contact » avec l'email et le numéro de l'éditeur (pas ceux de l'hébergeur), SIREN noté",
      JSON.stringify([rw.result?.legal, legal, woo.siren])
    );
    const again = await act("triCompleteFiche", w.id);
    check(again.ok && (await prisma.contact.count({ where: { companyId: w.id, role: "Mentions légales" } })) === 1 && (await prisma.contact.count({ where: { companyId: w.id } })) === woo.contacts.length, "deuxième passage : aucun doublon");
    const rp = await act("triCompleteFiche", p.id);
    const presta = await prisma.contact.findFirst({ where: { companyId: p.id, role: "Mentions légales" } });
    check(rp.ok && presta?.email === "bonjour@velo-passion.fr" && presta.phone === "06 12 34 56 78", "email masqué par Cloudflare retrouvé, mobile au format 06", JSON.stringify(presta));
    const rv = await act("triCompleteFiche", v.id);
    const vide = await prisma.company.findUnique({ where: { id: v.id }, include: { contacts: true } });
    check(rv.ok && rv.result.legal === "none" && vide.legalFound === false && vide.contacts.length === 0, "site sans email ni numéro : rien créé, noté « rien trouvé »");
    const fiche = await fetch(`${BASE}/companies/${v.id}`, { headers: { cookie } }).then((r) => r.text());
    check(fiche.includes('data-testid="legal-none"'), "fiche entreprise : « Mentions légales : aucun email ni téléphone trouvé »");
    const triAll = await fetch(`${BASE}/tri?mode=contacts`, { headers: { cookie } }).then((r) => r.text());
    const triPhone = await fetch(`${BASE}/tri?mode=contacts&gap=phone`, { headers: { cookie } }).then((r) => r.text());
    check(
      [w, p, v].every((c) => triAll.includes(c.name)) && triPhone.includes(p.name),
      "les fiches restent dans « À contacter » (le 06 des mentions légales ne compte pas : il manque toujours un mobile de personne)"
    );
    await prisma.company.deleteMany({ where: { id: { in: [w.id, p.id, v.id] } } });
  }

  console.log("Import d'une liste de sites e-commerce : fiches créées, SIREN retrouvé (mentions légales, annuaire, Pappers), fiches complétées");
  {
    const sites = ["http://localhost:54331", "http://localhost:54332", "http://localhost:54333"];
    await prisma.company.deleteMany({ where: { OR: sites.map((w) => ({ website: { startsWith: w } })) } });
    // Simple liste de sites, sans en-tête, comme un export d'outil de veille.
    const imp = await act("importCompaniesCsv", form({ file: { __file: { name: "sites.csv", content: `${sites.join("\n")}\n` } } }));
    const created = await prisma.company.findMany({ where: { website: { in: sites } }, orderBy: { website: "asc" } });
    check(imp.ok && /imported=3/.test(imp.redirect ?? "") && created.length === 3 && created.every((c) => c.enrichedAt === null), "liste de sites sans en-tête : 3 fiches créées (nom provisoire tiré du site)", JSON.stringify([imp, created.map((c) => c.name)]));
    const page = await fetch(`${BASE}/companies`, { headers: { cookie } }).then((r) => r.text());
    check(page.includes("Recherche des infos des fiches…"), "liste des entreprises : bandeau de progression de l'enrichissement");
    let left = 1;
    for (let i = 0; i < 6 && left > 0; i++) {
      await fetch(`${BASE}/api/enrich`, { method: "POST", headers: { cookie } });
      left = await prisma.company.count({ where: { website: { in: sites }, enrichedAt: null } });
    }
    const [shop, woo, presta] = await Promise.all(sites.map((w) => prisma.company.findFirst({ where: { website: w }, include: { contacts: true } })));
    check(woo.siren === "900315151" && woo.legalName === "Casambu" && woo.contacts.some((c) => c.isDecisionMaker) && woo.cms === "WOOCOMMERCE" && !/localhost/i.test(woo.name), "SIREN trouvé dans les mentions légales du site, fiche complétée (annuaire, dirigeant, CMS, vrai nom)", JSON.stringify(woo));
    check(shop.siren === "900315151" && shop.name === "Casambu" && shop.city === "Paris", "SIREN retrouvé par le nom affiché du site (annuaire, nom identique)", JSON.stringify([shop.name, shop.siren, shop.city]));
    check(presta.siren === "732829320" && presta.name === "Ma Boutique", "SIREN retrouvé par Pappers (nom identique seulement, l'homonyme est écarté)", JSON.stringify([presta.name, presta.siren]));
    await prisma.company.deleteMany({ where: { id: { in: [shop.id, woo.id, presta.id] } } });
  }

  console.log("Plateforme PrestaShop : choisie à l'import, changée en masse, filtre « Plateforme » du Tri");
  {
    const sites = ["http://localhost:54331", "http://localhost:54332"];
    await prisma.company.deleteMany({ where: { OR: sites.map((w) => ({ website: { startsWith: w } })) } });
    const imp = await act("importCompaniesCsv", form({ cms: "PRESTASHOP", file: { __file: { name: "presta.csv", content: `${sites.join("\n")}\n` } } }));
    await fetch(`${BASE}/api/enrich`, { method: "POST", headers: { cookie } });
    const rows = await prisma.company.findMany({ where: { website: { in: sites } } });
    check(imp.ok && rows.length === 2 && rows.every((c) => c.cms === "PRESTASHOP"), "import « Toutes en PrestaShop » : plateforme gardée même après l'analyse du site", JSON.stringify(rows.map((c) => [c.website, c.cms])));
    const bulk = await act("bulkSetCms", { ids: [rows[0].id] }, "SHOPIFY");
    const after = await prisma.company.findUnique({ where: { id: rows[0].id } });
    check(bulk.ok && bulk.result.changed === 1 && after.cms === "SHOPIFY", "action groupée : plateforme changée", JSON.stringify([bulk, after.cms]));
    const bad = await act("bulkSetCms", { ids: [rows[0].id] }, "toString");
    check(!bad.ok, "plateforme inconnue refusée");
    await prisma.company.updateMany({ where: { id: { in: rows.map((c) => c.id) } }, data: { cms: "PRESTASHOP", relevance: null } });
    const presta = await fetch(`${BASE}/tri?mode=presta`, { headers: { cookie } }).then((r) => r.text());
    const shopify = await fetch(`${BASE}/tri?mode=shopify`, { headers: { cookie } }).then((r) => r.text());
    check(presta.includes("PrestaShop") && rows.some((c) => presta.includes(c.name)), "onglet PrestaShop du Tri : les fiches importées apparaissent");
    check(!rows.some((c) => shopify.includes(`>${c.name}<`)), "onglet Shopify du Tri : elles n'apparaissent pas");
    // À score égal (même secteur inventé, mêmes données), la plus récente passe d'abord ; le filtre isole ces deux fiches des autres boutiques PrestaShop.
    await prisma.company.updateMany({ where: { id: { in: rows.map((c) => c.id) } }, data: { sector: "ZZ Flow Presta" } });
    const newest = await prisma.company.update({ where: { id: rows[1].id }, data: { createdAt: new Date(Date.now() + 60_000) } });
    const view = await fetch(`${BASE}/tri?mode=presta&sector=${encodeURIComponent("ZZ Flow Presta")}`, { headers: { cookie } }).then((r) => r.text());
    // Seule la carte affichée (la première) porte le lien de son site.
    check(view.includes("Les boutiques PrestaShop sans critère de pertinence") && rows.some((c) => view.includes(`href="${c.website}/"`)), "onglet PrestaShop du Tri : la boutique affichée porte le lien de son site", newest.name);
    await prisma.company.deleteMany({ where: { id: { in: rows.map((c) => c.id) } } });
  }

  console.log("Tri : onglets Shopify / PrestaShop / À contacter, règles (2 emails + 1 mobile 06/07) et chiffres cohérents");
  {
    const mail = (n) => `${n}@tri.test`;
    const mk = (name, relevance, cms, contacts, extra = {}) => company(name, { relevance, cms, status: "TO_CONTACT", contacts, ...extra });
    const fx = {
      shopify: await mk("TriShopifyNew", null, "SHOPIFY", []),
      presta: await mk("TriPrestaNew", null, "PRESTASHOP", []),
      woo: await mk("TriWooNew", null, "WOOCOMMERCE", []),
      noCms: await mk("TriNoCmsNew", null, null, []),
      complete: await mk("TriComplete", "VERY", "SHOPIFY", [{ name: "A", email: mail("a1"), email2: mail("a2"), phone: "06 12 34 56 78", isPrimary: true }]),
      intl: await mk("TriIntlMobile", "VERY", "PRESTASHOP", [{ name: "B", email: mail("b1"), email2: mail("b2"), phone: "+33 7 12 34 56 78", isPrimary: true }]),
      twoContacts: await mk("TriTwoContacts", "MEDIUM", "SHOPIFY", [{ name: "C", email: mail("c1"), phone: "01 23 45 67 89", isPrimary: true }, { name: "D", email: mail("c2"), phone2: "07 98 76 54 32" }]),
      landline: await mk("TriLandlineOnly", "VERY", "SHOPIFY", [{ name: "E", email: mail("e1"), email2: mail("e2"), phone: "01 23 45 67 89", isPrimary: true }]),
      oneEmail: await mk("TriOneEmail", "EXTREMELY", "PRESTASHOP", [{ name: "F", email: mail("f1"), phone: "06 11 22 33 44", isPrimary: true }]),
      sameEmail: await mk("TriSameEmail", "MEDIUM", null, [{ name: "G", email: mail("g1"), isPrimary: true, phone: "06 55 44 33 22" }, { name: "H", email: mail("g1").toUpperCase() }]),
      nothing: await mk("TriNothing", "MEDIUM", "WOOCOMMERCE", []),
      low: await mk("TriLowArchived", "LOW", "SHOPIFY", []),
      // Déjà prospectées ou plus des prospects : jamais dans « À contacter » même sans contact.
      lost: await mk("TriLostCompany", "VERY", "SHOPIFY", [], { status: "LOST" }),
      following: await mk("TriFollowing", "VERY", "SHOPIFY", [], { status: "DEMO_SCHEDULED" }),
      mailed: await mk("TriAlreadyMailed", "VERY", "SHOPIFY", []),
      planned: await mk("TriTaskPlanned", "VERY", "PRESTASHOP", []),
      onHold: await mk("TriOnHold", "VERY", "SHOPIFY", [], { status: "ON_HOLD" }),
    };
    await task(fx.mailed, "EMAIL", { status: "DONE", date: day(-2), completedAt: day(-2) });
    await task(fx.planned, "CALL", { date: day(5) });
    const get = (url) => fetch(`${BASE}${url}`, { headers: { cookie } }).then((r) => r.text());
    const num = (v) => Number(String(v ?? "").replace(/[\s\u202f\u00a0]/g, ""));
    const tab = (html, label) => { const m = html.match(new RegExp(`${label}<span[^>]*>([\\d\\s\u202f\u00a0]+)<`)); return m ? num(m[1]) : null; };
    const tous = (html) => num((html.match(/Tous <span[^>]*>([\d\s\u202f\u00a0]+)</) ?? [])[1]);
    // Les fiches de la file sont dans le code de la page (noms uniques) : on cherche le nom.
    const inList = (html, f) => html.includes(f.name);

    // Onglets de plateforme : seulement les fiches sans pertinence de la plateforme
    const shopifyHtml = await get("/tri?mode=shopify");
    const prestaHtml = await get("/tri?mode=presta");
    const autresHtml = await get("/tri?mode=autres");
    check(inList(shopifyHtml, fx.shopify) && !inList(shopifyHtml, fx.presta) && !inList(shopifyHtml, fx.woo) && !inList(shopifyHtml, fx.complete), "onglet Shopify : les fiches Shopify sans pertinence seulement");
    check(inList(prestaHtml, fx.presta) && !inList(prestaHtml, fx.shopify) && !inList(prestaHtml, fx.woo), "onglet PrestaShop : les fiches PrestaShop sans pertinence seulement");
    check(inList(autresHtml, fx.woo) && inList(autresHtml, fx.noCms) && !inList(autresHtml, fx.shopify) && !inList(autresHtml, fx.presta), "onglet Autres (autre plateforme ou inconnue) : aucune fiche sans pertinence n'est sans onglet");
    check(!inList(shopifyHtml, fx.low) && !inList(shopifyHtml, fx.twoContacts), "fiches déjà classées : plus dans les onglets de plateforme");

    // À contacter : toutes plateformes, déjà classées (hors « Peu »), moins de 2 emails ou pas de mobile
    const contactsHtml = await get("/tri?mode=contacts");
    const want = { oneEmail: true, landline: true, twoContacts: false, complete: false, intl: false, sameEmail: true, nothing: true, low: false, lost: false, following: false, mailed: false, planned: false, onHold: false };
    for (const [k, expected] of Object.entries(want)) check(inList(contactsHtml, fx[k]) === expected, `À contacter : ${fx[k].name} ${expected ? "est dans la liste" : "n'est pas dans la liste"}`);
    check(["oneEmail", "landline", "nothing"].every((k) => inList(contactsHtml, fx[k])) && !inList(contactsHtml, fx.shopify) && !inList(contactsHtml, fx.presta), "À contacter : Shopify, PrestaShop ou autres, mais jamais une fiche sans pertinence");
    const gapPhone = await get("/tri?mode=contacts&gap=phone");
    const gapEmail = await get("/tri?mode=contacts&gap=email");
    check(inList(gapPhone, fx.landline) && !inList(gapPhone, fx.oneEmail) && inList(gapEmail, fx.oneEmail) && !inList(gapEmail, fx.landline), "À contacter : « Mobile 06/07 » = sans mobile, « Emails » = moins de 2 emails");

    // Chiffres : pastilles = vérité en base = « Tous » de chaque onglet ; la somme des trois onglets de plateforme = les fiches sans pertinence
    const isMobile = (p) => !!p && /^(\+33|0033|33|0)[67]\d{7,}/.test(p.replace(/[^\d+]/g, ""));
    // Classées (hors « Peu »), jamais contactées (mêmes règles que NEVER_CONTACTED : statut À contacter / À appeler, aucune tâche de prospection prévue ou faite, aucun échange noté).
    const rated = await prisma.company.findMany({
      where: {
        AND: [
          { relevance: { not: null } },
          { relevance: { not: "LOW" } },
          { status: { in: ["TO_CONTACT", "TO_CALL"] } },
          {
            OR: [
              {
                AND: [
                  { calendarEntries: { none: { type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN"] }, status: { in: ["PLANNED", "DONE"] } } } },
                  { interactions: { none: { OR: [{ type: { in: ["CALL", "EMAIL", "MEETING"] } }, { subject: { in: ["LinkedIn", "WhatsApp"] } }] } } },
                ],
              },
              // ou fiche qui attend une nouvelle adresse (mail non remis / adresse invalide retirée)
              { interactions: { some: { OR: [{ content: { startsWith: "Mail non remis à " } }, { content: { startsWith: "Adresse invalide" } }] } } },
            ],
          },
        ],
      },
      include: { contacts: true },
    });
    const missing = rated.filter((c) => {
      const emails = new Set(c.contacts.flatMap((k) => [k.email, k.email2]).filter((m) => m?.trim()).map((m) => m.trim().toLowerCase()));
      const mobiles = c.contacts.flatMap((k) => [k.phone, k.phone2]).filter(isMobile).length;
      return emails.size < 2 || mobiles < 1;
    }).length;
    const [nShop, nPresta, nAutres, nUnrated] = await Promise.all([
      prisma.company.count({ where: { relevance: null, cms: "SHOPIFY" } }),
      prisma.company.count({ where: { relevance: null, cms: "PRESTASHOP" } }),
      prisma.company.count({ where: { relevance: null, OR: [{ cms: null }, { cms: { notIn: ["SHOPIFY", "PRESTASHOP"] } }] } }),
      prisma.company.count({ where: { relevance: null } }),
    ]);
    check(tab(shopifyHtml, "Shopify") === nShop && tab(shopifyHtml, "PrestaShop") === nPresta && tab(shopifyHtml, "Autres") === nAutres && tab(shopifyHtml, "À contacter") === missing, "pastilles des onglets = nombre de fiches en base", JSON.stringify([tab(shopifyHtml, "Shopify"), nShop, tab(shopifyHtml, "PrestaShop"), nPresta, tab(shopifyHtml, "Autres"), nAutres, tab(shopifyHtml, "À contacter"), missing]));
    check(nShop + nPresta + nAutres === nUnrated, "Shopify + PrestaShop + Autres = toutes les fiches sans pertinence", JSON.stringify([nShop, nPresta, nAutres, nUnrated]));
    check(tous(shopifyHtml) === nShop && tous(prestaHtml) === nPresta && tous(autresHtml) === nAutres && tous(contactsHtml) === missing, "« Tous » de chaque onglet = sa pastille", JSON.stringify([tous(shopifyHtml), tous(prestaHtml), tous(autresHtml), tous(contactsHtml)]));
    const sector = await prisma.company.update({ where: { id: fx.oneEmail.id }, data: { sector: "TriSecteur" } });
    const filtered = await get(`/tri?mode=contacts&sector=${sector.sector}`);
    check(tous(filtered) === 1 && tab(filtered, "À contacter") === missing, "filtre secteur : « Tous » suit le filtre, la pastille de l'onglet reste le total de l'onglet", JSON.stringify([tous(filtered), tab(filtered, "À contacter"), missing]));
    // Tableau de bord : mêmes chiffres que les onglets du Tri, et le tri du jour se voit dans l'activité
    const dash = await get("/tableau-de-bord");
    const stat = (html, k) => { const m = html.match(new RegExp(`data-stat="${k}"[^>]*>([\\d\\s\u202f\u00a0]+|·)<`)); return m ? num(m[1] === "·" ? "0" : m[1]) : null; };
    check(dash.includes(">Qualité des fiches</h1>") && stat(dash, "tri-shopify") === nShop && stat(dash, "tri-presta") === nPresta && stat(dash, "tri-contacts") === missing, "tableau de bord : « à trier » et « à contacter » = pastilles du Tri", JSON.stringify([stat(dash, "tri-shopify"), nShop, stat(dash, "tri-presta"), nPresta, stat(dash, "tri-contacts"), missing]));
    const gaps = [stat(dash, "gap-phone"), stat(dash, "gap-email"), stat(dash, "gap-both")];
    check(gaps.every((g) => g !== null) && stat(dash, "to-sort") === nUnrated && gaps[0] + gaps[1] - gaps[2] === missing, "tableau de bord : « ce qui manque » (mobile, emails, les deux) se recoupe avec le total", JSON.stringify([gaps, missing]));
    const cmsRows = await prisma.company.groupBy({ by: ["cms"], _count: true });
    check(cmsRows.every((g) => stat(dash, `cms-${g.cms ?? "none"}-total`) === g._count), "tableau de bord : fiches par plateforme = base", JSON.stringify(cmsRows.map((g) => [g.cms, g._count, stat(dash, `cms-${g.cms ?? "none"}-total`)])));
    const sortedBefore = stat(dash, "sorted-0");
    const rate = await act("triSetRelevance", fx.shopify.id, "VERY");
    const dash2 = await get("/tableau-de-bord");
    check(rate.ok && stat(dash2, "sorted-0") === sortedBefore + 1 && stat(dash2, "tri-shopify") === nShop - 1, "tableau de bord : une fiche triée apparaît dans l'activité du jour et sort des fiches à trier", JSON.stringify([sortedBefore, stat(dash2, "sorted-0"), nShop, stat(dash2, "tri-shopify")]));
    // Ancien lien ou onglet absent : on ouvre le premier onglet qui a des fiches
    const legacy = await get("/tri?mode=relevance");
    check(legacy.includes("Shopify") && legacy.includes("À contacter"), "ancien lien « mode=relevance » : la page s'ouvre sur un onglet valide");
    await prisma.company.deleteMany({ where: { id: { in: Object.values(fx).map((c) => c.id) } } });
  }

  console.log("Tableau de bord : travail fait dans « À contacter » (aujourd'hui, 7 et 30 derniers jours)");
  {
    const num = (v) => Number(String(v ?? "").replace(/[\s  ]/g, ""));
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const stat = (html, k) => { const m = html.match(new RegExp(`data-stat="${k}"[^>]*>([\\d\\s  ]+|·)<`)); return m ? num(m[1] === "·" ? "0" : m[1]) : null; };
    const KEYS = ["out", "pushed", "fiches", "contacts", "deciders", "emails", "mobiles", "linkedin"];
    const PERIODS = ["day", "7d", "30d"];
    const read = async () => { const html = await get("/tableau-de-bord"); return Object.fromEntries(KEYS.flatMap((k) => PERIODS.map((p) => [`${k}-${p}`, stat(html, `ac-${k}-${p}`)]))); };
    const before = await read();
    // Fiches importées hier, travaillées aujourd'hui dans À contacter.
    const full = await company("AC Complète", { status: "TO_CONTACT", cms: "SHOPIFY", contacts: [], createdAt: day(-1) });
    const dora = await act("triAddContact", full.id, form({ name: "Dora Décideuse", email: "dora@acstats.test", phone: "06 12 34 56 78", isDecisionMaker: "on" }));
    const eli = await act("triAddContact", full.id, form({ name: "Eli Fixe", phone: "01 23 45 67 89" }));
    await act("triSaveContactDetail", eli.result.id, "linkedin", "linkedin.com/in/eli-acstats");
    await act("triSaveContactDetail", eli.result.id, "email", "eli@acstats.test");
    const pushed = await company("AC Terminée", { status: "TO_CONTACT", cms: "SHOPIFY", contacts: [], createdAt: day(-1) });
    await act("triAddContact", pushed.id, form({ name: "Fanny", email: "fanny@acstats.test" }));
    await act("triNoMoreContacts", pushed.id, true);
    // Contact ajouté il y a 3 jours, son email trouvé aujourd'hui : compté aujourd'hui, et une seule fois sur 7 et 30 jours (avec le contact).
    const old = await company("AC Ancienne", { status: "TO_CONTACT", cms: "SHOPIFY", contacts: [], createdAt: day(-10) });
    const gus = await prisma.contact.create({ data: { companyId: old.id, name: "Gus Ancien", createdAt: day(-3) } });
    await act("triSaveContactDetail", gus.id, "email", "gus@acstats.test");
    // Email lu automatiquement dans les mentions légales : pas compté.
    await prisma.contact.create({ data: { companyId: old.id, name: "Contact", role: "Mentions légales", email: "legal@acstats.test", createdAt: day(-10) } });
    await prisma.activity.create({ data: { kind: "contact", action: "update", companyId: old.id, summary: "Contact Contact modifié : Email", changes: [{ field: "Email", before: null, after: "legal@acstats.test" }] } });
    const after = await read();
    const delta = Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - before[k]]));
    const want = { out: 2, pushed: 1, fiches: 3, contacts: 3, deciders: 1, emails: 4, mobiles: 1, linkedin: 1 };
    const wantFor = (k, p) => (k === "contacts" && p !== "day" ? 4 : want[k]);
    check(
      dora.ok && eli.ok && PERIODS.every((p) => KEYS.every((k) => delta[`${k}-${p}`] === wantFor(k, p))),
      "tableau de bord › À contacter : fiches passées en prospection (dont « Terminé »), fiches travaillées, contacts, décideurs, emails, mobiles et LinkedIn trouvés, sur la journée, 7 et 30 jours (sans double compte)",
      JSON.stringify(delta)
    );
    await prisma.company.deleteMany({ where: { id: { in: [full.id, pushed.id, old.id] } } });
  }

  console.log("Score de pertinence Parcel : exemples chiffrés, garde-fous, suggestion et ordre du Tri");
  {
    const base = { revenue: null, size: null, cms: "SHOPIFY" };
    const cases = [
      ["vélos (petit catalogue, cher, très visité)", { ...base, sector: "Sport & outdoor", name: "Velo Pro", productCount: 40, avgPrice: 1400, monthlyVisits: 35000, revenue: 1.5e6 }, 85, "EXTREMELY"],
      ["high-tech à 15 000 visites : pas d'Extrêmement", { ...base, sector: "High-tech & électronique", productCount: 25, avgPrice: 1200, monthlyVisits: 15000 }, 75, "VERY"],
      ["cosmétiques", { ...base, sector: "Beauté & cosmétique", productCount: 80, avgPrice: 45, monthlyVisits: 12000 }, 64, "VERY"],
      ["animalerie", { ...base, sector: "Animaux", productCount: 2000, avgPrice: 25, monthlyVisits: 30000 }, 71, "VERY"],
      ["pièces auto", { ...base, cms: "PRESTASHOP", sector: "Auto & moto", productCount: 5000, avgPrice: 60, monthlyVisits: 80000 }, 70, "VERY"],
      ["meubles design : plafond Moyennement", { ...base, sector: "Maison & déco", name: "Meubles design", productCount: 3000, avgPrice: 450, monthlyVisits: 90000 }, 59, "MEDIUM"],
      ["bijoutier : Peu", { ...base, sector: "Bijoux & montres", productCount: 150, avgPrice: 120, monthlyVisits: 8000 }, 23, "LOW"],
      ["high-tech sans visiteurs : plafond Peu", { ...base, sector: "High-tech & électronique", productCount: 25, avgPrice: 80, monthlyVisits: 600 }, 29, "LOW"],
      // Sévérité : ce qui était « Moyennement » et ne le mérite pas
      ["épicerie moyenne (300 produits, 6 000 visites) : Peu", { ...base, sector: "Alimentation & boissons", productCount: 300, avgPrice: 30, monthlyVisits: 6000 }, 39, "LOW"],
      ["culture et loisirs (400 produits, 12 000 visites) : Peu", { ...base, sector: "Culture, jeux & loisirs", productCount: 400, avgPrice: 25, monthlyVisits: 12000 }, 43, "LOW"],
      ["cosmétiques à 4 000 visites : Peu (trop peu de visiteurs)", { ...base, sector: "Beauté & cosmétique", productCount: 400, avgPrice: 40, monthlyVisits: 4000 }, 44, "LOW"],
      ["vélos à 4 000 visites : au mieux Moyennement", { ...base, sector: "Sport & outdoor", productCount: 40, avgPrice: 1400, monthlyVisits: 4000 }, 59, "MEDIUM"],
    ];
    for (const [label, input, score, level] of cases) {
      const r = scoreCompany(input);
      check(r.score === score && r.level === level && r.confidence === "high", `score : ${label} = ${score} (${level})`, JSON.stringify([r.score, r.level, r.confidence]));
    }
    const blank = scoreCompany({ sector: null, productCount: null, avgPrice: null, monthlyVisits: null, cms: null, revenue: null, size: null });
    check(blank.confidence === "low" && blank.reviewOnly && blank.missing.length === 4, "score : sans aucune donnée, confiance faible et « à vérifier » (jamais « Peu » présélectionné)", JSON.stringify(blank));
    const unknownVisits = scoreCompany({ ...base, sector: "Sport & outdoor", productCount: 6000, avgPrice: 900, monthlyVisits: null });
    check(unknownVisits.score <= 79 && unknownVisits.level !== "EXTREMELY", "score : visites inconnues, jamais « Extrêmement »", JSON.stringify([unknownVisits.score, unknownVisits.level]));
    const fewProducts = scoreCompany({ ...base, sector: "Beauté & cosmétique", productCount: 12, avgPrice: 40, monthlyVisits: 60000 });
    check(fewProducts.level !== "LOW", "score : peu de produits mais très visité : pas écarté (seul le « tout petit site » l'est)", JSON.stringify([fewProducts.score, fewProducts.level]));
    const tech = scoreCompany({ ...base, sector: "Maison & déco", name: "Literie Confort", productCount: 400, avgPrice: 600, monthlyVisits: 40000 });
    check(tech.parts.sector > 12 && tech.notes.some((n) => n.includes("literie")), "score : literie dans « Maison & déco » remonte (produit technique, pas esthétique)", JSON.stringify(tech));

    // Estimations : secteur déduit du nom, visites d'après la popularité du site, entreprise inactive
    const vSector = scoreCompany({ ...base, sector: "Sport & outdoor", sectorInferred: true, productCount: 300, avgPrice: 200, monthlyVisits: 30000 });
    check(vSector.parts.sector === 40 && vSector.estimated.length === 1 && vSector.missing.length === 0 && vSector.confidence === "medium", "score : secteur déduit du nom = points du secteur (40/40), annoncé « estimé », confiance moyenne", JSON.stringify([vSector.parts, vSector.estimated, vSector.confidence]));
    const vRank = scoreCompany({ ...base, sector: "Sport & outdoor", productCount: 300, avgPrice: 200, monthlyVisits: null, trafficRank: 500_000 });
    check(vRank.parts.traffic === 15 && vRank.estimated.length === 1 && vRank.missing.length === 0, "score : visites inconnues mais popularité connue = visites estimées (15/25)", JSON.stringify([vRank.parts, vRank.estimated, vRank.missing]));
    const vNone = scoreCompany({ ...base, sector: "Sport & outdoor", productCount: 300, avgPrice: 200, monthlyVisits: null, trafficRank: 50_000_000 });
    check(vNone.score <= 29 && vNone.level === "LOW", "score : popularité tout en bas du classement = presque aucun visiteur, plafonné à « Peu »", JSON.stringify([vNone.score, vNone.level]));
    const vGuess = scoreCompany({ ...base, sector: "Sport & outdoor", sectorInferred: true, productCount: null, avgPrice: null, monthlyVisits: null, trafficRank: 500_000 });
    check(vGuess.level !== "VERY" && vGuess.level !== "EXTREMELY" && vGuess.confidence === "low", "score : secteur et visites estimés sans catalogue : jamais au-dessus de « Moyennement »", JSON.stringify([vGuess.score, vGuess.level, vGuess.confidence]));
    const vDead = scoreCompany({ ...base, sector: "Sport & outdoor", productCount: 300, avgPrice: 200, monthlyVisits: 30000, revenue: 0, revenueYear: "2024" });
    check(vDead.score <= 29 && vDead.level === "LOW" && vDead.notes.some((n) => n.includes("inactive")), "score : chiffre d'affaires nul récent = entreprise inactive, plafonné à « Peu »", JSON.stringify([vDead.score, vDead.notes]));
    const vOld = scoreCompany({ ...base, sector: "Sport & outdoor", productCount: 300, avgPrice: 200, monthlyVisits: 30000, revenue: 0, revenueYear: "2019" });
    check(vOld.score > 29, "score : chiffre d'affaires nul d'une année ancienne : pas considéré comme inactif", JSON.stringify([vOld.score]));
    // Dans l'onglet PrestaShop : une boutique de vélos sans secteur renseigné n'a plus « Secteur 10/40 »
    const deduced = await company("ScoreDéduit Vélo", { relevance: null, cms: "PRESTASHOP", contacts: [], sector: null, website: "https://velo-passion-score.fr", productCount: 300, avgPrice: 250, trafficRank: 500_000 });
    const triPresta = (await fetch(`${BASE}/tri?mode=presta&order=desc`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const at = triPresta.indexOf("ScoreDéduit Vélo");
    check(at > -1 && triPresta.includes("Secteur 40/40") && triPresta.includes("Estimé faute de mieux") && !triPresta.includes("Secteur 10/40"), "Tri : boutique de vélos sans secteur : « Secteur 40/40 » (déduit du nom), estimation annoncée", "bannière absente");
    await prisma.company.deleteMany({ where: { id: deduced.id } });
    // Onglet PrestaShop : classé par score, croissant par défaut
    const weak = await company("ScoreFaible Presta", { relevance: null, cms: "PRESTASHOP", contacts: [], sector: "Bijoux & montres", productCount: 40, avgPrice: 60, monthlyVisits: 800 });
    const strong = await company("ScoreFort Presta", { relevance: null, cms: "PRESTASHOP", contacts: [], sector: "Sport & outdoor", productCount: 300, avgPrice: 250, monthlyVisits: 40000, revenue: 2e6 });
    const prestaAsc = await fetch(`${BASE}/tri?mode=presta`, { headers: { cookie } }).then((r) => r.text());
    const prestaDesc = await fetch(`${BASE}/tri?mode=presta&order=desc`, { headers: { cookie } }).then((r) => r.text());
    const pos = (html, c) => html.indexOf(c.name);
    check(pos(prestaAsc, weak) > -1 && pos(prestaAsc, weak) < pos(prestaAsc, strong) && pos(prestaDesc, strong) > -1 && pos(prestaDesc, strong) < pos(prestaDesc, weak), "Tri PrestaShop : score croissant par défaut, décroissant sur demande", JSON.stringify([pos(prestaAsc, weak), pos(prestaAsc, strong), pos(prestaDesc, strong), pos(prestaDesc, weak)]));
    await prisma.company.deleteMany({ where: { id: { in: [weak.id, strong.id] } } });

    // Dans le CRM : suggestion sur la carte, et les mieux notés d'abord dans l'onglet Shopify (devant un score importé plus élevé)
    const velo = await company("ScoreVelo", { relevance: null, cms: "SHOPIFY", contacts: [], sector: "Sport & outdoor", productCount: 40, avgPrice: 1400, monthlyVisits: 35000, revenue: 1.5e6, score: 10 });
    const bijou = await company("ScoreBijoux", { relevance: null, cms: "SHOPIFY", contacts: [], sector: "Bijoux & montres", productCount: 150, avgPrice: 120, monthlyVisits: 8000, score: 99 });
    const tri = await fetch(`${BASE}/tri?mode=shopify&order=desc`, { headers: { cookie } }).then((r) => r.text());
    check(tri.indexOf(velo.name) > -1 && tri.indexOf(velo.name) < tri.indexOf(bijou.name), "Tri Shopify (score décroissant) : le mieux noté par le score Parcel passe en premier (même devant un score importé plus haut)", JSON.stringify([tri.indexOf(velo.name), tri.indexOf(bijou.name)]));
    const triAsc = await fetch(`${BASE}/tri?mode=shopify`, { headers: { cookie } }).then((r) => r.text());
    check(triAsc.indexOf(bijou.name) > -1 && triAsc.indexOf(bijou.name) < triAsc.indexOf(velo.name) && triAsc.includes('data-testid="order-asc"'), "Tri Shopify : par défaut, score croissant (le moins bien noté d'abord)", JSON.stringify([triAsc.indexOf(bijou.name), triAsc.indexOf(velo.name)]));
    const flatTri = tri.replace(/<!-- -->/g, "");
    check(flatTri.includes('data-suggestion="EXTREMELY"') && flatTri.includes("Suggestion Parcel : Extrêmement") && flatTri.includes("85/100"), "Tri : « Suggestion Parcel : Extrêmement · 85/100 » sur la première carte");
    const dash = await fetch(`${BASE}/tableau-de-bord`, { headers: { cookie } }).then((r) => r.text());
    const ratedCount = await prisma.company.count({ where: { relevance: { not: null } } });
    const agreeTotal = Number((dash.match(/data-stat="agree-total"[^>]*>([\d\s\u202f\u00a0]+)</) ?? [])[1]?.replace(/[\s\u202f\u00a0]/g, ""));
    check(dash.includes("accord avec tes classements") && agreeTotal === ratedCount, "tableau de bord : accord du score avec les fiches classées (même nombre de fiches que la base)", JSON.stringify([agreeTotal, ratedCount]));
    const unratedCount = await prisma.company.count({ where: { relevance: null } });
    const split = ["EXTREMELY", "VERY", "MEDIUM", "LOW", "REVIEW"].map((k) => Number((dash.match(new RegExp(`data-stat="split-${k}"[^>]*>([\\d\\s\u202f\u00a0]+)<`)) ?? [])[1]?.replace(/[\s\u202f\u00a0]/g, "")));
    check(split.every((v) => Number.isFinite(v)) && split.reduce((a, b) => a + b, 0) === unratedCount, "tableau de bord : répartition suggérée = toutes les fiches sans pertinence", JSON.stringify([split, unratedCount]));
    await prisma.company.deleteMany({ where: { id: { in: [velo.id, bijou.id] } } });
  }

  console.log("Tableau de bord : pipeline / en cours de traitement / « Peu », et suppression groupée des « Peu »");
  {
    const FOLLOW = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "DEPLOYMENT"];
    const num = (v) => Number(String(v ?? "").replace(/[\s\u202f\u00a0]/g, ""));
    const read = async () => {
      const html = (await fetch(`${BASE}/tableau-de-bord`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
      const stat = (k) => { const m = html.match(new RegExp(`data-stat="${k}"[^>]*>([\\d\\s\u202f\u00a0]+)<`)); return m ? num(m[1]) : null; };
      return { html, stat };
    };
    const before = await read();
    const lowProspect = await company("PeuProspect", { relevance: "LOW", status: "TO_CONTACT", cms: "SHOPIFY", contacts: [] });
    const lowLost = await company("PeuPerdu", { relevance: "LOW", status: "LOST", cms: null, contacts: [] });
    const lowClient = await company("PeuClient", { relevance: "LOW", status: "DEPLOYMENT", cms: "SHOPIFY", contacts: [] });
    const lowDemo = await company("PeuDemo", { relevance: "LOW", status: "DEMO_SCHEDULED", cms: "SHOPIFY", contacts: [] });
    const readyCo = await company("PretPipeline", { relevance: "VERY", status: "DEMO_SCHEDULED", cms: "SHOPIFY", contacts: [] });
    const progressCo = await company("EnCoursSansCms", { relevance: "VERY", status: "DEMO_SCHEDULED", cms: null, contacts: [] });
    const mine = [lowProspect, lowLost, lowClient, lowDemo, readyCo, progressCo];
    const after = await read();
    const d = (k) => after.stat(k) - before.stat(k);
    check(d("prep-total") === 6 && d("prep-low") === 4 && d("prep-ready") === 1 && d("prep-progress") === 1, "vue d'ensemble : chaque nouvelle fiche tombe dans un seul groupe (pipeline, en cours, « Peu »)", JSON.stringify(["prep-total", "prep-low", "prep-ready", "prep-progress"].map((k) => [k, d(k)])));
    check(after.stat("prep-ready") + after.stat("prep-progress") + after.stat("prep-low") === after.stat("prep-total") && after.stat("prep-total") === (await prisma.company.count()), "pipeline + en cours + « Peu » = toutes les fiches de la base", JSON.stringify(["prep-ready", "prep-progress", "prep-low", "prep-total"].map((k) => after.stat(k))));
    const notLow = { OR: [{ relevance: null }, { relevance: { not: "LOW" } }] };
    check(
      after.stat("prep-low") === (await prisma.company.count({ where: { relevance: "LOW" } })) &&
        after.stat("miss-relevance") === (await prisma.company.count({ where: { relevance: null } })) &&
        after.stat("miss-cms") === (await prisma.company.count({ where: { AND: [notLow, { cms: null }] } })),
      "« Peu », sans pertinence et sans plateforme : mêmes chiffres que la base"
    );
    check(after.stat("miss-contacts") === after.stat("tri-contacts") && after.stat("miss-relevance") === after.stat("to-sort"), "en cours de traitement : mêmes chiffres que les onglets du Tri");
    check(after.stat("prep-progress") >= Math.max(after.stat("miss-relevance"), after.stat("miss-cms"), after.stat("miss-contacts")), "les fiches en cours couvrent chaque manque");
    check(after.stat("low-kept") - before.stat("low-kept") === 2 && after.stat("low-deletable") - before.stat("low-deletable") === 2, "« Peu » : 2 à supprimer, 2 gardées (en suivi client)");

    // Suppression groupée : refusée à un profil restreint, puis faite par lots
    const savedCookie = cookie;
    cookie = await sessionCookie("alexis");
    const refused = await act("deleteLowBatch");
    cookie = savedCookie;
    check(!refused.ok, "suppression groupée refusée à un profil restreint");
    const lowBefore = await prisma.company.findMany({ where: { relevance: "LOW", status: { notIn: FOLLOW } }, select: { id: true, name: true } });
    let batches = 0;
    let r;
    do {
      r = await act("deleteLowBatch");
      batches++;
    } while (r.ok && r.result.remaining > 0 && r.result.deleted > 0 && batches < 50);
    check(r.ok && r.result.remaining === 0, "suppression des « Peu » par lots jusqu'au bout", JSON.stringify(r));
    const stillThere = async (c) => !!(await prisma.company.findUnique({ where: { id: c.id } }));
    check(!(await stillThere(lowProspect)) && !(await stillThere(lowLost)) && (await prisma.deletedCompany.count({ where: { companyId: { in: [lowProspect.id, lowLost.id] } } })) === 2, "prospect et perdu « Peu » : supprimés, dans la corbeille");
    check((await stillThere(lowClient)) && (await stillThere(lowDemo)) && (await stillThere(readyCo)) && (await stillThere(progressCo)), "« Peu » en suivi client et fiches non « Peu » : jamais touchées");
    const final = await read();
    check(final.stat("low-deletable") === 0 && final.stat("prep-low") === (await prisma.company.count({ where: { relevance: "LOW" } })), "tableau de bord après suppression : plus rien à supprimer");

    // Restauration (corbeille) : les fiches supprimées reviennent, y compris celles de la base de test
    const trashed = await prisma.deletedCompany.findMany({ where: { companyId: { in: lowBefore.map((c) => c.id) } } });
    for (const t of trashed) await act("restoreDeletedCompany", t.id);
    check((await prisma.company.count({ where: { id: { in: lowBefore.map((c) => c.id) } } })) === lowBefore.length, "restauration depuis la corbeille : toutes les fiches reviennent");
    await prisma.company.deleteMany({ where: { id: { in: mine.map((c) => c.id) } } });
  }

  console.log("Nettoyage des boutiques PrestaShop : inactives, secteurs (avec exceptions), sans visiteurs");
  {
    const FOLLOW = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "DEPLOYMENT"];
    const t0 = new Date();
    const P = { cms: "PRESTASHOP", status: "TO_CONTACT", relevance: null, contacts: [] };
    const fx = {
      inactifRecent: await company("NetInactifRecent", { ...P, revenue: 0, revenueYear: "2024" }),
      inactifAncien: await company("NetInactifAncien", { ...P, revenue: 0, revenueYear: "2019" }),
      caInconnu: await company("NetCaInconnu", { ...P }),
      inactifClient: await company("NetInactifClient", { ...P, status: "DEPLOYMENT", revenue: 0, revenueYear: "2024" }),
      inactifShopify: await company("NetInactifShopify", { ...P, cms: "SHOPIFY", revenue: 0, revenueYear: "2024" }),
      mode: await company("NetRobeJolie", { ...P, sector: "Mode & accessoires" }),
      modeSport: await company("NetTrail Running Wear", { ...P, sector: "Mode & accessoires" }),
      modeHote: await company("NetBoutiqueAlpha", { ...P, sector: "Mode & accessoires", website: "https://www.monsportstore.fr" }),
      alim: await company("NetEpicerieFine", { ...P, sector: "Alimentation & boissons" }),
      alimCompl: await company("NetWhey Nutrition Pro", { ...P, sector: "Alimentation & boissons" }),
      alimAnimaux: await company("NetCroquettes Gourmandes", { ...P, sector: "Alimentation & boissons" }),
      chateau: await company("NetChâteau Pain", { ...P, sector: "Alimentation & boissons" }),
      cadeaux: await company("NetIdéeCadeau", { ...P, sector: "Cadeaux & objets" }),
      cadeauxSport: await company("NetSport Cadeaux", { ...P, sector: "Cadeaux" }),
      sansSecteur: await company("NetSansSecteur", { ...P, sector: null }),
      rang50M: await company("NetRang50M", { ...P, trafficRank: 50_000_000 }),
      rang10M: await company("NetRang10M", { ...P, trafficRank: 10_000_000 }),
      peuDeVisites: await company("NetPeuDeVisites", { ...P, monthlyVisits: 100 }),
      visitesOk: await company("NetVisitesOk", { ...P, monthlyVisits: 20000, trafficRank: 5_000_000 }),
      rang50MShopify: await company("NetRang50MShopify", { ...P, cms: "SHOPIFY", trafficRank: 50_000_000 }),
    };
    const gone = ["inactifRecent", "mode", "alim", "chateau", "cadeaux", "cadeauxSport", "rang50M", "peuDeVisites"];
    const stay = Object.keys(fx).filter((k) => !gone.includes(k));
    const exists = async (k) => !!(await prisma.company.findUnique({ where: { id: fx[k].id } }));
    const num = (v) => Number(String(v ?? "").replace(/[\s\u202f\u00a0]/g, ""));

    // Page de contrôle : mêmes chiffres que la base, avant toute suppression
    const html = (await fetch(`${BASE}/companies/nettoyage`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const stat = (k) => { const m = html.match(new RegExp(`data-stat="${k}"[^>]*>([\\d\\s\u202f\u00a0]+)<`)); return m ? num(m[1]) : null; };
    const presta = { cms: "PRESTASHOP", status: { notIn: FOLLOW } };
    const dbInactif = await prisma.company.count({ where: { ...presta, revenue: 0, revenueYear: { gte: "2023" } } });
    const dbTrafic = await prisma.company.count({ where: { ...presta, OR: [{ trafficRank: { gte: 50_000_000 } }, { monthlyVisits: { lt: 500 } }] } });
    check(stat("cleanup-inactif") === dbInactif && stat("cleanup-trafic") === dbTrafic && stat("cleanup-secteurs") > 0 && stat("cleanup-secteurs-kept") >= 3, "page Nettoyage : chiffres alignés sur la base (inactives, sans visiteurs, secteurs et exceptions)", JSON.stringify([stat("cleanup-inactif"), dbInactif, stat("cleanup-trafic"), dbTrafic, stat("cleanup-secteurs"), stat("cleanup-secteurs-kept")]));
    check((await Promise.all(Object.keys(fx).map(exists))).every(Boolean), "avant le clic : aucune fiche supprimée");

    // Droits et règle inconnue
    const savedCookie = cookie;
    cookie = await sessionCookie("alexis");
    const refused = await act("cleanupBatch", "inactif", null);
    const page = await fetch(`${BASE}/companies/nettoyage`, { headers: { cookie }, redirect: "manual" });
    cookie = savedCookie;
    check(!refused.ok && page.status >= 300 && page.status < 400, "nettoyage refusé à un profil restreint (action et page)", JSON.stringify([refused, page.status]));
    const unknown = await act("cleanupBatch", "tout", null);
    check(!unknown.ok && (await exists("inactifRecent")), "règle inconnue refusée", JSON.stringify(unknown));

    // Suppression règle par règle, par lots, jusqu'au bout
    for (const rule of ["inactif", "secteurs", "trafic"]) {
      let after = null;
      let batches = 0;
      let r;
      do {
        r = await act("cleanupBatch", rule, after);
        after = r.ok ? r.result.next : null;
        batches++;
      } while (after && batches < 500);
      check(r.ok && !r.result.next, `nettoyage « ${rule} » : lots jusqu'au bout`, JSON.stringify(r));
    }
    const left = await Promise.all(gone.map(exists));
    check(left.every((v) => !v), "supprimées : CA nul récent, Mode, Alimentation, Cadeaux (même « Sport Cadeaux »), rang le plus bas, très peu de visites", JSON.stringify(gone.filter((k, i) => left[i])));
    const kept = await Promise.all(stay.map(exists));
    check(kept.every(Boolean), "gardées : CA nul ancien ou inconnu, client en suivi, autre plateforme, exceptions sport / compléments / animaux, « Château », sans secteur, rang moyen, bon trafic", JSON.stringify(stay.filter((k, i) => !kept[i])));
    check((await prisma.deletedCompany.count({ where: { companyId: { in: gone.map((k) => fx[k].id) } } })) === gone.length, "les fiches supprimées sont dans la corbeille");

    // Corbeille : tout revient (y compris les fiches de la base de test touchées par les règles)
    const trashed = await prisma.deletedCompany.findMany({ where: { deletedAt: { gte: t0 } } });
    for (const t of trashed) await act("restoreDeletedCompany", t.id);
    check((await prisma.company.count({ where: { id: { in: gone.map((k) => fx[k].id) } } })) === gone.length, "restauration depuis la corbeille : les fiches reviennent");
    await prisma.company.deleteMany({ where: { id: { in: Object.values(fx).map((c) => c.id) } } });
  }

  console.log("Planification en masse : jamais d'entreprise « non classifiée » pour une tâche de prospection");
  {
    const rated = await company("BulkRated", { relevance: "VERY" });
    const unrated = await company("BulkUnrated", { relevance: null });
    const follow = await company("BulkFollowUnrated", { relevance: null, status: "DEMO_SCHEDULED" });
    const ids = [rated.id, unrated.id, follow.id];
    const opts = (type) => ({ type, date: ymd(day(1)), perDay: 25, skipWeekends: true });
    const call = await act("bulkPlanTasks", { ids }, opts("CALL"));
    const callIds = (await prisma.calendarEntry.findMany({ where: { companyId: { in: ids }, type: "CALL", status: "PLANNED" } })).map((e) => e.companyId).sort();
    check(call.ok && call.result.created === 2 && call.result.skipped === 1, "tâche d'appel : l'entreprise non classifiée est écartée et comptée", JSON.stringify(call));
    check(callIds.join() === [rated.id, follow.id].sort().join(), "tâches posées : l'entreprise classée et le client en suivi (qui n'est plus un prospect)");
    const demo = await act("bulkPlanTasks", { ids: [unrated.id] }, opts("DEMO"));
    check(demo.ok && demo.result.created === 1 && demo.result.skipped === 0, "rendez-vous de démo : pas concerné par la règle", JSON.stringify(demo));
    await prisma.calendarEntry.deleteMany({ where: { companyId: { in: ids } } });
    await prisma.company.deleteMany({ where: { id: { in: ids } } });
  }

  console.log("Sites rangés dans la colonne du nom : la fiche reçoit son site, puis son CMS et son vrai nom");
  {
    const sites = ["http://localhost:54331", "http://localhost:54333"];
    await prisma.company.deleteMany({ where: { OR: sites.flatMap((w) => [{ website: { startsWith: w } }, { name: { startsWith: w } }]) } });
    const imp = await act("importCompaniesCsv", form({ file: { __file: { name: "noms.csv", content: `Nom\n${sites[0]}/\n` } } }));
    const fresh = await prisma.company.findFirst({ where: { website: { startsWith: sites[0] } } });
    check(imp.ok && fresh && !/localhost/.test(fresh.name), "import : l'adresse en colonne « Nom » devient le site de la fiche", JSON.stringify(fresh && [fresh.name, fresh.website]));
    // Fiche déjà créée par l'ancien import : nom = adresse, pas de site, déjà marquée comme traitée.
    const old = await prisma.company.create({ data: { name: `${sites[1]}/`, enrichedAt: new Date(), source: "IMPORT" } });
    const tri = await fetch(`${BASE}/tri`, { headers: { cookie } }).then((r) => r.text());
    for (let i = 0; i < 4 && (await prisma.company.count({ where: { id: old.id, enrichedAt: null } })); i++) await fetch(`${BASE}/api/enrich`, { method: "POST", headers: { cookie } });
    const fixed = await prisma.company.findUnique({ where: { id: old.id } });
    check(tri.includes("Recherche des infos des fiches…"), "Tri : bandeau de progression quand des fiches attendent leurs infos");
    check(fixed.website === `${sites[1]}/` && fixed.cms === "PRESTASHOP" && !/localhost/.test(fixed.name), "fiche existante réparée : site rempli, PrestaShop détecté, vrai nom", JSON.stringify([fixed.name, fixed.website, fixed.cms]));
    await prisma.company.deleteMany({ where: { id: { in: [fresh?.id, old.id].filter(Boolean) } } });
  }

  console.log("Plateforme « non renseignée » : détectée toute seule sur le site des fiches déjà complétées");
  {
    const done = new Date();
    const mk = (name, extra) => company(name, { relevance: null, contacts: [], enrichedAt: done, ...extra });
    const shop = await mk("CmsShopifyAuto", { cms: null, website: "http://localhost:54331" });
    const woo = await mk("CmsWooAuto", { cms: null, website: "http://localhost:54332" });
    const presta = await mk("CmsPrestaAuto", { cms: null, website: "http://localhost:54333" });
    const dead = await mk("CmsIntrouvable", { cms: null, website: "http://localhost:54399" });
    const noSite = await mk("CmsSansSite", { cms: null, website: null });
    const known = await mk("CmsDejaRenseigne", { cms: "WIX", website: "http://localhost:54331" });
    const typed = await mk("CmsSaisieManuelle", { cms: null, website: "http://localhost:54332", productCount: 12 });
    const ids = [shop, woo, presta, dead, noSite, known, typed].map((c) => c.id);
    const before = await fetch(`${BASE}/api/enrich`, { headers: { cookie } }).then((r) => r.json());
    check(before.ok && before.remaining >= 5, "le bandeau compte les fiches dont la plateforme reste à détecter", JSON.stringify(before));
    const run = await fetch(`${BASE}/api/enrich`, { method: "POST", headers: { cookie } }).then((r) => r.json());
    const rows = Object.fromEntries((await prisma.company.findMany({ where: { id: { in: ids } } })).map((c) => [c.name.replace(PREFIX, ""), c]));
    check(run.ok && rows.CmsShopifyAuto.cms === "SHOPIFY" && rows.CmsWooAuto.cms === "WOOCOMMERCE" && rows.CmsPrestaAuto.cms === "PRESTASHOP", "plateforme détectée sur le site : Shopify, WooCommerce, PrestaShop", JSON.stringify(Object.values(rows).map((c) => [c.name, c.cms])));
    check(rows.CmsShopifyAuto.productCount === 260, "le catalogue du site (nombre de produits) est noté en même temps", String(rows.CmsShopifyAuto.productCount));
    check(rows.CmsSaisieManuelle.productCount === 12, "une valeur déjà saisie n'est jamais écrasée", String(rows.CmsSaisieManuelle.productCount));
    check(rows.CmsDejaRenseigne.cms === "WIX" && rows.CmsDejaRenseigne.cmsCheckedAt === null, "plateforme déjà renseignée : fiche non touchée");
    check(rows.CmsSansSite.cms === null && rows.CmsSansSite.cmsCheckedAt === null, "fiche sans site : rien à chercher, non touchée");
    check(rows.CmsIntrouvable.cms === null && rows.CmsIntrouvable.cmsCheckedAt !== null, "site sans plateforme reconnue : noté « cherché »");
    const checkedAt = rows.CmsIntrouvable.cmsCheckedAt.getTime();
    await fetch(`${BASE}/api/enrich`, { method: "POST", headers: { cookie } });
    const again = await prisma.company.findUniqueOrThrow({ where: { id: dead.id } });
    check(again.cmsCheckedAt.getTime() === checkedAt, "un site sans plateforme reconnue ne repasse pas en boucle");
    await prisma.company.deleteMany({ where: { id: { in: ids } } });
  }

  console.log("Secteur des fiches sans secteur (toutes plateformes) : déduit de la page d'accueil du site, du nom et de l'adresse, et noté sur la fiche");
  {
    const P = { relevance: null, contacts: [], cms: "PRESTASHOP", enrichedAt: new Date() };
    const read = await company("CatLue", { ...P, website: "http://localhost:54333" });
    const mute = await company("CatSiteMuet", { ...P, website: "http://localhost:54399" });
    const own = await company("CatSecteurPropre", { ...P, website: "http://localhost:54333", sector: "Animaux" });
    const autre = await company("CatSecteurAutre", { ...P, website: "http://localhost:54333", sector: "Autre" });
    const shop = await company("CatShopify", { ...P, cms: "SHOPIFY", website: "http://localhost:54333" });
    const ids = [read, mute, own, autre, shop].map((c) => c.id);
    const before = await fetch(`${BASE}/api/enrich`, { headers: { cookie } }).then((r) => r.json());
    for (let i = 0; i < 4; i++) await fetch(`${BASE}/api/enrich`, { method: "POST", headers: { cookie } });
    const rows = Object.fromEntries((await prisma.company.findMany({ where: { id: { in: ids } } })).map((c) => [c.name.replace(PREFIX, ""), c]));
    check(before.ok && before.remaining >= 3, "le bandeau compte aussi les boutiques dont la catégorie reste à lire", JSON.stringify(before));
    check(rows.CatLue.shopCategory === "Sport & outdoor" && rows.CatLue.sector === "Sport & outdoor" && rows.CatLue.shopCategoryAt, "secteur lu sur le menu du site (vélos, cyclisme, VTT) : Sport & outdoor, noté sur la fiche", JSON.stringify([rows.CatLue.shopCategory, rows.CatLue.sector]));
    check(rows.CatSecteurAutre.sector === "Sport & outdoor", "secteur « Autre » : traité comme absent, remplacé par celui du site", JSON.stringify([rows.CatSecteurAutre.sector]));
    check(rows.CatShopify.sector === "Sport & outdoor" && rows.CatShopify.shopCategoryAt !== null, "boutique Shopify sans secteur : lue aussi (toutes plateformes)", JSON.stringify([rows.CatShopify.sector]));
    check(rows.CatSecteurPropre.sector === "Animaux" && rows.CatSecteurPropre.shopCategoryAt === null, "secteur déjà choisi : jamais remplacé, site non relu");
    check(rows.CatSiteMuet.shopCategory === null && rows.CatSiteMuet.sector === null && rows.CatSiteMuet.shopCategoryAt !== null, "site qui ne répond pas : noté « lu », sans secteur inventé (à classer à la main)");
    const stamp = rows.CatSiteMuet.shopCategoryAt.getTime();
    await fetch(`${BASE}/api/enrich`, { method: "POST", headers: { cookie } });
    const again = await prisma.company.findUniqueOrThrow({ where: { id: mute.id } });
    check(again.shopCategoryAt.getTime() === stamp, "un site muet ne repasse pas en boucle");
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const sport = await get(`/tri?mode=presta&sector=${encodeURIComponent("Sport & outdoor")}`);
    const general = await get(`/tri?mode=presta&sector=${encodeURIComponent("Généraliste & divers")}`);
    check(sport.includes(read.name) && sport.includes(autre.name) && !sport.includes(mute.name), "Tri : la boutique lue sur son site est rangée dans « Sport & outdoor »");
    check(general.includes(mute.name) && !general.includes(read.name), "Tri : la boutique dont le site ne dit rien tombe dans « Généraliste & divers »");
    // À contacter : les fiches sans secteur sont regroupées (« Sans secteur ») et se classent d'un clic sur la carte.
    await prisma.company.updateMany({ where: { id: mute.id }, data: { relevance: "VERY", status: "TO_CONTACT" } });
    const none = await get(`/tri?mode=contacts&sector=none`);
    check(none.includes("Sans secteur (à classer)") && none.includes(mute.name) && !none.includes(read.name), "À contacter : groupe « Sans secteur » et son filtre");
    const set = await act("updateCompanySector", mute.id, "Animaux");
    const bad = await act("updateCompanySector", mute.id, "Secteur inventé");
    check(set.ok && bad.ok && (await prisma.company.findUnique({ where: { id: mute.id } })).sector === null, "secteur choisi sur la carte : seulement un secteur de la liste (sinon retiré)");
    await act("updateCompanySector", mute.id, "Animaux");
    check((await prisma.company.findUnique({ where: { id: mute.id } })).sector === "Animaux", "secteur choisi sur la carte : enregistré");
    await prisma.company.deleteMany({ where: { id: { in: ids } } });
  }

  console.log("Tri › À contacter : accès direct à la page LinkedIn de l'entreprise");
  {
    const P = { status: "TO_CONTACT", relevance: "VERY", contacts: [{ name: "Lin Test", email: "lin@linkedin-flow.test", isPrimary: true }] };
    const withPage = await company("LiAvecPage", { ...P, sector: "ZZ LinkedinOui", linkedin: "https://www.linkedin.com/company/acme-flow" });
    const without = await company("LiSansPage", { ...P, sector: "ZZ LinkedinNon" });
    const view = async (sector) => (await fetch(`${BASE}/tri?mode=contacts&sector=${encodeURIComponent(sector)}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const link = (html) => html.match(/<a[^>]*data-testid="tri-company-linkedin"[^>]*>/)?.[0] ?? "";
    const yes = link(await view("ZZ LinkedinOui"));
    const no = link(await view("ZZ LinkedinNon"));
    check(yes.includes('href="https://www.linkedin.com/company/acme-flow"') && yes.includes('target="_blank"'), "À contacter : bouton LinkedIn vers la page de l'entreprise quand elle est connue", yes.slice(0, 200));
    check(no.includes(`href="https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(without.name)}"`), "À contacter : sans page enregistrée, bouton « Chercher sur LinkedIn » (recherche sur le nom)", no.slice(0, 200));
    await prisma.company.deleteMany({ where: { id: { in: [withPage.id, without.id] } } });
  }

  console.log("Session de prospection : filtres par plateforme (CMS) et pertinence");
  {
    const mk = (name, cms, relevance) => company(name, { status: "TO_CONTACT", cms, relevance, contacts: [{ name: "Fil Test", email: `${name.toLowerCase().replace(/\W/g, "")}@filtres.test`, isPrimary: true }] });
    const fx = {
      prestaTop: await mk("FiltrePrestaTop", "PRESTASHOP", "EXTREMELY"),
      prestaMid: await mk("FiltrePrestaMid", "PRESTASHOP", "MEDIUM"),
      shopifyTop: await mk("FiltreShopifyTop", "SHOPIFY", "EXTREMELY"),
      noCms: await mk("FiltreSansCms", null, "VERY"),
      wixTop: await mk("FiltreWixTop", "WIX", "EXTREMELY"),
    };
    for (const c of Object.values(fx)) await task(c, "EMAIL");
    const page = async (query) => (await fetch(`${BASE}/prospecter?canal=EMAIL&who=all${query}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const names = (html) => Object.entries(fx).filter(([, c]) => html.includes(c.name)).map(([k]) => k).sort().join(",");
    const all = await page("");
    check(names(all) === Object.keys(fx).sort().join(",") && all.includes('data-testid="cockpit-filters"'), "sans filtre : toutes les entreprises de la file, barre de filtres présente", names(all));
    check(names(await page("&cms=PRESTASHOP")) === "prestaMid,prestaTop", "filtre PrestaShop : les deux boutiques PrestaShop seulement", names(await page("&cms=PRESTASHOP")));
    check(names(await page("&rel=EXTREMELY,VERY")) === "noCms,prestaTop,shopifyTop,wixTop", "filtre pertinence « Extrêmement + Très » : « Moyennement » écartée", names(await page("&rel=EXTREMELY,VERY")));
    check(names(await page("&cms=PRESTASHOP&rel=EXTREMELY")) === "prestaTop", "plateforme et pertinence ensemble : une seule entreprise", names(await page("&cms=PRESTASHOP&rel=EXTREMELY")));
    const autres = await page("&cms=OTHER");
    check(names(autres) === "noCms,wixTop", "filtre « Autres » : plateformes hors Shopify, PrestaShop, WooCommerce et non renseignées", names(autres));
    const bad = await page("&cms=N%27IMPORTE%20QUOI&rel=PEU,LOW");
    check(names(bad) === Object.keys(fx).sort().join(","), "valeurs de filtre inconnues : ignorées (pas de file vide)", names(bad));
    const chips = await page("&cms=PRESTASHOP&rel=EXTREMELY");
    // Mails : la plateforme se choisit dans un menu déroulant (comme le secteur).
    check(/<option value="PRESTASHOP" selected="">PrestaShop \(\d+\)/.test(chips) && chips.includes('aria-label="Plateforme"'), "la plateforme choisie est celle du menu « Plateforme »");
    check(
      /<option value="EXTREMELY,VERY">Extrêmement \+ Très<\/option>/.test(chips) && chips.includes('aria-label="Pertinence"') && chips.includes("canal=LINKEDIN&amp;who=all&amp;cms=PRESTASHOP&amp;rel=EXTREMELY"),
      "pertinence en menu déroulant (dont « Extrêmement + Très ») ; changer de canal garde les filtres"
    );
    // La mise en file des meilleurs prospects respecte les filtres.
    const before = await prisma.calendarEntry.count({ where: { companyId: fx.wixTop.id } });
    await prisma.calendarEntry.deleteMany({ where: { companyId: { in: [fx.wixTop.id, fx.prestaTop.id, fx.shopifyTop.id] } } });
    const ctrl = await prisma.company.findMany({ where: { id: { in: Object.values(fx).map((c) => c.id) } }, select: { id: true } });
    const queued = await act("fillProspectQueue", "EMAIL", 100, { cms: "OTHER", rel: "EXTREMELY" });
    const got = await prisma.calendarEntry.findMany({ where: { companyId: { in: ctrl.map((c) => c.id) }, type: "EMAIL", status: "PLANNED" }, select: { companyId: true } });
    const gotIds = new Set(got.map((g) => g.companyId));
    check(before === 1 && queued.ok && gotIds.has(fx.wixTop.id) && !gotIds.has(fx.prestaTop.id) && !gotIds.has(fx.shopifyTop.id), "« Remplir ma file » avec filtres : seulement les prospects de la plateforme (« Autres ») et de la pertinence choisies", JSON.stringify([before, queued, [...gotIds]]));
    await prisma.company.deleteMany({ where: { id: { in: Object.values(fx).map((c) => c.id) } } });
  }

  console.log("File de prospection : « Passer » durable, mélange du jour, report au surlendemain");
  {
    const todayKey = new Date().toLocaleDateString("sv-SE");
    const mk = async (name, relevance, i) => {
      const c = await company(name, { status: "TO_CONTACT", relevance, contacts: [{ name: "Fil Test", email: `a1b2${i}@melange.test`, isPrimary: true }] });
      return { c, t: await task(c, "EMAIL") };
    };
    const rows = [];
    for (let i = 0; i < 6; i++) rows.push(await mk(`Melange${i}`, "VERY", i));
    const queueOrder = async () => {
      const html = (await fetch(`${BASE}/prospecter?canal=EMAIL&who=all`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
      // Ordre de la file : celui des fiches dans les données de la page (l'écran n'affiche que les suivantes, « + n autres »).
      const names = [...html.matchAll(/\\"company\\":\{\\"id\\":\\"[^\\"]+\\",\\"name\\":\\"([^\\"]+)\\"/g)].map((m) => m[1]);
      const mine = new Set(rows.map((r) => r.c.name));
      return [...new Set(names.filter((n) => mine.has(n)))].map((n) => n.replace(PREFIX, ""));
    };
    const byShuffle = [...rows].sort((a, b) => dayShuffle(a.t.id, todayKey) - dayShuffle(b.t.id, todayKey)).map((r) => r.c.name.replace(PREFIX, ""));
    const first = await queueOrder();
    check(JSON.stringify(first) === JSON.stringify(byShuffle), "pertinence égale : l'ordre suit le mélange du jour", JSON.stringify([first, byShuffle]));
    check(JSON.stringify(await queueOrder()) === JSON.stringify(first), "recharger la page ne mélange pas de nouveau");
    const days = ["2026-10-01", "2026-10-02", "2026-10-03"].map((d) => rows.map((r) => dayShuffle(r.t.id, d)).join());
    check(new Set(days).size === 3 && rows.every((r) => { const v = dayShuffle(r.t.id, todayKey); return v >= 0 && v < 1; }), "le mélange change d'un jour à l'autre");

    // « Passer » : mémorisé, derrière les autres de la catégorie (même plus pertinentes), puis de retour au bout de 3 jours
    const lead = rows.find((r) => r.c.name.endsWith(byShuffle[0]));
    const other = await mk("MelangeMoyenne", "MEDIUM", 9);
    rows.push(other);
    const skipped = await act("skipEntry", lead.t.id);
    const afterSkip = await queueOrder();
    check(skipped.ok && afterSkip.indexOf(byShuffle[0]) > afterSkip.indexOf("MelangeMoyenne"), "« Passer » : la tâche passe derrière les autres de sa catégorie, même moins pertinentes", JSON.stringify(afterSkip));
    check(afterSkip.indexOf(byShuffle[0]) === afterSkip.length - 1, "« Passer » : elle est tout au bout de la file", JSON.stringify(afterSkip));
    await prisma.calendarEntry.update({ where: { id: lead.t.id }, data: { skippedAt: day(-4) } });
    const later = await queueOrder();
    check(later.indexOf(byShuffle[0]) < later.indexOf("MelangeMoyenne"), "« Passer » : au bout de 3 jours, la tâche reprend sa place", JSON.stringify(later));
    await prisma.calendarEntry.deleteMany({ where: { companyId: { in: rows.map((r) => r.c.id) } } });
    await prisma.company.deleteMany({ where: { id: { in: rows.map((r) => r.c.id) } } });

    // « Reporter » : au surlendemain ouvré (jeudi → lundi, vendredi → mardi)
    const co = await company("Report", { status: "TO_CONTACT", contacts: [{ name: "Rep Test", email: "rep@report.test", isPrimary: true }] });
    const t = await task(co, "EMAIL");
    const localDate = async () => (await prisma.calendarEntry.findUniqueOrThrow({ where: { id: t.id } })).date.toLocaleDateString("sv-SE");
    const cases = [["2027-03-01", "2027-03-03"], ["2027-03-04", "2027-03-08"], ["2027-03-05", "2027-03-09"]];
    const got = [];
    for (const [from] of cases) {
      const r = await act("postponeEntry", t.id, from);
      got.push([from, r.ok ? await localDate() : r.error]);
    }
    check(JSON.stringify(got) === JSON.stringify(cases), "report : surlendemain ouvré (mercredi, lundi puis mardi)", JSON.stringify(got));
    await prisma.company.deleteMany({ where: { id: co.id } });
  }

  console.log("Cycle : la relance va à la même personne (une séquence par contact)");
  {
    const mkCo = (name, relevance, contacts) => company(name, { status: "TO_CONTACT", relevance, contacts });
    const ct = (name, extra) => ({ name, email: `${name.toLowerCase().replace(/\W/g, "")}@alterne.test`, phone: "01 23 45 67 89", ...extra });
    const planned = (c, type) => prisma.calendarEntry.findMany({ where: { companyId: c.id, type, status: "PLANNED" }, orderBy: { followUpNumber: "asc" } });
    const nameOf = async (id) => (await prisma.contact.findUniqueOrThrow({ where: { id } })).name;

    // Mail 2 envoyé à A (décideur) → Mail 3 pour A aussi
    const a = await mkCo("AltMoyenne", "MEDIUM", [ct("Alice Decideur", { isDecisionMaker: true, isPrimary: true }), ct("Bruno Second")]);
    const byName = (co, n) => co.contacts.find((k) => k.name === n);
    const ta = await task(a, "EMAIL", { contact: byName(a, "Alice Decideur"), followUpNumber: 1, cycleStage: "MAIL_2" });
    await act("recordProspectOutcome", ta.id, "SENT", form());
    const r1 = (await planned(a, "EMAIL"))[0];
    check(r1 && r1.cycleStage === "MAIL_3" && (await nameOf(r1.contactId)) === "Alice Decideur", "Mail 2 envoyé : Mail 3 à la même personne", JSON.stringify([r1?.cycleStage, r1 && (await nameOf(r1.contactId))]));

    // Appel : pas de réponse → nouvel essai à la même personne
    const b = await mkCo("AltAppel", "VERY", [ct("Carla Decideur", { isDecisionMaker: true, isPrimary: true }), ct("David Second")]);
    const tb = await task(b, "CALL", { contact: byName(b, "Carla Decideur") });
    await act("recordProspectOutcome", tb.id, "NO_ANSWER", form());
    const rb = (await planned(b, "CALL"))[0];
    check(rb && (await nameOf(rb.contactId)) === "Carla Decideur", "appel sans réponse : le nouvel essai vise la même personne", JSON.stringify([rb && (await nameOf(rb.contactId))]));

    // Un autre contact a une suite choisie de ce canal (consigne) : pas de doublon, Mail 3 reste au même
    const v = await mkCo("AltTresPertinente", "VERY", [ct("Emma Decideur", { isDecisionMaker: true, isPrimary: true }), ct("Farid Second")]);
    const [first, second] = [byName(v, "Emma Decideur"), byName(v, "Farid Second")];
    const tv = await task(v, "EMAIL", { contact: first, followUpNumber: 1, cycleStage: "MAIL_2" });
    const promised = await task(v, "EMAIL", { contact: second, date: day(2), notes: "Envoyer un mail (suite à l'échange)" });
    await act("recordProspectOutcome", tv.id, "SENT", form());
    const rv = (await planned(v, "EMAIL")).filter((e) => e.cycleStage === "MAIL_3");
    check(rv.length === 1 && rv[0].contactId === first.id && (await prisma.calendarEntry.findUnique({ where: { id: promised.id } })).status === "PLANNED", "l'autre contact a une suite promise : gardée, Mail 3 reste au même", JSON.stringify(rv.map((e) => e.contactId === first.id)));

    // Relances laissées par l'ancienne séquence (sans étape ni consigne) : annulées quand le cycle avance, un seul fil
    const old = await mkCo("AltAncienneSequence", "VERY", [ct("Olga Decideur", { isDecisionMaker: true, isPrimary: true })]);
    const tOld = await task(old, "CALL", { contact: byName(old, "Olga Decideur") });
    const legacyMail = await task(old, "EMAIL", { date: day(3), followUpNumber: 1 });
    const legacyLi = await task(old, "LINKEDIN", { date: day(1), notes: "Envoyer la demande de connexion LinkedIn" });
    const ro = await act("recordProspectOutcome", tOld.id, "NO_ANSWER", form());
    const st = async (t) => (await prisma.calendarEntry.findUnique({ where: { id: t.id } })).status;
    check(ro.ok && (await st(legacyMail)) === "CANCELLED" && (await st(legacyLi)) === "PLANNED" && (await planned(old, "CALL")).length === 1, "ancienne relance mail en double annulée (LinkedIn gardé), un seul nouvel essai d'appel", JSON.stringify([await st(legacyMail), await st(legacyLi)]));
    await act("undoProspectAction", ro.result.undo);
    check((await st(legacyMail)) === "PLANNED", "annulation : l'ancienne relance revient");
    await prisma.company.deleteMany({ where: { id: old.id } });

    // Un seul contact joignable : pas de changement de personne
    const s = await mkCo("AltSeul", "MEDIUM", [ct("Gina Decideur", { isDecisionMaker: true, isPrimary: true }), ct("Hugo SansMail", { email: null })]);
    const ts = await task(s, "EMAIL", { contact: byName(s, "Gina Decideur"), followUpNumber: 1, cycleStage: "MAIL_2" });
    await act("recordProspectOutcome", ts.id, "SENT", form());
    const rs = (await planned(s, "EMAIL"))[0];
    check(rs && (await nameOf(rs.contactId)) === "Gina Decideur", "un seul contact avec une adresse : le mail reste à lui", JSON.stringify([rs && (await nameOf(rs.contactId))]));

    // LinkedIn : le message suit la demande de connexion de ce contact-là, et LinkedIn ne fait pas avancer le cycle
    const l = await mkCo("AltLinkedin", "MEDIUM", [ct("Iris Decideur", { isDecisionMaker: true, isPrimary: true, linkedin: "https://www.linkedin.com/in/iris-d" }), ct("Jules Second", { linkedin: "https://www.linkedin.com/in/jules-s" })]);
    const tl = await task(l, "LINKEDIN", { contact: byName(l, "Iris Decideur"), notes: "Demande de connexion" });
    await act("recordProspectOutcome", tl.id, "INVITE_SENT", form());
    const lk = await prisma.calendarEntry.findMany({ where: { companyId: l.id, type: "LINKEDIN", status: "PLANNED" } });
    check(lk.length > 0 && lk.every((e) => e.contactId === l.contacts.find((c) => c.name === "Iris Decideur").id), "LinkedIn : le message suit la demande, à la même personne", JSON.stringify(lk.map((e) => e.contactId)));
    await prisma.calendarEntry.deleteMany({ where: { companyId: { in: [a.id, b.id, v.id, s.id, l.id] } } });
    await prisma.company.deleteMany({ where: { id: { in: [a.id, b.id, v.id, s.id, l.id] } } });
  }

  console.log("Tri › À contacter : « Terminé » pousse la fiche dans la pipeline avec ses contacts actuels, pour de bon");
  {
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const c = await company("PeuDeContacts", { status: "TO_CONTACT", relevance: "VERY", sector: "ZZ Peu Contacts", contacts: [{ name: "Seule Adresse", email: "seule@peu.test", isPrimary: true }] });
    const view = () => get(`/tri?mode=contacts&sector=${encodeURIComponent("ZZ Peu Contacts")}`);
    const before = await view();
    check(before.includes(c.name) && before.includes('data-testid="tri-done"') && !before.includes("Pas de contact supplémentaire"), "fiche avec 1 adresse et sans mobile : dans « À contacter », bouton « Terminé »");
    const r = await act("triNoMoreContacts", c.id);
    check(r.ok && !(await view()).includes(c.name), "« Terminé » : elle sort de « À contacter » pour de bon (même s'il manque un mail et un mobile)", r.error);
    check((await prisma.company.findUnique({ where: { id: c.id } })).readyAt && (await get("/listes?liste=nouvelles")).includes(`data-company="${c.id}"`), "« Terminé » : dans la liste « Nouvelles » des Listes");
    const lists = await get(`/listes?liste=${encodeURIComponent("ZZ Peu Contacts")}`);
    check(lists.includes(`data-company="${c.id}"`), "elle est dans les Listes de son secteur, prête à être prospectée");
    check(await prisma.activity.findFirst({ where: { companyId: c.id, summary: { contains: "terminée, poussée dans la pipeline" } } }), "noté dans l'historique de la fiche");
    await act("triNoMoreContacts", c.id, false);
    check(
      (await view()).includes(c.name) && !(await prisma.company.findUnique({ where: { id: c.id } })).readyAt && (await planned(c.id, { type: { in: ["CALL", "EMAIL", "LINKEDIN", "WHATSAPP"] } })).length === 0,
      "« Annuler » : elle revient dans « À contacter », sans les étapes posées à sa sortie"
    );
    await act("triNoMoreContacts", c.id);
    // Son adresse est plus tard qualifiée invalide : retirée de la fiche, elle revient dans « À contacter » pour en trouver une autre.
    const mail = await task(c, "EMAIL");
    const bounced = await act("recordProspectOutcome", mail.id, "BOUNCED", form());
    check(bounced.ok && (await view()).includes(c.name), "adresse invalide retirée plus tard : de retour dans « À contacter »", bounced.error);
    await prisma.setting.deleteMany({ where: { key: { in: ["dead:EMAIL:seule@peu.test", `contacts-ok:${c.id}`] } } });
    await prisma.company.deleteMany({ where: { id: c.id } });
  }

  console.log("Sortie du Tri (2 emails et 1 mobile) : cycle démarré tout de suite, dans la liste « Nouvelles »");
  {
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const c = await company("Sortie Tri", {
      status: "TO_CONTACT",
      tier: "A",
      sector: "ZZ Sortie Tri",
      contacts: [{ name: "Marc Dupont", email: "marc.dupont@sortie-tri.test", phone: "06 11 22 33 44", isPrimary: true, isDecisionMaker: true }],
    });
    const prospecting = () => planned(c.id, { type: { in: ["CALL", "EMAIL", "LINKEDIN", "WHATSAPP"] } });
    check(!(await prisma.company.findUnique({ where: { id: c.id } })).readyAt && (await prospecting()).length === 0, "1 email et 1 mobile : toujours dans « À contacter », aucun cycle");
    const added = await act("triAddContact", c.id, form({ name: "Julie Martin", email: "julie.martin@sortie-tri.test", role: "Marketing" }));
    const after = await prisma.company.findUnique({ where: { id: c.id } });
    const tasks = await prospecting();
    check(
      added.ok && after.readyAt && after.cycleStartedAt && tasks.some((t) => t.type === "CALL" && t.date <= day(0, 23, 59)) && tasks.some((t) => t.type === "EMAIL"),
      "2 emails et 1 mobile : sortie du Tri, cycle démarré (appel 1 et mail 1 aujourd'hui)",
      JSON.stringify([added.error, tasks.map((t) => [t.type, t.cycleStage])])
    );
    const fresh = await get("/listes?liste=nouvelles");
    check(fresh.includes('data-testid="list-new"') && fresh.includes(`data-company="${c.id}"`), "et dans la liste « Nouvelles »");
    // Fiche A avec seulement contact@ : prévenue sur la carte du Tri (le mail d'un A ne part qu'à une personne nommée).
    const g = await company("Sortie Generique", { status: "TO_CONTACT", sector: "ZZ Sortie Generique", contacts: [{ name: "Contact", email: "contact@sortie-generique.test", isPrimary: true }] });
    check((await get(`/tri?mode=contacts&sector=${encodeURIComponent("ZZ Sortie Generique")}`)).includes('data-testid="tri-a-unreachable"'), "fiche A avec seulement contact@ : prévenue sur la carte du Tri");
    await prisma.calendarEntry.deleteMany({ where: { companyId: { in: [c.id, g.id] } } });
    await prisma.company.deleteMany({ where: { id: { in: [c.id, g.id] } } });
  }

  console.log("Séquence par personne : chaque contact a ses relances ; ils démarrent l'un après l'autre (J0 le 1er, J+1 le 2e, J+3 le 3e)");
  {
    const mkC = (n, i, extra = {}) => ({ name: n, email: `${n.split(" ")[0].toLowerCase()}@rotation.test`, phone: `06 40 00 00 0${i}`, ...extra });
    const c = await company("Rotation Contacts", {
      status: "TO_CONTACT",
      contacts: [
        mkC("Anne Premier", 1, { isPrimary: true, isDecisionMaker: true }),
        mkC("Bruno Second", 2, { role: "Marketing" }),
        mkC("Chloe Troisieme", 3, { role: "E-commerce" }),
        // Même numéro que la première (le standard) : pas un deuxième fil d'appels vers ce numéro.
        { name: "Denis Standard", phone: "06 40 00 00 01" },
      ],
    });
    const who = (id) => c.contacts.find((k) => k.id === id)?.name.split(" ")[0] ?? id;
    const show = (list) => JSON.stringify(list.map((t) => [who(t.contactId), t.cycleStage, ymd(t.date)]));
    const r = await act("startProspectSession", { ids: [c.id] }, "CALL", { claim: true });
    const j0 = await planned(c.id);
    const starts = (name) => j0.filter((t) => who(t.contactId) === name && ["COLD_CALL", "LINKEDIN_1", "MAIL_1"].includes(t.cycleStage));
    const startOn = (name, n) => starts(name).length === 3 && starts(name).every((t) => sameDay(t.date, n ? workday(n) : day(0)));
    check(r.ok && startOn("Anne", 0) && startOn("Bruno", 1) && startOn("Chloe", 3), "le 1er contact démarre à J0 sur tous ses canaux, le 2e à J+1, le 3e à J+3 : chacun sa séquence", show(j0));
    const wa = (name) => j0.find((t) => t.type === "WHATSAPP" && who(t.contactId) === name);
    check(wa("Anne") && sameDay(wa("Anne").date, workday(1)) && wa("Bruno") && sameDay(wa("Bruno").date, workday(2)), "WhatsApp : le lendemain du départ de chaque contact", show(j0.filter((t) => t.type === "WHATSAPP")));
    const denis = j0.filter((t) => who(t.contactId) === "Denis");
    check(denis.length === 1 && denis[0].type === "LINKEDIN", "contact au même numéro qu'un autre (standard) : pas de deuxième fil d'appels ni de WhatsApp vers ce numéro", show(denis));

    await act("recordProspectOutcome", j0.find((t) => t.cycleStage === "COLD_CALL" && who(t.contactId) === "Anne").id, "NO_ANSWER", form());
    const call2 = (await planned(c.id, { cycleStage: "COLD_CALL_2" }))[0];
    check(call2 && who(call2.contactId) === "Anne" && sameDay(call2.date, workday(1)), "appel 1 sans réponse : appel 2 à J+1 à la même personne", show(call2 ? [call2] : []));
    // Le 2e contact suit sa propre séquence : son Mail 1 (J+1) envoyé → sa relance, à lui, deux jours ouvrés plus tard.
    const brunoMail = j0.find((t) => t.cycleStage === "MAIL_1" && who(t.contactId) === "Bruno");
    await prisma.calendarEntry.update({ where: { id: brunoMail.id }, data: { date: day(0) } }); // J+1 arrivé
    await act("recordProspectOutcome", brunoMail.id, "SENT", form());
    const mails2 = await planned(c.id, { cycleStage: "MAIL_2" });
    check(mails2.length === 1 && who(mails2[0].contactId) === "Bruno" && sameDay(mails2[0].date, workday(2)), "Mail 1 envoyé au 2e contact : sa relance à lui, deux jours ouvrés après", show(mails2));

    // Contact ajouté à une fiche en cours : il démarre sa séquence aujourd'hui, sans attendre les relances des autres.
    const emma = await act("triAddContact", c.id, form({ name: "Emma Nouvelle", email: "emma@rotation.test" }));
    const hers = emma.ok ? await planned(c.id, { contactId: emma.result.id }) : [];
    check(hers.some((t) => t.cycleStage === "MAIL_1" && sameDay(t.date, workday(0))), "contact ajouté à une fiche en cours : son Mail 1 part aujourd'hui", JSON.stringify(emma.error ?? "") + show(hers));
    const count = () => prisma.calendarEntry.count({ where: { companyId: c.id, status: "PLANNED" } });
    const before = await count();
    await act("triSaveContactDetail", emma.result.id, "linkedin", "linkedin.com/in/emma-nouvelle");
    check((await count()) === before, "deuxième passage sur la fiche : aucune étape en double", JSON.stringify([before, await count()]));

    // Étapes arrêtées par un rappel promis : un contact ajouté n'y relance rien (les séquences reprendront si le rappel reste sans réponse).
    const held = await company("Rotation Rappel", { status: "TO_CONTACT", cycleStartedAt: day(-2), contacts: [mkC("Hugo Rappel", 7, { isPrimary: true })] });
    await task(held, "CALL", { date: day(1, 10), notes: "Rappel demandé" });
    await act("triAddContact", held.id, form({ name: "Ines Nouvelle", email: "ines@rotation.test" }));
    const heldTasks = await planned(held.id);
    check(heldTasks.length === 1 && heldTasks[0].notes === "Rappel demandé", "fiche en attente d'un rappel promis : le contact ajouté ne relance pas le schéma", JSON.stringify(heldTasks.map((t) => [t.type, t.cycleStage])));
    await prisma.calendarEntry.deleteMany({ where: { companyId: { in: [c.id, held.id] } } });
    await prisma.company.deleteMany({ where: { id: { in: [c.id, held.id] } } });
  }

  console.log("Séquence par personne : au premier passage du jour, les fiches déjà en cours donnent sa séquence à chaque contact (sans doublon)");
  {
    await prisma.user.deleteMany({ where: { name: "flowlanes" } });
    const u = await prisma.user.create({ data: { name: "flowlanes", displayName: "Flow Lanes", passwordHash: "x", role: "ADMIN" } });
    const saved = cookie;
    cookie = await sessionCookie("flowlanes");
    const two = (tag) => [
      { name: `Ugo ${tag}`, email: `ugo.${tag.toLowerCase()}@lanes.test`, phone: "06 50 00 00 01", isPrimary: true, isDecisionMaker: true },
      { name: `Vera ${tag}`, email: `vera.${tag.toLowerCase()}@lanes.test`, phone: "06 50 00 00 02" },
    ];
    // Fiche lancée avec l'ancienne rotation : le 1er contact a eu son J0 hier, les étapes suivantes étaient passées au 2e contact.
    const c = await company("Lanes Rattrapage", { status: "TO_CONTACT", assignedToId: u.id, cycleStartedAt: day(-1), contacts: two("Premier") });
    const [ugo, vera] = c.contacts;
    const mk = (contact, type, cycleStage, extra = {}) => prisma.calendarEntry.create({ data: { companyId: c.id, contactId: contact.id, ownerId: u.id, type, cycleStage, date: day(0), ...extra } });
    for (const [type, stage] of [["CALL", "COLD_CALL"], ["EMAIL", "MAIL_1"], ["LINKEDIN", "LINKEDIN_1"]]) await mk(ugo, type, stage, { status: "DONE", date: day(-1), completedAt: day(-1) });
    await mk(vera, "CALL", "COLD_CALL_2", { followUpNumber: 1 });
    await mk(vera, "WHATSAPP", "WHATSAPP_1");
    await mk(vera, "EMAIL", "MAIL_2", { date: workday(2), followUpNumber: 1 });
    await mk(ugo, "LINKEDIN", "LINKEDIN_2", { date: workday(3) });
    // Fiche en attente d'un rappel promis (étapes arrêtées) et fiche en pause : pas touchées.
    const held = await company("Lanes Rappel", { status: "TO_CONTACT", assignedToId: u.id, cycleStartedAt: day(-1), contacts: two("Rappel") });
    await prisma.calendarEntry.create({ data: { companyId: held.id, contactId: held.contacts[0].id, ownerId: u.id, type: "CALL", date: day(1, 10), notes: "Rappel demandé" } });
    const snoozed = await company("Lanes Pause", { status: "TO_CONTACT", assignedToId: u.id, cycleStartedAt: day(20), snoozedUntil: day(20), contacts: two("Pause") });
    await prisma.calendarEntry.create({ data: { companyId: snoozed.id, contactId: snoozed.contacts[0].id, ownerId: u.id, type: "CALL", cycleStage: "COLD_CALL", date: day(20) } });
    const today = ymd(day(0));
    const none = { CALL: 0, EMAIL: 0, LINKEDIN: 0, WHATSAPP: 0 };
    // Journée déjà préparée (avant la séquence par personne).
    await prisma.dayPlan.create({ data: { userId: u.id, day: today, data: { day: today, due: none, added: none, freeRatio: 1, busyMinutes: 0, balanced: true, at: new Date().toISOString() } } });
    if (weekend(day(0))) {
      ok("séquences à rattraper : pas testé le week-end");
    } else {
      await fetch(`${BASE}/today`, { headers: { cookie } }).then((r) => r.text());
      const all = await planned(c.id);
      const by = (k, stage) => all.find((e) => e.contactId === k.id && e.cycleStage === stage);
      const show = JSON.stringify(all.map((e) => [e.contactId === ugo.id ? "Ugo" : "Vera", e.cycleStage, ymd(e.date)]));
      check(
        by(ugo, "COLD_CALL_2") && by(ugo, "COLD_CALL_2").date > day(0, 23, 59) && by(ugo, "MAIL_2") && by(ugo, "MAIL_2").date > day(0, 23, 59),
        "fiche en cours : le 1er contact reprend ses propres relances (appel 2, mail 2), jamais le jour même",
        show
      );
      check(by(vera, "LINKEDIN_1") && sameDay(by(vera, "LINKEDIN_1").date, day(0)) && all.length === 8, "le 2e contact démarre aujourd'hui sur le canal où il n'avait rien ; ses étapes déjà prévues restent, sans doublon", show);
      check((await planned(held.id)).length === 1 && (await planned(snoozed.id)).length === 1, "fiche en attente d'un rappel promis, fiche en pause : rien n'est ajouté");
      const plan = (await prisma.dayPlan.findUnique({ where: { userId_day: { userId: u.id, day: today } } }))?.data;
      await prisma.dayPlan.update({ where: { userId_day: { userId: u.id, day: today } }, data: { data: { ...plan, lanes: false } } });
      await fetch(`${BASE}/today`, { headers: { cookie } }).then((r) => r.text());
      check(plan?.lanes === true && (await planned(c.id)).length === 8, "noté sur la journée ; un deuxième passage ne pose aucune étape en double", JSON.stringify([plan?.lanes, (await planned(c.id)).length]));
    }
    cookie = saved;
    await prisma.calendarEntry.deleteMany({ where: { companyId: { in: [c.id, held.id, snoozed.id] } } });
    await prisma.company.deleteMany({ where: { id: { in: [c.id, held.id, snoozed.id] } } });
    await prisma.user.deleteMany({ where: { id: u.id } });
  }

  console.log("Secteur d'après le code NAF (fabricants, grossistes), « Autre » remplacé, vente à distance (47.91) laissée au site");
  {
    check(
      sectorOfNaf("14.13Z") === "Mode & accessoires" && sectorOfNaf("15.12Z") === "Mode & accessoires" && sectorOfNaf("46.45Z") === "Beauté & cosmétique" && sectorOfNaf("47.77Z") === "Bijoux & montres" && sectorOfNaf("47.91B") === "",
      "codes NAF : fabrication et gros reconnus, vente à distance sans secteur"
    );
    const n = await prisma.company.create({ data: { name: `${PREFIX}NAF Fabricant`, sector: "Autre", naf: "14.13Z", relevance: "MEDIUM", status: "TO_CONTACT" } });
    const rn = await act("triCompleteFiche", n.id);
    check(rn.ok && rn.result.sector === "Mode & accessoires", "secteur « Autre » + NAF 14.13 connu : classée « Mode & accessoires »", JSON.stringify(rn.result?.sector ?? rn.error));
    const a = await prisma.company.create({ data: { name: `${PREFIX}NAF Autre`, sector: "Autre", relevance: "MEDIUM", status: "TO_CONTACT" } });
    const ra = await act("triSetPappers", a.id, "900315151");
    check(ra.ok && (await prisma.company.findUnique({ where: { id: a.id } })).sector === "Sport & outdoor", "secteur « Autre » remplacé par celui de l'annuaire (47.64)", JSON.stringify(ra.error));
    await prisma.company.deleteMany({ where: { id: { in: [n.id, a.id] } } });
  }

  console.log("Corbeille : « Vider la corbeille » efface pour de bon ce qui était affiché, réservé aux administrateurs");
  {
    const get = async (path, ck = cookie) => (await fetch(`${BASE}${path}`, { headers: { cookie: ck } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const a = await company("Corbeille A");
    const b = await company("Corbeille B");
    await prisma.deletedCompany.createMany({ data: [a, b].map((x) => ({ companyId: x.id, name: x.name, snapshot: {}, deletedById: owner.id })) });
    await prisma.company.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    const page = await get("/companies/corbeille");
    const count = await prisma.deletedCompany.count();
    check(page.includes('data-testid="empty-trash"') && page.includes(`Vider la corbeille (${count})`), "bouton « Vider la corbeille » avec le nombre de fiches", String(count));
    const shownAt = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 20));
    const late = await prisma.deletedCompany.create({ data: { companyId: "flow-late", name: `${PREFIX}Corbeille Tardive`, snapshot: {}, deletedById: owner.id } });
    const alexis = await sessionCookie("alexis");
    const saved = cookie;
    cookie = alexis;
    const refused = await act("emptyTrash", shownAt);
    cookie = saved;
    check(!refused.ok && (await prisma.deletedCompany.count()) === count + 1, "profil restreint : refusé, rien n'est effacé");
    const r = await act("emptyTrash", shownAt);
    const left = await prisma.deletedCompany.findMany({ select: { id: true } });
    check(r.ok && r.result.deleted === count && left.length === 1 && left[0].id === late.id, "corbeille vidée ; une fiche supprimée après l'affichage reste", JSON.stringify([r.result, left.length]));
    await prisma.deletedCompany.deleteMany({ where: { id: late.id } });
    check(!(await get("/companies/corbeille")).includes('data-testid="empty-trash"'), "corbeille vide : plus de bouton");
  }

  console.log("Listes : lancer la prospection de la liste canal par canal (session dans le cockpit)");
  {
    const get = async (path, ck = cookie) => (await fetch(`${BASE}${path}`, { headers: { cookie: ck } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const S = "ZZ Lancer";
    const call = await company("Lancer Appel", { status: "TO_CONTACT", sector: S, contacts: [{ name: "Ali Appel", phone: "06 11 22 33 44", email: "ali@lancer.test", isPrimary: true }] });
    const mail = await company("Lancer Mail", { status: "TO_CONTACT", sector: S, contacts: [{ name: "Mo Mail", email: "mo@lancer.test", isPrimary: true }] });
    const html = await get(`/listes?liste=${encodeURIComponent(S)}`);
    const btn = (ch) => html.match(new RegExp(`<button[^>]*data-channel="${ch}"[^>]*aria-label="[^"]*\\((\\d+)\\)"`))?.[1];
    check(html.includes('data-testid="launch-list-session"') && btn("CALL") === "1" && btn("EMAIL") === "2" && btn("LINKEDIN") === "2", "boutons ▶ « Lancer les appels / les mails / LinkedIn » : les fiches joignables sur chaque canal (les trois tournent en parallèle)", JSON.stringify([btn("CALL"), btn("EMAIL"), btn("LINKEDIN")]));
    const r = await act("startProspectSession", { ids: [call.id] }, "CALL", { claim: true });
    const cockpit = r.ok ? await get(`/prospecter?canal=CALL&session=${r.result.sessionId}`) : "";
    check(r.ok && r.result.ok && cockpit.includes(call.name) && !cockpit.includes(mail.name), "appels lancés : le cockpit s'ouvre sur les entreprises de la liste", JSON.stringify(r.result ?? r.error));
    check(cockpit.includes('href="/listes"') && cockpit.includes("Retour aux Listes"), "le retour ramène aux Listes");
    const m = await act("startProspectSession", { ids: [mail.id] }, "EMAIL", { claim: true });
    const task = await prisma.calendarEntry.findFirst({ where: { companyId: mail.id, type: "EMAIL", status: "PLANNED" } });
    check(m.ok && m.result.ok && task && sameDay(task.date, day(0)), "mails lancés : tâche mail du jour (Mail 1)", JSON.stringify(m.result ?? m.error));

    // Sales (profil restreint) : depuis les Listes, sur ses entreprises et celles sans responsable (qui lui reviennent), jamais celles d'un collègue
    const alexis = await prisma.user.findUniqueOrThrow({ where: { name: "alexis" } });
    const free = await company("Lancer Libre", { status: "TO_CONTACT", sector: S, assignedToId: null, contacts: [{ name: "Lia Libre", phone: "06 22 33 44 55", isPrimary: true }] });
    const saved = cookie;
    cookie = await sessionCookie("alexis");
    const denied = await act("startProspectSession", { ids: [free.id] }, "CALL");
    const own = await act("startProspectSession", { ids: [free.id, call.id] }, "CALL", { claim: true });
    cookie = saved;
    const freeAfter = await prisma.company.findUnique({ where: { id: free.id } });
    check(!denied.result?.ok && own.result?.ok && own.result.count === 1 && freeAfter.assignedToId === alexis.id, "Sales : session lancée sur l'entreprise sans responsable (qui lui revient), pas sur celle d'un collègue", JSON.stringify([denied.result, own.result]));
    await prisma.company.deleteMany({ where: { id: { in: [call.id, mail.id, free.id] } } });
  }

  console.log("Clients : l'action mise en avant suit l'étape — Pilote 2, Pilote 1, test, avant test, démo, déployés (appels, mails, LinkedIn)");
  {
    const stages = ["DEPLOYMENT", "DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2"];
    const made = [];
    for (const st of stages) {
      const c = await company(`Prio ${st}`, { status: st, contacts: [{ name: `Prio ${st}`, phone: "06 44 55 66 77", email: `prio.${st.toLowerCase()}@prio.test`, isPrimary: true }] });
      await task(c, "CALL", { date: day(0, 9) });
      await task(c, "EMAIL", { date: day(0, 9) });
      made.push(c);
    }
    const order = async (canal) => {
      const html = (await fetch(`${BASE}/suivre?canal=${canal}&who=all`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
      // Ordre de la file : celui des fiches dans les données de la page (« "company":{"id":… »).
      return made.map((c) => [c.name.replace(`${PREFIX}Prio `, ""), html.indexOf(`company\\":{\\"id\\":\\"${c.id}`)]).filter(([, at]) => at > -1).sort((a, b) => a[1] - b[1]).map(([n]) => n);
    };
    const want = ["PILOT_2", "PILOT_1", "TESTING", "AWAITING_TEST", "DEMO_SCHEDULED", "DEPLOYMENT"];
    const calls = await order("CALL");
    check(JSON.stringify(calls) === JSON.stringify(want), "appels : Pilote 2, Pilote 1, test, avant test, démo, déployé", JSON.stringify(calls));
    const mails = await order("EMAIL");
    check(JSON.stringify(mails) === JSON.stringify(want), "mails : même ordre", JSON.stringify(mails));
    // Un rappel promis dont l'heure approche passe quand même en premier.
    const soon = new Date(Date.now() + 5 * 60_000);
    if (soon.getHours() !== 9 || soon.getMinutes() !== 0) {
      const demo = made[stages.indexOf("DEMO_SCHEDULED")];
      await task(demo, "CALL", { date: soon, notes: "Rappel demandé" });
      const withCallback = await order("CALL");
      check(withCallback[0] === "DEMO_SCHEDULED", "un rappel promis dont l'heure approche passe avant l'ordre des étapes", JSON.stringify(withCallback));
    }
    await prisma.company.deleteMany({ where: { id: { in: made.map((c) => c.id) } } });
  }

  console.log("P&L : chiffre d'affaires mensuel simulé à partir des clients (tarif, premier mois payé), depuis octobre 2026");
  {
    const get = async (path, ck = cookie) => (await fetch(`${BASE}${path}`, { headers: { cookie: ck } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const total = (html, m) => Number((html.match(new RegExp(`data-total-month="${m}"[^>]*>([^<]*)<`))?.[1] ?? "").replace(/[^0-9]/g, "") || "0");
    const before = await get("/pnl");
    const a = await company("PnL Pilote", { status: "PILOT_1" });
    const b = await company("PnL Deploye", { status: "DEPLOYMENT" });
    const prospect = await company("PnL Prospect", { status: "TO_CONTACT" });
    const r1 = await act("setCompanyBilling", a.id, { monthlyPrice: 1000, billingStart: "2026-10" });
    const r2 = await act("setCompanyBilling", b.id, { monthlyPrice: 500, billingStart: "2026-12" });
    check(r1.ok && r2.ok, "tarif et premier mois enregistrés", JSON.stringify([r1.error, r2.error]));
    const after = await get("/pnl");
    const delta = (m) => total(after, m) - total(before, m);
    check(delta("2026-10") === 1000 && delta("2026-11") === 1000 && delta("2026-12") === 1500 && delta("2027-09") === 1500, "CA par mois : 1 000 € dès octobre, 1 500 € à partir de décembre", JSON.stringify(["2026-10", "2026-11", "2026-12"].map(delta)));
    check(after.includes(`data-pnl-row="${a.id}"`) && after.includes(`data-pnl-row="${b.id}"`) && !after.includes(`data-pnl-row="${prospect.id}"`), "seulement les clients de la page Clients (pas les prospects)");
    check(['data-pnl-group="PILOT_1"', 'data-pnl-group="DEPLOYMENT"', 'aria-label="Tout « En attente de pilote »"'].every((x) => after.includes(x)), "une case par statut, une case par client");
    check(after.includes('href="/pnl"') && after.indexOf('href="/pnl"') > after.indexOf('href="/companies"'), "onglet « P&L » à droite d'« Entreprises »");
    const bad = await act("setCompanyBilling", a.id, { monthlyPrice: -5 });
    const badMonth = await act("setCompanyBilling", a.id, { billingStart: "2026-09" });
    check(!bad.ok && !badMonth.ok, "tarif négatif ou mois avant octobre 2026 refusés");
    const sales = await sessionCookie("alexis");
    const saved = cookie;
    cookie = sales;
    const denied = await act("setCompanyBilling", a.id, { monthlyPrice: 1 });
    cookie = saved;
    const salesPage = await fetch(`${BASE}/pnl`, { headers: { cookie: sales }, redirect: "manual" });
    check(!denied.ok && salesPage.status >= 300 && salesPage.status < 400, "réservé aux administrateurs (page et tarifs)", String(salesPage.status));
    await prisma.company.deleteMany({ where: { id: { in: [a.id, b.id, prospect.id] } } });
  }

  console.log("Modèles : toutes les étapes du cycle (mail, LinkedIn, cold call), scripts adaptés au poste du contact");
  {
    const seeded = await prisma.emailTemplate.findMany({ where: { id: { startsWith: "seed-" } }, select: { name: true, channel: true } });
    const has = (name, channel) => seeded.some((t) => t.name === name && t.channel === channel);
    const named = (prefix, channel) => seeded.some((t) => t.name.startsWith(prefix) && t.channel === channel);
    const stagesOk = [["Cold call", "CALL"], ["Cold call 2", "CALL"], ...["Cold call", "Mail 1", "Cold call 2", "Mail 2", "Mail 3"].map((n) => [n, "LINKEDIN"])].every(([n, c]) => has(n, c)) && ["Mail 1 ·", "Mail 2 ·", "Mail 3 ·"].every((n) => named(n, "EMAIL"));
    const clientsOk =
      ["Confirmation de démo", "Lancement de l'essai", "Suivi de l'essai", "Suivi du pilote", "Suivi de déploiement", "Réactivation"].every((n) => ["CALL", "LINKEDIN"].every((c) => has(n, c)) && named(n, "EMAIL"));
    check(stagesOk && clientsOk, "un modèle par étape et par canal (prospection et clients), dans Gestion › Modèles", JSON.stringify(seeded.length));
    const page = async (canal, focus) => (await fetch(`${BASE}/prospecter?canal=${canal}&who=all&focus=${focus}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const ecom = await company("Script Ecommerce", { status: "TO_CONTACT", contacts: [{ name: "Inès Web", role: "Responsable e-commerce", phone: "06 33 44 55 66", isPrimary: true }] });
    const t3 = await task(ecom, "CALL", { cycleStage: "COLD_CALL_2" });
    const html = await page("CALL", t3.id);
    check(html.includes("avez-vous eu l&#x27;occasion de lire mon mail") && html.includes("Adapté au poste : E-commerce") && html.includes("a besoin de conseils, pas de filtres en plus"), "Cold call 2 d'un responsable e-commerce : script « Cold call 2 », accroche e-commerce", html.includes("Adapté au poste") ? "accroche ?" : "badge absent");
    const boss = await company("Script Dirigeant", { status: "TO_CONTACT", contacts: [{ name: "Paul Patron", role: "Fondateur & CEO", phone: "06 33 44 55 67", isPrimary: true }] });
    const t2 = await task(boss, "CALL", { cycleStage: "COLD_CALL" });
    const html2 = await page("CALL", t2.id);
    check(html2.includes("Je souhaiterais parler à") && html2.includes("Adapté au poste : Dirigeant") && html2.includes("met un excellent vendeur IA au cœur de") && html2.includes("Quel est aujourd&#x27;hui votre taux de conversion"), "Cold call d'un fondateur : script « Cold call », accroche et questions de dirigeant");
    // Appel 5 sans script à lui : celui de l'appel d'avant qui en a un (Cold call 2). WhatsApp 2 : son propre message.
    await prisma.calendarEntry.update({ where: { id: t3.id }, data: { cycleStage: "COLD_CALL_5" } });
    const html5 = await page("CALL", t3.id);
    const wa2 = await task(ecom, "WHATSAPP", { cycleStage: "WHATSAPP_2" });
    const htmlWa = await page("WHATSAPP", wa2.id);
    check(html5.includes("avez-vous eu l&#x27;occasion de lire mon mail") && htmlWa.includes("Je me permets de vous écrire ici"), "Cold call 5 : script du Cold call 2 ; WhatsApp 2 : son message", html5.match(/Cold call \d?/)?.[0]);
    await prisma.company.deleteMany({ where: { id: { in: [ecom.id, boss.id] } } });
  }

  console.log("Playbook commercial : chaque mail proposé selon la fonction du contact et le CMS de la boutique");
  {
    // Texte affiché seulement : les données de la page (scripts) contiennent tous les modèles.
    const page = async (focus) =>
      (await fetch(`${BASE}/prospecter?canal=EMAIL&who=all&focus=${focus}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
    const mail = async (name, role, cms, opts = {}) => {
      // Sans CA, donc sans Tier : les modèles écrits pour un Tier ne s'appliquent pas, seuls la fonction et le CMS comptent.
      const c = await company(name, { status: "TO_CONTACT", revenue: null, cms, sector: opts.sector ?? null, contacts: [{ name: "Camille Essai", role, email: `camille@${name.toLowerCase().replace(/\W+/g, "")}.fr`, isPrimary: true }] });
      // Une relance suppose les mails d'avant dans l'historique du contact (l'étape proposée suit ce qui a vraiment été envoyé).
      const before = Number((opts.stage ?? "MAIL_1").slice(-1)) - 1;
      for (let i = 0; i < before; i++) await prisma.interaction.create({ data: { companyId: c.id, contactId: c.contacts[0].id, type: "EMAIL", content: "Mail envoyé", date: day(-7 + i) } });
      const t = await task(c, "EMAIL", { cycleStage: opts.stage ?? "MAIL_1", notes: opts.notes ?? null });
      return { c, html: await page(t.id) };
    };
    const cases = [
      ["CEO PrestaShop", "Fondateur & CEO", "PRESTASHOP", {}, "votre différence se joue aussi dans le conseil autour de", "Mail 1 · CEO / fondateur"],
      ["Ecom PrestaShop", "Responsable e-commerce", "PRESTASHOP", {}, "ne connaît pas toujours la référence", "Mail 1 · PrestaShop / WooCommerce"],
      ["Ecom Shopify", "E-commerce manager", "SHOPIFY", {}, "Comme vous êtes sur Shopify, on peut commencer par un test sur thème brouillon", "Mail 1 · Mid-market Shopify"],
      ["Inconnu Shopify", null, "SHOPIFY", {}, "vos clients gagneraient probablement à pouvoir demander conseil", "Mail 1 · Petit marchand Shopify (poste inconnu)"],
      ["CDO", "Chief Digital Officer", null, {}, "Faire entrer l&#x27;IA dans le parcours d&#x27;achat", "Mail 1 · CDO"],
      ["DSI Relance", "DSI", "MAGENTO", { stage: "MAIL_3" }, "une dernière fois concernant Parcel", "Mail 3 · Relance 2 DSI"],
      ["Senior Relance", "Président", null, { stage: "MAIL_2" }, "sans passer par un long deck", "Mail 2 · Décideur très senior"],
      ["Apres Appel", "Responsable e-commerce", "PRESTASHOP", { notes: "Envoyer le mail demandé (à sa demande)" }, "Je vous joins quelques visuels pour que vous puissiez voir", "« Veut un mail » : Après appel · Magento / PrestaShop"],
    ];
    const made = [];
    for (const [name, role, cms, opts, phrase, label] of cases) {
      const { c, html } = await mail(name, role, cms, opts);
      made.push(c.id);
      check(html.includes(phrase), `${label}`, html.includes("Adapté au poste") ? "autre modèle" : "badge absent");
      if (cms && cms !== "SHOPIFY") check(!html.includes("apps.shopify.com"), `${label} : aucun lien Shopify pour une boutique ${cms}`);
    }
    const trail = await mail("Trail Running Shop", "Fondatrice", "PRESTASHOP", { sector: "Sport & outdoor" });
    made.push(trail.c.id);
    check(trail.html.includes("Je prépare mon premier marathon") && trail.html.includes("Adapté au poste : Dirigeant"), "accroche métier du playbook remplie selon ce que vend la boutique, badge du poste");
    const gestion = (await fetch(`${BASE}/gestion?tc=EMAIL&tv=SALES&tt=ALL`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(gestion.includes("Pour : Dirigeant") && gestion.includes("hors Shopify") && gestion.includes('data-testid="template-targets"'), "Gestion › Modèles : ciblage affiché et modifiable (fonctions, CMS)");
    await prisma.company.deleteMany({ where: { id: { in: made } } });
  }

  console.log("Tiers : le CA choisit le Tier, sans CA pas de Tier ; chaque Tier a son schéma ; pastille modifiable sur la fiche");
  {
    const visible = (h) => h.replace(/<!-- -->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
    const t3 = await company("Tier Petit", { revenue: 400_000, sector: "Sport & outdoor", contacts: [{ name: "Contact", phone: "06 21 21 21 21", email: "contact@tierpetit.fr", isPrimary: true }] });
    const t2 = await company("Tier Moyen", { revenue: 20_000_000, sector: "Sport & outdoor" });
    const t1 = await company("Tier Grand", { revenue: 45_000_000, sector: "Sport & outdoor", contacts: [{ name: "Gilles Grand", role: "Directeur e-commerce", phone: "06 22 22 22 22", email: "gilles@tiergrand.fr", isDecisionMaker: true, isPrimary: true }] });
    const none = await company("Sans CA", { revenue: null, sector: "Sport & outdoor" });
    const zero = await company("CA Zero", { revenue: 0, sector: "Sport & outdoor" });
    await act("refreshTiers");
    const tiers = Object.fromEntries((await prisma.company.findMany({ where: { id: { in: [t3.id, t2.id, t1.id, none.id, zero.id] } }, select: { id: true, tier: true } })).map((x) => [x.id, x.tier]));
    check(tiers[t3.id] === "T3" && tiers[t2.id] === "T2" && tiers[t1.id] === "T1" && tiers[none.id] === null && tiers[zero.id] === null, "Tier d'après le CA : < 1 M€ Tier 3, jusqu'à 20 M€ Tier 2, au-delà Tier 1 ; CA absent ou à zéro : pas de Tier", JSON.stringify(Object.values(tiers)));

    // Schéma propre au Tier : le 2e appel n'est pas à la même date, le Tier 3 s'arrête avant.
    const c1 = await act("openCycleTask", t3.id);
    const c3 = await act("openCycleTask", t1.id);
    const nextCall = async (c, id) => {
      await act("recordProspectOutcome", id, "NO_ANSWER", form({}));
      return prisma.calendarEntry.findFirst({ where: { companyId: c.id, status: "PLANNED", type: "CALL" }, orderBy: { date: "asc" } });
    };
    const call1 = await prisma.calendarEntry.findFirst({ where: { companyId: t3.id, status: "PLANNED", type: "CALL" } });
    const call3 = await prisma.calendarEntry.findFirst({ where: { companyId: t1.id, status: "PLANNED", type: "CALL" } });
    const next1 = await nextCall(t3, call1.id);
    const next3 = await nextCall(t1, call3.id);
    check(c1.ok && c3.ok && next1?.cycleStage === "COLD_CALL_2" && sameDay(next1.date, workday(2)) && next3?.cycleStage === "COLD_CALL_2" && sameDay(next3.date, workday(3)), "schéma propre au Tier : 2e appel à J+2 en Tier 3, à J+3 en Tier 1", JSON.stringify([next1?.date, next3?.date]));
    await prisma.calendarEntry.update({ where: { id: next1.id }, data: { date: new Date() } });
    const end1 = await act("recordProspectOutcome", next1.id, "NO_ANSWER", form({}));
    // Même cadence pour tous les Tiers : le Tier 3 a aussi son 3e appel.
    check(end1.ok && (await prisma.calendarEntry.findFirst({ where: { companyId: t3.id, status: "PLANNED", type: "CALL" } }))?.cycleStage === "COLD_CALL_3", "Tier 3 : 3e appel, comme les autres Tiers (même cadence)", JSON.stringify(end1.error));
    const mailT3 = await prisma.calendarEntry.findFirst({ where: { companyId: t3.id, type: "EMAIL" } });
    check(!!mailT3, "Tier 3 : le mail peut partir à une boîte générale (contact@)");

    const listes = visible(await fetch(`${BASE}/listes?who=all&liste=ca-non-indique`, { headers: { cookie } }).then((r) => r.text()));
    check(listes.includes('data-testid="list-no-ca"') && listes.includes(`data-company="${none.id}"`) && listes.includes(`data-company="${zero.id}"`) && !listes.includes(`data-company="${t2.id}"`) && listes.includes('data-testid="pappers-link"'), "Prospection › CA non indiqué : les fiches sans Tier, avec la case du lien Pappers");
    const sector = await fetch(`${BASE}/listes?who=all&liste=${encodeURIComponent("Sport & outdoor")}&tier=T2`, { headers: { cookie } }).then((r) => r.text());
    check(sector.includes(`data-company="${t2.id}"`) && !sector.includes(`data-company="${t1.id}"`) && !sector.includes(`data-company="${none.id}"`) && sector.includes('data-tier="T2"'), "Prospection : filtre Tier, pastille visible, fiches sans Tier seulement dans « CA non indiqué »");

    const fiche = visible(await fetch(`${BASE}/companies/${t1.id}`, { headers: { cookie } }).then((r) => r.text()));
    check(fiche.includes('data-testid="tier-select"') && fiche.includes('data-tier="T1"') && fiche.includes("Grandes enseignes") && !fiche.includes("Top Target"), "fiche : pastille du Tier à la place de Top Target");
    const locked = await act("setCompanyTier", none.id, "T2");
    await prisma.company.update({ where: { id: none.id }, data: { notes: "modifiée" } });
    await act("refreshTiers");
    const n2 = await prisma.company.findUnique({ where: { id: none.id }, select: { tier: true, tierLocked: true } });
    check(locked.ok && n2.tier === "T2" && n2.tierLocked, "Tier choisi à la main sur la fiche : gardé au recalcul", JSON.stringify(n2));
    await act("setCompanyTier", none.id, "");
    check((await prisma.company.findUnique({ where: { id: none.id } })).tier === null, "« Automatique » : retour au calcul (sans CA : pas de Tier)");
    const generic = await company("Tier generique", { contacts: [{ name: "Contact", email: "contact@tgenerique.fr", isPrimary: true }] });
    const g = await act("openCycleTask", generic.id);
    check(!g.ok && /personne nommée/.test(g.error ?? ""), "Tier 2 : pas de mail à contact@ : « trouve le décideur »", JSON.stringify(g));
    const gf = visible(await fetch(`${BASE}/companies/${generic.id}`, { headers: { cookie } }).then((r) => r.text()));
    check(gf.includes('data-testid="find-decider"'), "fiche sans décideur nommé : « Trouver le dirigeant »");
    await prisma.company.update({ where: { id: generic.id }, data: { siren: "900315151" } });
    const d = await act("findCompanyDecider", generic.id);
    const boss = await prisma.contact.findFirst({ where: { companyId: generic.id, isDecisionMaker: true } });
    check(d.ok && d.result?.name === "Oriana Peel" && boss?.role === "Gérant", "dirigeant trouvé dans l'annuaire et ajouté comme décideur", JSON.stringify([d.result, boss?.name]));
    await prisma.company.deleteMany({ where: { id: { in: [t3.id, t2.id, t1.id, none.id, zero.id, generic.id] } } });
  }

  console.log("Pas intéressé : motif en un clic (« Perdu », motif noté ; mauvaise personne : les autres contacts prennent le relais)");
  {
    const p1 = await company("Refus budget", { relevance: "VERY" });
    const t3 = await task(p1, "CALL", { cycleStage: "COLD_CALL" });
    const r1 = await act("recordProspectOutcome", t3.id, "NOT_INTERESTED", form({ reason: "BUDGET" }));
    const [e1, c1, i1] = await Promise.all([
      prisma.calendarEntry.findUnique({ where: { id: t3.id } }),
      prisma.company.findUnique({ where: { id: p1.id } }),
      prisma.interaction.findFirst({ where: { companyId: p1.id }, orderBy: { createdAt: "desc" } }),
    ]);
    check(r1.ok && e1.outcome === "NOT_INTERESTED" && e1.reason === "BUDGET" && c1.status === "LOST" && i1.content.startsWith("Pas intéressé · Pas de budget"), "« Pas de budget » : motif noté, l'entreprise passe en « Perdu »", JSON.stringify([e1.outcome, e1.reason, c1.status, i1?.content]));
    const p2 = await company("Refus personne", { relevance: "VERY", contacts: [{ name: "Mauvais Contact", phone: "06 31 31 31 31", isPrimary: true }, { name: "Bon Contact", phone: "06 32 32 32 32", isDecisionMaker: true }] });
    const wrong = p2.contacts.find((x) => x.name === "Mauvais Contact");
    const t2 = await task(p2, "CALL", { cycleStage: "COLD_CALL", contact: wrong });
    const r2 = await act("recordProspectOutcome", t2.id, "NOT_INTERESTED", form({ reason: "WRONG_PERSON" }));
    const [next, w, c2] = await Promise.all([
      prisma.calendarEntry.findFirst({ where: { companyId: p2.id, status: "PLANNED", type: "CALL" }, include: { contact: true } }),
      prisma.contact.findUnique({ where: { id: wrong.id } }),
      prisma.company.findUnique({ where: { id: p2.id } }),
    ]);
    check(r2.ok && next?.contact?.name === "Bon Contact" && next.cycleStage === "COLD_CALL" && w.stoppedChannels.includes("CALL") && !c2.snoozedUntil, "« Mauvaise personne » : contact arrêté, l'autre contact démarre sa séquence demain (Cold call), pas de pause", JSON.stringify([next?.contact?.name, w.stoppedChannels, c2.snoozedUntil, r2.result?.summary]));
    const page = (await fetch(`${BASE}/prospecter?canal=CALL&who=all`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(page.includes("Passe en « Perdu » (motif en un clic)"), "cockpit : « Pas intéressé » annonce « Perdu » et le choix du motif");
    await prisma.company.deleteMany({ where: { id: { in: [p1.id, p2.id] } } });
  }

  console.log("« En cours » (Mail, LinkedIn) : discussion avec quelqu'un de la boîte, prospection en pause 2 semaines puis reprise ; annulable");
  {
    const p = await company("En discussion", { relevance: "VERY", contacts: [{ name: "Ana Talks", email: "ana@en-discussion.test", phone: "06 33 33 33 33", isPrimary: true }] });
    const j0 = day(-2);
    await prisma.company.update({ where: { id: p.id }, data: { cycleStartedAt: j0 } });
    const mail = await task(p, "EMAIL", { cycleStage: "MAIL_2" });
    const link = await task(p, "LINKEDIN", { cycleStage: "LINKEDIN_3", date: day(3) });
    const promised = await task(p, "CALL", { date: day(1, 15), notes: "Rappel demandé" });
    const r = await act("recordProspectOutcome", mail.id, "IN_TALKS", form());
    const get = (id) => prisma.calendarEntry.findUnique({ where: { id } });
    const [m, l, pr, c, note] = await Promise.all([
      get(mail.id),
      get(link.id),
      get(promised.id),
      prisma.company.findUnique({ where: { id: p.id } }),
      prisma.interaction.findFirst({ where: { companyId: p.id }, orderBy: { createdAt: "desc" } }),
    ]);
    const gap = (a, b) => Math.round((new Date(a) - new Date(b)) / 86_400_000);
    check(
      r.ok && m.status === "PLANNED" && gap(m.date, mail.date) >= 14 && gap(l.date, link.date) >= 14 && sameDay(pr.date, promised.date) && gap(c.cycleStartedAt, j0) >= 14 && c.snoozedUntil && sameDay(c.snoozedUntil, m.date),
      "« En cours » : l'étape et les suivantes décalées de 2 semaines (J0 aussi), fiche en pause jusque-là, le rappel promis reste",
      JSON.stringify([r.error, m.status, m.date, l.date, pr.date, c.snoozedUntil])
    );
    check(note?.type === "NOTE" && note.content === "En cours" && r.result.summary.includes("en pause jusqu'au"), "« En cours » noté dans l'historique (pas compté comme mail envoyé)", JSON.stringify([note?.type, note?.content, r.result?.summary]));
    const u = await act("undoProspectAction", r.result.undo);
    const [m2, l2, c2] = await Promise.all([get(mail.id), get(link.id), prisma.company.findUnique({ where: { id: p.id } })]);
    check(u.ok && sameDay(m2.date, mail.date) && sameDay(l2.date, link.date) && c2.snoozedUntil === null && sameDay(c2.cycleStartedAt, j0), "annuler « En cours » : dates et pause remises comme avant", JSON.stringify([m2.date, l2.date, c2.snoozedUntil]));
    await prisma.calendarEntry.update({ where: { id: link.id }, data: { date: day(0) } });
    for (const [canal, t] of [["EMAIL", mail], ["LINKEDIN", link]]) {
      const page = (await fetch(`${BASE}/prospecter?canal=${canal}&who=all&focus=${t.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
      check(page.includes("prospection en pause 2 semaines"), `cockpit ${canal} : bouton « En cours »`);
    }
    await prisma.company.deleteMany({ where: { id: p.id } });
  }

  console.log("Export « Fiches à compléter » : moins de 3 mails et moins de 3 numéros, dans un Excel");
  {
    const empty = await company("Export Vide", { tier: "T1", contacts: [{ name: "Léa Seule", email: "lea@vide.test", role: "CMO" }] });
    const full = await company("Export Complète", {
      contacts: [1, 2, 3].map((i) => ({ name: `Contact ${i}`, email: `c${i}@complete.test`, phone: `06 4${i} 00 00 0${i}` })),
    });
    const lost = await company("Export Perdue", { status: "LOST", contacts: [] });
    const res = await fetch(`${BASE}/api/export/a-completer`, { headers: { cookie } });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await res.arrayBuffer()));
    const sheet = wb.worksheets[0];
    const head = sheet.getRow(1).values.slice(1);
    const rows = [];
    sheet.eachRow((r, i) => i > 1 && rows.push(Object.fromEntries(head.map((h, j) => [h, r.getCell(j + 1).value]))));
    const mine = rows.find((r) => r.Entreprise === empty.name);
    check(
      res.ok && mine?.Mails === 1 && mine?.Numéros === 0 && mine?.["Il manque"] === "2 mails, 3 numéros" && mine?.Tier === "Tier 1" && String(mine?.["Contacts déjà sur la fiche"]).includes("Léa Seule (CMO)") && mine?.["Fiche CRM"]?.hyperlink?.endsWith(`/companies/${empty.id}`),
      "fiche avec 1 mail et 0 numéro : dans l'export, avec ce qui manque, ses contacts et le lien vers la fiche",
      JSON.stringify(mine)
    );
    check(!rows.some((r) => r.Entreprise === full.name || r.Entreprise === lost.name), "fiche complète (3 mails, 3 numéros) et fiche perdue : absentes");
    await prisma.company.deleteMany({ where: { id: { in: [empty.id, full.id, lost.id] } } });
  }

  console.log("Gestion › Modèles : export PDF par Tier et par étape");
  {
    const tpl = await prisma.emailTemplate.create({
      data: { name: "Flow PDF Relance", channel: "EMAIL", volet: "SALES", stage: "MAIL_2", tiers: ["T3"], subject: "Objet **test**", body: "Bonjour [Prénom],\n\nVoici [notre agenda](https://exemple.test/rdv).\n\nÀ bientôt 🙂" },
    });
    const res = await fetch(`${BASE}/gestion/modeles/pdf?tc=EMAIL&tv=SALES&download=1`, { headers: { cookie } });
    const bytes = Buffer.from(await res.arrayBuffer());
    const { PDFDocument } = await import("pdf-lib");
    const doc = res.ok ? await PDFDocument.load(bytes) : null;
    check(
      res.ok && res.headers.get("content-type") === "application/pdf" && /attachment; filename="modeles-mails-sales-/.test(res.headers.get("content-disposition")) && doc.getPageCount() >= 4 && doc.getTitle() === "Modèles mails · Sales",
      "PDF des modèles mails : téléchargé, une page par Tier et « Communs » au moins (emoji et mise en forme sans erreur)",
      JSON.stringify([res.status, res.headers.get("content-disposition"), doc?.getPageCount()])
    );
    const gestion = await fetch(`${BASE}/gestion?tc=EMAIL#modeles`, { headers: { cookie } }).then((r) => r.text());
    check(gestion.includes('data-testid="templates-pdf"') && gestion.includes("/gestion/modeles/pdf?tc=EMAIL&amp;tv=SALES&amp;download=1"), "Gestion › Modèles : bouton « Exporter en PDF »");
    const alexis = await fetch(`${BASE}/gestion/modeles/pdf`, { headers: { cookie: await sessionCookie("alexis") } });
    check(alexis.status === 403 || (await prisma.user.findUnique({ where: { name: "alexis" } })).role !== "RESTRICTED", "profil restreint : pas d'export des modèles");
    await prisma.emailTemplate.delete({ where: { id: tpl.id } });
  }

  console.log("Ajouter des contacts aux fiches depuis un Excel (format « Nom prénom 1, Poste 1, Mail 1, Numéro 1… »)");
  {
    const co = await company("Import Contacts Été", { contacts: [{ name: "Léa Existante", email: "lea@import.test", isPrimary: true }] });
    const empty = await company("Import Vide", { contacts: [] });
    const wb = new ExcelJS.Workbook();
    const sh = wb.addWorksheet("Entreprises et contacts");
    const head = ["Entreprise", "Nb mails", "Nb numéros"];
    for (let i = 1; i <= 3; i++) head.push(`Nom prénom ${i}`, `Poste ${i}`, `Mail ${i}`, `Numéro ${i}`);
    sh.addRow(head);
    // Nom écrit autrement (sans accent, majuscules) : même fiche.
    sh.addRow(["FLOW IMPORT CONTACTS ETE", 2, 3, "Léa Existante", "CMO", null, "+33 6 12 34 56 78", "Paul Nouveau", "Directeur e-commerce", "paul@import.test", "+33 6 11 11 11 11 | +33 7 22 22 22 22", "Léa Existante", null, "lea@import.test", null]);
    sh.addRow([empty.name, 1, 1, "Zoé Première", "Gérante", "zoe@vide.test", "+33 6 33 33 33 33"]);
    sh.addRow(["Flow Société Inconnue", 1, 0, "Max Perdu", "CEO", "max@inconnu.test", null]);
    sh.addRow(["Flow Sans Contact", 0, 0]);
    const file = { __file: { name: "contacts.xlsx", base64: Buffer.from(await wb.xlsx.writeBuffer()).toString("base64") } };
    const preview = await act("importContactsFile", { __form: { file } });
    const p = preview.result;
    const untouched = (await prisma.contact.count({ where: { companyId: { in: [co.id, empty.id] } } })) === 1;
    check(
      preview.ok && p.ok && !p.applied && p.added === 2 && p.completed === 1 && p.known === 1 && p.unmatched.join() === "Flow Société Inconnue" && untouched,
      "aperçu : 2 contacts à ajouter, Léa à compléter, son doublon ignoré, l'entreprise inconnue signalée ; rien d'écrit",
      JSON.stringify(p)
    );
    const done = await act("importContactsFile", { __form: { file, apply: "1" } });
    const [lea, paul, zoe, note] = await Promise.all([
      prisma.contact.findFirst({ where: { companyId: co.id, name: "Léa Existante" } }),
      prisma.contact.findFirst({ where: { companyId: co.id, name: "Paul Nouveau" } }),
      prisma.contact.findFirst({ where: { companyId: empty.id } }),
      prisma.interaction.findFirst({ where: { companyId: co.id }, orderBy: { createdAt: "desc" } }),
    ]);
    check(
      done.ok && done.result.applied && lea?.phone === "06 12 34 56 78" && lea.role === "CMO" && lea.email === "lea@import.test" && paul?.role === "Directeur e-commerce" && paul.email === "paul@import.test" && paul.phone === "06 11 11 11 11" && paul.phone2 === "07 22 22 22 22" && !paul.isPrimary && zoe?.isPrimary && zoe.phone === "06 33 33 33 33",
      "ajout : Léa complétée (numéro, poste) sans rien remplacer, Paul ajouté avec ses 2 numéros, Zoé contact principal de sa fiche vide",
      JSON.stringify([done.error, lea, paul, zoe])
    );
    const started = await prisma.calendarEntry.findMany({ where: { companyId: co.id, status: "PLANNED", cycleStage: "MAIL_1" }, orderBy: { date: "asc" } });
    check(
      started.length === 2 && started[0].contactId !== started[1].contactId && sameDay(started[0].date, new Date()) && sameDay(started[1].date, workday(1)),
      "après l'import, la fiche qui a 2 mails et 1 mobile démarre son cycle comme depuis Tri : Mail 1 aujourd'hui au premier contact, à J+1 au second (chacun sa séquence)",
      JSON.stringify(started.map((e) => [e.contactId, ymd(e.date)]))
    );
    check(note?.type === "NOTE" && note.content.includes("contacts.xlsx") && note.content.includes("Paul Nouveau (Directeur e-commerce)") && note.content.includes("complétés : Léa Existante"), "historique de la fiche : contacts importés, depuis quel fichier", note?.content);
    const again = await act("importContactsFile", { __form: { file } });
    check(again.ok && again.result.added === 0 && again.result.completed === 0, "même fichier une 2e fois : plus rien à ajouter (pas de doublon)", JSON.stringify(again.result));
    await prisma.company.deleteMany({ where: { id: { in: [co.id, empty.id] } } });
  }

  console.log("Tri : supprimer une fiche (une simple note ne bloque pas ; un échange demande « Supprimer quand même »)");
  {
    const noted = await company("Tri Supprimer Note", { relevance: null, status: "TO_CONTACT" });
    await prisma.interaction.create({ data: { companyId: noted.id, type: "NOTE", content: "Contact ajouté depuis LinkedIn : Jean Test" } });
    const called = await company("Tri Supprimer Appel", { relevance: null, status: "TO_CONTACT" });
    await prisma.interaction.create({ data: { companyId: called.id, type: "CALL", content: "Pas de réponse" } });
    const r1 = await act("triDeleteCompany", noted.id);
    const r2 = await act("triDeleteCompany", called.id);
    const r3 = await act("triDeleteCompany", called.id, true);
    const left = await prisma.company.count({ where: { id: { in: [noted.id, called.id] } } });
    check(r1.result?.ok && r2.result?.ok === false && r2.result.confirm && r3.result?.ok && left === 0, "note seule : supprimée ; appel noté : confirmation demandée, puis supprimée avec « Supprimer quand même »", JSON.stringify([r1.result, r2.result, r3.result, left]));
    for (const r of [r1, r3]) if (r.result?.snapshot) await act("triRestoreCompany", r.result.snapshot);
    await prisma.company.deleteMany({ where: { id: { in: [noted.id, called.id] } } });
  }

  console.log("Fiches sans Tier avec assez de contacts (2 mails, 1 mobile) : elles entrent dans la pipeline à l'ouverture des Listes");
  {
    const mk = (name, contacts) => company(name, { revenue: null, tier: null, status: "TO_CONTACT", contacts });
    const enough = await mk("Sans Tier Complète", [
      { name: "Ana Sans Tier", email: "ana@sanstier.test", phone: "06 51 51 51 51" },
      { name: "Bob Sans Tier", email: "bob@sanstier.test" },
    ]);
    const short = await mk("Sans Tier Courte", [{ name: "Cléo Sans Tier", email: "cleo@sanstier.test", phone: "06 52 52 52 52" }]);
    await fetch(`${BASE}/listes`, { headers: { cookie } }).then((r) => r.text());
    const [a, b] = await Promise.all([enough, short].map((c) => prisma.calendarEntry.findMany({ where: { companyId: c.id, status: "PLANNED" }, select: { cycleStage: true } })));
    const fresh = await prisma.company.findUnique({ where: { id: enough.id }, select: { readyAt: true, tier: true } });
    check(
      a.some((e) => e.cycleStage === "MAIL_1") && a.some((e) => e.cycleStage === "COLD_CALL") && fresh.readyAt && !fresh.tier && b.length === 0,
      "sans Tier, 2 mails et 1 mobile : cycle démarré (Cold call et Mail 1 aujourd'hui) ; 1 seul mail : attend encore",
      JSON.stringify([a, b, fresh])
    );
    await prisma.company.deleteMany({ where: { id: { in: [enough.id, short.id] } } });
  }

  console.log("Ma journée › À faire : tâche partagée, reportée tant qu'elle n'est pas faite, cochée une fois pour tous");
  {
    const other = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN", id: { not: owner.id } } });
    const asOther = async (fn) => {
      const saved = cookie;
      cookie = await sessionCookie(other.name);
      try {
        return await fn();
      } finally {
        cookie = saved;
      }
    };
    const d = (n) => ymd(new Date(Date.now() + n * 86_400_000));
    const base = { notes: "", category: "ADMIN", kind: "Facture", priority: "IMPORTANT", time: null, companyId: null, assigneeIds: [owner.id, other.id] };
    const made = await act("saveTodo", { ...base, title: "Facture Flow partagée", day: d(-2) });
    const later = await act("saveTodo", { ...base, title: "Banque Flow plus tard", day: d(3), assigneeIds: [owner.id] });
    const empty = await act("saveTodo", { ...base, title: "   ", day: d(0) });
    const nobody = await act("saveTodo", { ...base, title: "Sans personne", day: d(0), assigneeIds: [] });
    const todo = await prisma.todo.findFirst({ where: { title: "Facture Flow partagée" }, include: { assignees: true } });
    const home = async () => (await fetch(`${BASE}/`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const page = await home();
    check(
      made.result?.ok && todo?.assignees.length === 2 && page.includes('data-testid="todo-panel"') && page.includes("Facture Flow partagée") && page.includes("Banque Flow plus tard"),
      "À faire : tâche pour deux personnes et tâche à venir, dans Ma journée",
      JSON.stringify([made, later])
    );
    check(empty.result?.ok === false && nobody.result?.ok === false, "À faire : refusée sans titre ou sans personne", JSON.stringify([empty.result, nobody.result]));
    check(!page.includes("Prochaines actions de prospection"), "Ma journée : plus de « Prochaines actions de prospection »");
    // Pas faite avant-hier : toujours là aujourd'hui (le jour prévu reste, l'écran la marque « reportée »). Cochée par l'autre personne : faite pour tous.
    const doneByOther = await asOther(() => act("setTodoDone", todo.id, true));
    const after = await prisma.todo.findUnique({ where: { id: todo.id } });
    check(doneByOther.result?.ok && after.doneAt && after.doneById === other.id && after.day === d(-2), "À faire : cochée par l'autre personne, faite pour tous (et qui l'a faite)", JSON.stringify(after));
    const moved = await act("moveTodo", todo.id, d(1));
    const reopened = await act("setTodoDone", todo.id, false);
    const back = await prisma.todo.findUnique({ where: { id: todo.id } });
    check(moved.result?.ok && reopened.result?.ok && back.day === d(1) && !back.doneAt, "À faire : rouverte et reportée à demain");
    await act("deleteTodo", todo.id);
    await act("deleteTodo", (await prisma.todo.findFirst({ where: { title: "Banque Flow plus tard" } })).id);
    check((await prisma.todo.count({ where: { title: { in: ["Facture Flow partagée", "Banque Flow plus tard"] } } })) === 0, "À faire : supprimées");
  }

  console.log("Agenda : « Fait » par erreur, remis à faire");
  {
    const co = await company("Fait Par Erreur");
    const at = new Date(Date.now() + 2 * 3600_000);
    const demo = await prisma.calendarEntry.create({ data: { companyId: co.id, ownerId: owner.id, type: "DEMO", date: at } });
    await act("updateCalendarEntryStatus", demo.id, "DONE");
    const done = await prisma.calendarEntry.findUnique({ where: { id: demo.id } });
    await act("updateCalendarEntryStatus", demo.id, "PLANNED");
    const back = await prisma.calendarEntry.findUnique({ where: { id: demo.id } });
    check(done.status === "DONE" && done.completedAt && back.status === "PLANNED" && !back.completedAt, "démo notée « Fait » puis annulée : de nouveau à faire, sans date de fin", JSON.stringify(back));
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Prospecter : filtres en menus déroulants, fiche épurée (pertinence et CMS), historique des seuls échanges, LinkedIn en logo + nom");
  {
    const co = await company("Cockpit Epure", {
      website: "https://cockpit-epure.test",
      cms: "SHOPIFY",
      sector: "Animaux",
      tier: "T1",
      contacts: [{ name: "Adeline Epure", phone: "06 13 24 05 37", linkedin: "https://www.linkedin.com/in/adeline-epure", isDecisionMaker: true, isPrimary: true }],
    });
    const k = co.contacts[0];
    await prisma.interaction.createMany({
      data: [
        // Échanges de la veille : un message parti aujourd'hui ferait attendre le WhatsApp du jour (un seul message écrit par jour).
        { companyId: co.id, contactId: k.id, type: "NOTE", subject: "Mail ouvert", content: "Mail ouvert par Adeline Epure — « Bonjour »", date: day(-1) },
        { companyId: co.id, contactId: k.id, type: "EMAIL", content: "Mail envoyé Epure", date: day(-1) },
        { companyId: co.id, contactId: k.id, type: "NOTE", subject: "Réponse reçue", content: "Réponse reçue de Adeline Epure — « Re: Parcel »", date: day(-1) },
        { companyId: co.id, type: "NOTE", content: "Contacts importés Epure", date: day(-1) },
      ],
    });
    const wa = await task(co, "WHATSAPP", { cycleStage: "WHATSAPP_1" });
    const html = (await fetch(`${BASE}/prospecter?canal=WHATSAPP&who=all&tier=T1&focus=${wa.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(
      html.includes('aria-label="Tier"') && html.includes(">Tous les Tiers</option>") && html.includes('aria-label="Plateforme"') && html.includes('aria-label="Pertinence"') && !html.includes(">Changer<"),
      "Prospecter : Tier, plateforme et pertinence en menus déroulants"
    );
    check(
      html.includes("Mail envoyé Epure") && html.includes("Réponse reçue de Adeline Epure") && !html.includes("Mail ouvert par Adeline Epure") && !html.includes("Contacts importés Epure"),
      "historique du cockpit : mails envoyés et réponses, sans « Mail ouvert » ni notes d'import"
    );
    check(!html.includes("Profil LinkedIn :") && html.includes("Profil LinkedIn de Adeline Epure"), "contact : logo LinkedIn suivi du nom (plus l'adresse du profil)");
    check(/data-testid="cockpit-stage"[^>]*>WhatsApp</.test(html) && html.includes("Pertinence : Très") && html.includes("CMS : Shopify") && !html.includes(">Animaux</span>"), "fiche : seulement la pertinence et le CMS en pastilles, l'étape avec le message");
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Agenda : catégories en couleur par groupe (Clients, Admin, Perso), couleur choisie par événement et par type");
  {
    const d = ymd(day(1));
    const sport = await act("quickAddEntry", form({ type: "OTHER", category: "SPORT", color: "rose", title: "Footing Flow", date: d, time: "07:30" }));
    const perso = await act("quickAddEntry", form({ type: "OTHER", category: "PERSO", title: "Médecin Flow", date: d, time: "12:00" }));
    const co = await company("Couleur Demo");
    const demo = await act("quickAddEntry", form({ type: "DEMO", category: "SPORT", color: "pas-une-couleur", companyId: co.id, date: d, time: "15:00" }));
    const [es, ep, ed] = await Promise.all([sport, perso, demo].map((r) => prisma.calendarEntry.findUnique({ where: { id: r.result.id } })));
    check(
      es.category === "SPORT" && es.color === "rose" && ep.category === "PERSO" && !ep.color && ed.type === "DEMO" && !ed.category && !ed.color,
      "création : catégorie et couleur enregistrées (une démo reste une démo, couleur inconnue ignorée)",
      JSON.stringify([es, ep, ed].map((e) => [e.type, e.category, e.color]))
    );
    await act("updateAgendaEntry", ep.id, form({ date: d, time: "12:00", type: "OTHER", title: "Médecin Flow", category: "CLIENT", color: "" }));
    const moved = await prisma.calendarEntry.findUnique({ where: { id: ep.id } });
    check(moved.category === "CLIENT" && !moved.color, "modification : catégorie changée (Suivi de client), couleur du type", JSON.stringify([moved.category, moved.color]));
    const saved = await act("saveAgendaColor", "CLIENT", "violet");
    const bad = await act("saveAgendaColor", "CLIENT", "noir");
    const page = (await fetch(`${BASE}/calendar?view=day&date=${d}&who=me`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const block = (title) => page.match(new RegExp(`<button[^>]*class="([^"]*)"[^>]*>(?:(?!</button>).)*?${title}`, "s"))?.[1] ?? "";
    check(saved.ok && !bad.ok && block("Médecin Flow").includes("bg-violet-50") && block("Footing Flow").includes("bg-rose-50"), "légende : couleur d'un type changée pour tous ; un événement coloré à la main garde la sienne", block("Médecin Flow").slice(0, 120));
    const legend = page.split('data-testid="category-legend"')[1]?.split("</ul>")[0] ?? "";
    check(["Clients", "Admin", "Perso", "Suivi de client", "Call Expert", "Trajet", "Sport", "Autre"].every((x) => legend.includes(`>${x}<`)), "légende : les catégories par groupe (Clients, Admin, Perso), modifiables", legend.slice(0, 200));
    await prisma.setting.deleteMany({ where: { key: "agenda-colors" } });
    await prisma.calendarEntry.deleteMany({ where: { id: { in: [es.id, ep.id, ed.id] } } });
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Mails : lien démo, personnalisation par l'IA, « Bonjour, » sans prénom");
  {
    const visible = (h) => h.replace(/<!-- -->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
    const page = async (focus) => visible(await fetch(`${BASE}/prospecter?canal=EMAIL&who=all&focus=${focus}`, { headers: { cookie } }).then((r) => r.text()));
    const demo = await company("Demo Catalogue", { relevance: "VERY", demoUrl: "https://demo.parcel.test/catalogue", contacts: [{ name: "Dora Demo", role: "Fondatrice", email: "dora@democatalogue.fr", isPrimary: true }] });
    const td = await task(demo, "EMAIL", { cycleStage: "MAIL_1" });
    const hd = await page(td.id);
    check(hd.includes("J&#x27;ai fait le test sur") && hd.includes("demo.parcel.test/catalogue"), "fiche avec lien démo : le Mail 1 « Démo sur votre catalogue » passe avant celui du poste");
    const ia = await company("Trail IA", { relevance: "VERY", revenue: null, website: "http://localhost:54331", contacts: [{ name: "Ivan Ia", role: "CEO", email: "ivan@trailia.fr", isPrimary: true }] });
    const ti = await task(ia, "EMAIL", { cycleStage: "MAIL_1" });
    const before = await page(ti.id);
    const p = await act("personalizeCompanyMails", ia.id);
    const after = await page(ti.id);
    const saved = await prisma.company.findUnique({ where: { id: ia.id }, select: { pitch: true } });
    check(before.includes('data-testid="personalize"') && p.ok && p.result?.ok && saved.pitch?.univers && after.includes(`l&#x27;univers de ${ia.name}`) && !after.includes("[UNIVERS]"), "« Personnaliser avec l'IA » : le site est lu, [UNIVERS] est rempli", JSON.stringify([p.result, saved.pitch?.univers]));
    const anon = await company("Sans Prenom", { relevance: "MEDIUM", sector: "Sport & outdoor", productCount: 500, monthlyVisits: 30000, contacts: [{ name: "Contact", email: "contact@sansprenom.fr", isPrimary: true }] });
    const ta = await task(anon, "EMAIL", { cycleStage: "MAIL_1" });
    const ha = await page(ta.id);
    check(ha.includes("Bonjour,") && !ha.includes("Bonjour [Prénom]"), "contact sans prénom (contact@) : « Bonjour, » au lieu d'un crochet");
    await prisma.company.deleteMany({ where: { id: { in: [demo.id, ia.id, anon.id] } } });
  }

  console.log("Semaine : objectifs organiques, taux réels, objectif du jour, créneaux d'appels");
  {
    const visible = (h) => h.replace(/<!-- -->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
    const html = visible(await fetch(`${BASE}/semaine`, { headers: { cookie } }).then((r) => r.text()));
    check(html.includes('data-testid="week-person"') && html.includes("Démos") && html.includes("Taux des 4 semaines précédentes"), "page Semaine : carte par commercial, démos, taux");
    const set = await act("setDemoTarget", owner.id, form({ target: "7" }));
    const html2 = visible(await fetch(`${BASE}/semaine`, { headers: { cookie } }).then((r) => r.text()));
    check(set.ok && html2.includes(" / 7") && html2.includes("fixé par un administrateur"), "objectif de démos fixé à la main : repris et annoncé");
    await act("setDemoTarget", owner.id, form({ target: "" }));
    const g = await company("Objectif Jour", { relevance: "VERY" });
    await task(g, "CALL", { cycleStage: "COLD_CALL" });
    const slots = await act("saveCallSlots", form({ start0: "09:30", end0: "11:00", start1: "", end1: "" }));
    const row = await prisma.setting.findUnique({ where: { key: "call-slots" } });
    check(slots.ok && row?.value === "09:30-11:00", "créneaux d'appels enregistrés dans Gestion", row?.value);
    await prisma.setting.deleteMany({ where: { key: "call-slots" } });
    await prisma.company.delete({ where: { id: g.id } });
  }

  console.log("Séquence automatique des petits Shopify : désactivée par défaut, envoi depuis le Gmail du responsable, arrêt à la réponse");
  {
    const off = await act("runAutoSequence");
    check(off.ok && off.result === "désactivée", "désactivée tant qu'un administrateur ne l'active pas");
    const savedVars = await prisma.setting.findUnique({ where: { key: `myVars:${owner.id}` } });
    await prisma.setting.upsert({ where: { key: `myVars:${owner.id}` }, create: { key: `myVars:${owner.id}`, value: JSON.stringify({ "Lien Calendly": "https://calendly.test/demo" }) }, update: { value: JSON.stringify({ ...(savedVars ? JSON.parse(savedVars.value) : {}), "Lien Calendly": "https://calendly.test/demo" }) } });
    await act("setAutoSequence", form({ on: "on", sender: "" }));
    const shop = await company("Petit Shopify", { relevance: "MEDIUM", cms: "SHOPIFY", revenue: 300_000, monthlyVisits: 1500, website: "http://localhost:54331", contacts: [{ name: "Contact", email: "contact@petitshopify.fr", isPrimary: true }] });
    await act("refreshTiers");
    await fetch("http://localhost:54330/__control/reset", { method: "POST" }).catch(() => {});
    const run1 = await act("runAutoSequence");
    const c1 = await prisma.company.findUnique({ where: { id: shop.id } });
    const sent = await fetch("http://localhost:54330/__control/sent").then((r) => r.json()).catch(() => []);
    const mine = sent.filter((m) => JSON.stringify(m.decoded?.headers ?? {}).includes("contact@petitshopify.fr"));
    const body = mine[0]?.decoded?.body ?? "";
    check(run1.ok && c1.tier === "T3" && c1.autoStep === 1 && c1.autoNextAt && mine.length === 1 && body.includes("apps.shopify.com/parcel") && body.startsWith("Bonjour,") && !/\[[^\]]+\]/.test(body), "mail 1 envoyé tout seul depuis le Gmail du responsable (lien Shopify, aucun crochet, « Bonjour, »)", JSON.stringify([run1.result, c1.autoStep, mine.length, body.slice(0, 120)]));
    const log = await prisma.calendarEntry.findFirst({ where: { companyId: shop.id, notes: "Séquence automatique (petits Shopify)" } });
    check(log?.status === "DONE" && log.outcome === "SENT" && log.ownerId === null, "trace : tâche terminée « Séquence automatique », hors des chiffres des commerciaux");
    await prisma.interaction.create({ data: { companyId: shop.id, type: "EMAIL", subject: "Réponse reçue", content: "Réponse reçue de contact@petitshopify.fr", date: new Date() } });
    await prisma.company.update({ where: { id: shop.id }, data: { autoNextAt: day(-1) } });
    const run2 = await act("runAutoSequence");
    const c2 = await prisma.company.findUnique({ where: { id: shop.id } });
    check(run2.ok && c2.autoStep === 1 && c2.autoNextAt === null && run2.result?.stopped >= 1, "le prospect a répondu : séquence arrêtée, plus d'envoi", JSON.stringify([run2.result, c2.autoStep]));
    await act("setAutoSequence", form({ sender: "" }));
    if (savedVars) await prisma.setting.update({ where: { key: savedVars.key }, data: { value: savedVars.value } });
    else await prisma.setting.deleteMany({ where: { key: `myVars:${owner.id}` } });
    await prisma.company.delete({ where: { id: shop.id } });
  }

  console.log("Fiche entreprise : en-tête (pastilles, site, actions), trois blocs Contacts · Historique · Prochaine étape, puis Pain points et Informations");
  {
    const visible = (h) => h.replace(/<!-- -->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
    const f = await company("Fiche Refaite", { relevance: "VERY", website: "https://fiche-refaite.fr", productCount: 320, contacts: [{ name: "Fanny Fiche", role: "Gérante", phone: "06 41 41 41 41", email: "fanny@fiche-refaite.fr", isDecisionMaker: true, isPrimary: true }] });
    await prisma.contact.create({ data: { companyId: f.id, name: "Paul Second", role: "Assistant", email: "paul@fiche-refaite.fr" } });
    await task(f, "CALL", { cycleStage: "COLD_CALL" });
    await task(f, "EMAIL", { date: day(3), notes: "Tâche suivante de la fiche refaite" });
    await prisma.activity.create({ data: { companyId: f.id, companyName: f.name, kind: "company", action: "update", summary: "Fiche refaite : modification de test", userId: owner.id } });
    const html = visible(await fetch(`${BASE}/companies/${f.id}`, { headers: { cookie } }).then((r) => r.text()));
    check(html.includes('data-testid="fiche-website"') && html.includes('data-testid="tier-select"') && html.includes("CMS") && !html.includes("Mail IA"), "en-tête : pertinence, CMS et statut, site ; Tier et Partager (plus de « Mail IA »)");
    // Le HTML arrive en flux (parties asynchrones envoyées plus tard) : on vérifie la présence des blocs, pas leur position dans le texte.
    check(['id="quick-actions"', 'id="contacts"', 'id="historique"', 'id="prochaine-action"', 'id="pain-points"', 'id="infos"'].every((k) => html.includes(k)), "blocs : actions dans l'en-tête, Contacts, Historique, Prochaine étape, Pain points, Informations");
    const slider = html.slice(html.indexOf('data-testid="contact-slider"'));
    check(slider.indexOf("Fanny Fiche") >= 0 && slider.indexOf("Fanny Fiche") < slider.indexOf("Paul Second") && html.includes('data-testid="contact-slider"') && html.includes('data-testid="contact-add"'), "contacts : le décideur en premier, les autres en glissant, la carte d'ajout à la fin");
    check(!html.includes("Ensuite (") && !html.includes("Tâche suivante de la fiche refaite") && !html.includes("Fiche refaite : modification de test"), "ni « Ensuite », ni tâches, ni modifications de fiche dans les trois blocs");
    check(html.includes('data-testid="key-figures"') && html.includes("320") && html.includes('id="groupe"') && html.includes('id="qualification"'), "Informations : chiffres clés, qualification, groupe");
    check(/data-launch="CALL"[^>]*data-primary="1"/.test(html) && html.includes('data-testid="next-step"') && html.includes("Cold call · Fanny Fiche"), "prochaine étape : Cold call de Fanny, l'appel est le bouton principal");
    check(html.includes('data-testid="tier-reason"') && html.includes("CA de 5 M€") && html.includes("Chercher sur LinkedIn") && html.includes("À privilégier"), "qualification : raison du niveau ; contact : recherche LinkedIn et canal à privilégier");
    await prisma.activity.deleteMany({ where: { companyId: f.id } });
    await prisma.company.delete({ where: { id: f.id } });
  }

  console.log("Calendly : une réservation crée la démo (statut, prospection arrêtée, mail d'origine), une annulation pose un appel pour reprogrammer");
  {
    const { createHmac } = await import("node:crypto");
    const KEY = "test-calendly-signing-key";
    await prisma.setting.upsert({ where: { key: "calendly-signing-key" }, create: { key: "calendly-signing-key", value: KEY }, update: { value: KEY } });
    const post = async (body, sign = true) => {
      const raw = JSON.stringify(body);
      const t = Math.floor(Date.now() / 1000);
      const sig = `t=${t},v1=${createHmac("sha256", sign ? KEY : "mauvaise-cle").update(`${t}.${raw}`).digest("hex")}`;
      const r = await fetch(`${BASE}/api/calendly/webhook`, { method: "POST", headers: { "content-type": "application/json", "calendly-webhook-signature": sig }, body: raw });
      return { status: r.status, json: await r.json().catch(() => ({})) };
    };
    const c = await company("Calendly Prospect", { status: "TO_CALL", contacts: [{ name: "Carla Calendly", email: "carla@calendlyprospect.fr", phone: "06 51 51 51 51", isPrimary: true }] });
    const callTask = await task(c, "CALL", { cycleStage: "COLD_CALL", date: day(2) });
    await prisma.interaction.create({ data: { companyId: c.id, contactId: c.contacts[0].id, type: "EMAIL", subject: "Parcel pour Calendly Prospect", content: "Mail 1 envoyé", date: day(-2) } });
    const start = day(3, 14, 0);
    const booking = (uri, email, name, kind = "invitee.created", extra = {}) => ({
      event: kind,
      payload: { uri, email, name, scheduled_event: { name: "Démo Parcel", start_time: start.toISOString(), end_time: new Date(start.getTime() + 30 * 60_000).toISOString(), location: { join_url: "https://meet.test/abc" }, event_memberships: [{ user_email: "inconnu@parcel.test" }] }, ...extra },
    });
    const bad = await post(booking("https://api.calendly.test/invitees/X1", "carla@calendlyprospect.fr", "Carla Calendly"), false);
    check(bad.status === 401, "signature invalide : refusée", String(bad.status));
    const r1 = await post(booking("https://api.calendly.test/invitees/X1", "carla@calendlyprospect.fr", "Carla Calendly"));
    const [demo, fresh, call, note, change] = await Promise.all([
      prisma.calendarEntry.findFirst({ where: { companyId: c.id, type: "DEMO" } }),
      prisma.company.findUnique({ where: { id: c.id } }),
      prisma.calendarEntry.findUnique({ where: { id: callTask.id } }),
      prisma.interaction.findFirst({ where: { companyId: c.id, subject: "Calendly" } }),
      prisma.statusChange.findFirst({ where: { companyId: c.id, status: "DEMO_SCHEDULED" } }),
    ]);
    check(r1.status === 200 && demo && sameDay(demo.date, start) && demo.date.getHours() === 14 && demo.ownerId === owner.id && fresh.status === "DEMO_SCHEDULED" && change?.userId === owner.id, "réservation : démo à l'heure réservée, au nom du responsable, statut « Call de démo planifié » à son nom", JSON.stringify([r1, demo?.date, fresh.status, change?.userId]));
    check(call.status === "CANCELLED" && note?.content.includes("après le mail « Parcel pour Calendly Prospect »") && demo.notes.includes("https://meet.test/abc"), "prospection prévue arrêtée ; historique : le mail qui a précédé, lien de la visio", note?.content);
    const again = await post(booking("https://api.calendly.test/invitees/X1", "carla@calendlyprospect.fr", "Carla Calendly"));
    check(again.json.action === "déjà traité" && (await prisma.calendarEntry.count({ where: { companyId: c.id, type: "DEMO" } })) === 1, "même réservation reçue deux fois : une seule démo");
    const r2 = await post(booking("https://api.calendly.test/invitees/X2", "nina@nouvelleboutique-cal.fr", "Nina Nouvelle"));
    const created = await prisma.company.findFirst({ where: { website: "https://nouvelleboutique-cal.fr" }, include: { contacts: true, calendarEntries: true } });
    check(r2.status === 200 && created?.source === "WEBSITE" && created.contacts[0]?.email === "nina@nouvelleboutique-cal.fr" && created.calendarEntries.some((e) => e.type === "DEMO"), "prospect inconnu : nouvelle fiche (site d'après son adresse pro) avec sa démo", JSON.stringify(r2.json));
    const r3 = await post(booking("https://api.calendly.test/invitees/X1", "carla@calendlyprospect.fr", "Carla Calendly", "invitee.canceled", { rescheduled: false }));
    const [demo2, recall] = await Promise.all([
      prisma.calendarEntry.findUnique({ where: { id: demo.id } }),
      prisma.calendarEntry.findFirst({ where: { companyId: c.id, type: "CALL", status: "PLANNED" } }),
    ]);
    check(r3.status === 200 && demo2.status === "CANCELLED" && recall?.notes?.includes("reprogrammer"), "annulation : démo annulée, appel pour la reprogrammer", JSON.stringify(r3.json));
    await prisma.company.deleteMany({ where: { id: { in: [c.id, created?.id].filter(Boolean) } } });
    await prisma.setting.deleteMany({ where: { key: "calendly-signing-key" } });
  }

  console.log("Meilleures fiches : import ciblé (trafic, catalogue et plateforme lus, petites boutiques écartées) ");
  {
    const visible = (h) => h.replace(/<!-- -->/g, "").replace(/<script[\s\S]*?<\/script>/g, "");
    const csv = "Boutique,Site,Plateforme,Visites par mois,Produits,Catégorie,Pastilles\nFlow Gros Trail,https://flow-gros-trail.test,Shopify,40000,800,Sport,\"Harvey, Harvey,Salon\"\nFlow Petit Trail,https://flow-petit-trail.test,Shopify,1200,40,Sport,\n";
    const imp = await act("importCompaniesCsv", form({ skipSmall: "on", file: { __file: { name: "boutiques.csv", content: csv } } }));
    const big = await prisma.company.findFirst({ where: { website: "https://flow-gros-trail.test" } });
    const small = await prisma.company.findFirst({ where: { website: "https://flow-petit-trail.test" } });
    check(imp.ok && /imported=1/.test(imp.redirect ?? "") && /small=1/.test(imp.redirect ?? "") && big?.cms === "SHOPIFY" && big.monthlyVisits === 40000 && big.productCount === 800 && JSON.stringify(big.tags) === '["Harvey","Salon"]' && !small, "import ciblé : plateforme, visites, produits et pastilles (sans doublon) lus ; la petite boutique est écartée", JSON.stringify([imp.redirect, big && [big.cms, big.monthlyVisits, big.productCount, big.sector, big.tags], !!small]));
    await prisma.company.delete({ where: { id: big.id } });
  }

  console.log("Sessions de prospection : posées dans l'agenda, capacité selon le temps par canal, remplies le jour venu");
  {
    const alexis = await prisma.user.findFirst({ where: { name: "alexis" } });
    const d = workday(2);
    const at = new Date(d);
    at.setHours(10, 0, 0, 0);
    const res = await act("quickAddEntry", form({ session: "CALL", date: ymd(d), time: "10:00", duration: "60", ownerId: alexis.id }));
    const s = res.ok ? await prisma.calendarEntry.findUnique({ where: { id: res.result.id } }) : null;
    check(s?.type === "OTHER" && s.session === "CALL" && s.durationMin === 60 && s.title === "Session cold call" && s.ownerId === alexis.id && res.result.added === 0, "session : créée depuis l'agenda (cold call d'1 h pour Alexis, remplie le jour venu)", JSON.stringify(res));
    const page = (await fetch(`${BASE}/calendar?view=day&date=${ymd(d)}&who=${alexis.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(page.includes("Session cold call") && page.includes("12 appels en 1 h"), "session : dans l'agenda avec sa capacité (12 appels en 1 h, 5 min par appel)");
    const fill = await act("fillSessions", alexis.id, at.toISOString());
    const again = await act("fillSessions", alexis.id, at.toISOString());
    const calls = await prisma.calendarEntry.count({ where: { ownerId: alexis.id, status: "PLANNED", type: "CALL", date: { gte: day(0, 0, 0), lte: new Date(at.getTime() + 14 * 3600_000) } } });
    check(fill.ok && fill.result > 0 && again.result === 0 && calls >= 1 && calls <= 12, "session : remplie jusqu'à sa capacité (nouveaux prospects), sans doublon au second passage", JSON.stringify({ fill: fill.result, again: again.result, calls }));
    await prisma.calendarEntry.delete({ where: { id: s.id } });
  }

  console.log("Files de prospection : jamais d'appel sans numéro ni de mail sans adresse (l'étape sort de la file, les autres canaux prennent le relais)");
  {
    const mailOnly = await company("SansNumero", { contacts: [{ name: "Léa Mail", email: "lea@sansnumero.test", isPrimary: true }] });
    const phoneOnly = await company("SansAdresse", { contacts: [{ name: "Paul Tel", phone: "06 12 12 12 12", isPrimary: true }] });
    const nothing = await company("Injoignable", { contacts: [{ name: "Nul Part", isPrimary: true }] });
    const call = await task(mailOnly, "CALL", { cycleStage: "COLD_CALL" });
    const mail = await task(phoneOnly, "EMAIL", { cycleStage: "MAIL_1" });
    const dead = await task(nothing, "CALL", { cycleStage: "COLD_CALL" });
    const page = (await fetch(`${BASE}/prospecter?canal=CALL`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const [c1, m1, d1] = await Promise.all([call, mail, dead].map((t) => prisma.calendarEntry.findUnique({ where: { id: t.id } })));
    const stagesOf = async (c) => (await planned(c.id)).map((e) => e.cycleStage).sort().join();
    check(c1.status === "CANCELLED" && (await stagesOf(mailOnly)) === "LINKEDIN_1,MAIL_1", "sans numéro : l'appel sort de la file, le schéma passe par LinkedIn et le mail", JSON.stringify([c1.status, await stagesOf(mailOnly)]));
    check(
      m1.status === "CANCELLED" && (await stagesOf(phoneOnly)) === "COLD_CALL,LINKEDIN_1,WHATSAPP_1",
      "sans adresse : le mail sort de la file, le schéma passe par l'appel, LinkedIn et WhatsApp (fiche A avec un 06)",
      JSON.stringify([m1.status, await stagesOf(phoneOnly)])
    );
    check(d1.status === "CANCELLED" && !(await planned(nothing.id)).some((e) => e.type === "CALL" || e.type === "EMAIL"), "ni numéro ni adresse : plus d'appel ni de mail (LinkedIn seulement)", JSON.stringify(d1));
    check(!page.includes(`${PREFIX}SansNumero`) && !page.includes(`${PREFIX}Injoignable`), "file Appels : aucune fiche sans numéro");
    await prisma.calendarEntry.deleteMany({ where: { companyId: { in: [mailOnly.id, phoneOnly.id, nothing.id] } } });
    await prisma.company.deleteMany({ where: { id: { in: [mailOnly.id, phoneOnly.id, nothing.id] } } });
  }

  console.log("Modèles : une étape du schéma par modèle (choisie dans l'éditeur ; playbook rangé d'après les noms)");
  {
    const stageOf = async (id) => (await prisma.emailTemplate.findUnique({ where: { id } }))?.stage;
    check(
      (await stageOf("seed-playbook-01")) === "MAIL_1" && (await stageOf("seed-playbook-22")) === "MAIL_2" && (await stageOf("seed-playbook-25")) === "MAIL_3" && (await stageOf("seed-playbook-27")) === "MAIL_9" && (await stageOf("seed-playbook-14")) === null,
      "playbook : Mail 1 (premier contact), Mail 2 (relance 1), Mail 3 (relance 2), la clôture en Mail 9 (dernier mail) ; les situations restent sans étape",
      JSON.stringify(await Promise.all(["seed-playbook-01", "seed-playbook-22", "seed-playbook-25", "seed-playbook-27", "seed-playbook-14"].map(stageOf)))
    );
    const li = await act("saveTemplate", { channel: "LINKEDIN", name: `${PREFIX}LinkedIn 2 · DSI`, subject: "", body: "Bonjour [Prénom], …", roles: ["DSI"], stage: "LINKEDIN_2" });
    const keep = await act("saveTemplate", { id: li.result.id, channel: "LINKEDIN", name: `${PREFIX}LinkedIn 2 · DSI`, subject: "", body: "Bonjour [Prénom], suite…" });
    const bad = await act("saveTemplate", { channel: "EMAIL", name: `${PREFIX}Étape inconnue`, subject: "Objet", body: "Corps", stage: "FAX" });
    check(li.ok && keep.ok && (await stageOf(li.result.id)) === "LINKEDIN_2" && bad.ok && (await stageOf(bad.result.id)) === null, "éditeur : étape enregistrée, gardée quand elle n'est pas renvoyée, étape inconnue ignorée");
    await prisma.emailTemplate.deleteMany({ where: { id: { in: [li.result.id, bad.result.id] } } });
  }

  console.log("Google Meet : lien créé pour n'importe quel événement de l'agenda (à la création ou ensuite), noté dessus, à copier");
  {
    const d = workday(1);
    const withMeet = await act("quickAddEntry", form({ type: "OTHER", title: "Point partenaire Meet", date: ymd(d), time: "15:00", duration: "30", meet: "on" }));
    const e1 = withMeet.ok ? await prisma.calendarEntry.findUnique({ where: { id: withMeet.result.id } }) : null;
    check(withMeet.ok && /^https:\/\/meet\.google\.com\//.test(withMeet.result.meetLink ?? "") && e1?.notes?.includes(`Lien Meet : ${withMeet.result.meetLink}`) && !!e1.googleEventId, "Meet : créé avec l'événement (case cochée), lien noté dessus", JSON.stringify(withMeet));
    const demoCo = await company("MeetDemo");
    const plain = await act("quickAddEntry", form({ type: "DEMO", companyId: demoCo.id, date: ymd(d), time: "11:00" }));
    const made = await act("createEntryMeet", plain.result.id);
    const again = await act("createEntryMeet", plain.result.id);
    const e2 = await prisma.calendarEntry.findUnique({ where: { id: plain.result.id } });
    check(made.ok && made.result.ok && again.result.meetLink === made.result.meetLink && (e2.notes.match(/Lien Meet/g) ?? []).length === 1, "Meet : ajouté ensuite à une démo, une seule fois (le même lien au second clic)", JSON.stringify([made.result, again.result]));
    const page = (await fetch(`${BASE}/calendar?view=day&date=${ymd(d)}&who=${owner.id}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(page.includes("Avec Google Meet"), "Meet : repère 🎥 sur l'événement dans l'agenda");
    await prisma.calendarEntry.deleteMany({ where: { id: { in: [withMeet.result.id, plain.result.id] } } });
    await prisma.company.delete({ where: { id: demoCo.id } });
  }

  console.log("Google Agenda : autres agendas lus en plus du principal (Parcel-ia…), choisis dans la liste de Google");
  {
    const acc = await prisma.googleAccount.findFirst({ where: { userId: owner.id, purpose: "CALENDAR" } });
    const d = workday(1);
    const dayUrl = `${BASE}/calendar?view=day&date=${ymd(d)}&who=${owner.id}`;
    const before = (await fetch(dayUrl, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(before.includes("reconnecte Google Agenda"), "sans le droit « liste des agendas » : on propose de reconnecter Google Agenda");
    await prisma.googleAccount.update({ where: { id: acc.id }, data: { scope: `${acc.scope} https://www.googleapis.com/auth/calendar.calendarlist.readonly` } });
    const saved = await act("saveGoogleCalendars", form({ cal: ["parcel-ia@group.calendar.google.com", "primary"] }));
    const start = new Date(d);
    start.setHours(16, 0, 0, 0);
    const meeting = { id: "pia1", iCalUID: "pia1@google.com", status: "confirmed", summary: "Réunion Parcel-ia", start: { dateTime: start.toISOString() }, end: { dateTime: new Date(start.getTime() + 3600_000).toISOString() } };
    await fetch("http://localhost:54330/__control/calendar-feed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ calendarId: "parcel-ia@group.calendar.google.com", items: [meeting, { ...meeting, id: "pia1-copie" }] }) });
    const after = (await fetch(dayUrl, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const setting = await prisma.setting.findUnique({ where: { key: `google-calendars:${owner.id}` } });
    check(saved.ok && JSON.parse(setting?.value ?? "[]").map((c) => c.name).join() === "Parcel-ia" && after.includes("Agendas lus par le CRM"), "agendas lus : Parcel-ia choisi dans la liste (le principal est toujours lu)", setting?.value);
    check(after.includes("Google Agenda · Parcel-ia") && after.split("Réunion Parcel-ia").length - 1 >= 1, "agenda Parcel-ia : ses événements s'affichent avec son nom", "");
    const copies = after.match(/16:00–17:00 · Google Agenda · Parcel-ia · Réunion Parcel-ia/g) ?? [];
    check(copies.length === 1, "même invitation présente deux fois : affichée une seule fois", String(copies.length));

    // Affichage dans le CRM d'un événement Google : catégorie, couleur (toute la série), « fait » barré (cette occurrence) ; rien dans Google.
    const styled = await act("saveGoogleLook", "pia1", owner.id, { category: "SPORT", hue: "rose", done: true });
    const look = await prisma.setting.findUnique({ where: { key: "gcal-look:pia1" } });
    const shown = (await fetch(dayUrl, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const at = shown.indexOf("16:00–17:00 · Sport · Google Agenda · Parcel-ia");
    const card = at < 0 ? "" : shown.slice(shown.lastIndexOf("<button", at), shown.indexOf(">", at));
    check(styled.ok && styled.result.ok && JSON.parse(look?.value ?? "{}").done?.join() === "pia1", "événement Google : catégorie, couleur et « fait » enregistrés dans le CRM", look?.value);
    check(card.includes("border-rose-500") && card.includes("opacity-55") && shown.includes("✓ Sport · Google Agenda · Parcel-ia"), "agenda : l'événement Google prend la couleur choisie, sa catégorie, et il est barré", card.slice(0, 300));
    const occurrence = await act("saveGoogleLook", "pia1_20261201T150000Z", owner.id, { done: true });
    const series = JSON.parse((await prisma.setting.findUnique({ where: { key: "gcal-look:pia1" } }))?.value ?? "{}");
    check(occurrence.result?.ok && series.category === "SPORT" && series.done.join() === "pia1,pia1_20261201T150000Z", "événement qui se répète : catégorie et couleur pour toute la série, « fait » pour chaque occurrence", JSON.stringify(series));
    const bad = await act("saveGoogleLook", "pia1", owner.id, { hue: "orange" });
    check(bad.result?.ok === false, "couleur hors du nuancier refusée", JSON.stringify(bad.result));
    const restricted = await (async () => {
      const keep = cookie;
      cookie = await sessionCookie("alexis");
      const r = await act("saveGoogleLook", "pia1", owner.id, { done: false });
      cookie = keep;
      return r;
    })();
    check(restricted.result?.ok === false, "profil restreint : ne règle pas l'affichage des événements des autres", JSON.stringify(restricted.result));
    await act("saveGoogleLook", "pia1", owner.id, { category: null, hue: null, done: false });
    await act("saveGoogleLook", "pia1_20261201T150000Z", owner.id, { done: false });
    check(!(await prisma.setting.findUnique({ where: { key: "gcal-look:pia1" } })), "tout remis par défaut : le réglage est effacé");
    await fetch("http://localhost:54330/__control/calendar-feed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ calendarId: "parcel-ia@group.calendar.google.com", items: [] }) });
    await prisma.setting.deleteMany({ where: { key: `google-calendars:${owner.id}` } });
    await prisma.googleAccount.update({ where: { id: acc.id }, data: { scope: acc.scope } });
  }

  console.log("Extension LinkedIn : un profil restreint (sans Gestion) crée sa clé depuis la page Extension");
  {
    const alexisCookie = await sessionCookie("alexis");
    const page = (await fetch(`${BASE}/extension`, { headers: { cookie: alexisCookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const nav = (await fetch(`${BASE}/listes`, { headers: { cookie: alexisCookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(page.includes("Extension Chrome : ajouter un contact depuis LinkedIn") && /Créer (ma|une nouvelle) clé/.test(page) && nav.includes('href="/extension"'), "extension : page ouverte aux profils restreints (installation, adresse, clé) et lien dans la barre du haut");
  }

  console.log("Groupes : une fiche de groupe réunit plusieurs marques (un seul niveau)");
  {
    const a = await company("MarqueA");
    const b = await company("MarqueB");
    const created = await act("createCompanyGroup", a.id, `${PREFIX}Groupe Mode`);
    const groupId = created.result?.id;
    const linkB = await act("setCompanyGroup", b.id, groupId);
    const loop = await act("setCompanyGroup", groupId, a.id);
    const self = await act("setCompanyGroup", a.id, a.id);
    check(created.result?.ok && linkB.result?.ok && loop.result?.ok === false && self.result?.ok === false, "groupe : créé depuis une marque, deuxième marque rattachée ; jamais un groupe dans un groupe, ni son propre groupe", JSON.stringify([created.result, linkB.result, loop.result, self.result]));
    const page = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const groupPage = await page(`/companies/${groupId}`);
    const brandPage = await page(`/companies/${a.id}`);
    check(groupPage.includes("Marques du groupe (2)") && groupPage.includes(`${PREFIX}MarqueA`) && groupPage.includes(`${PREFIX}MarqueB`), "fiche du groupe : ses deux marques listées");
    await prisma.contact.create({ data: { companyId: a.id, name: "Claire Marque", role: "Directrice e-commerce", email: "claire@marquea.test", isDecisionMaker: true } });
    await prisma.interaction.create({ data: { companyId: b.id, type: "CALL", content: "Échange avec la marque B sur le pilote" } });
    const groupPage2 = await page(`/companies/${groupId}`);
    check(
      groupPage2.includes("Contacts des marques (3)") && groupPage2.includes("Claire Marque") && groupPage2.includes("claire@marquea.test") && groupPage2.includes("Échange avec la marque B sur le pilote"),
      "fiche du groupe : contacts de toutes ses marques (avec leurs coordonnées) et derniers échanges, en direct"
    );
    check(brandPage.includes("Fait partie du groupe") && brandPage.includes(`${PREFIX}Groupe Mode`), "fiche de la marque : son groupe affiché (avec ses contacts)");
    const list = await page(`/companies?q=${encodeURIComponent("Groupe Mode")}`);
    check(list.includes(`${PREFIX}MarqueA`) && list.includes(`${PREFIX}MarqueB`), "liste des entreprises : chercher le nom du groupe retrouve ses marques");
    await act("detachFromGroup", b.id);
    check((await prisma.company.findUnique({ where: { id: b.id } })).groupId === null, "retirer une marque du groupe");
    await prisma.company.deleteMany({ where: { id: { in: [a.id, b.id, groupId] } } });
  }

  if (typeof extraScenarios === "function") await extraScenarios();

  console.log("Week-end off : aucune tâche de prospection posée un samedi ou un dimanche");
  {
    // Toutes les tâches que les scénarios ci-dessus ont fait créer au serveur (le test lui-même ne pose ses tâches de départ qu'à J0).
    // Une date choisie à la main (rappel demandé pour un jour précis, tâche glissée dans l'agenda) est respectée : hors de cette règle.
    const handPicked = ["Callback", "CallbackFixed", "Agenda Glisser", "FocusLater"].map((n) => `${PREFIX}${n}`);
    const planned = await prisma.calendarEntry.findMany({
      where: {
        status: "PLANNED",
        type: { in: ["CALL", "EMAIL", "LINKEDIN", "FOLLOW_UP"] },
        date: { gt: day(0, 23, 59) },
        company: { name: { startsWith: PREFIX, notIn: handPicked } },
      },
      select: { date: true, type: true, notes: true, followUpNumber: true, company: { select: { name: true } } },
    });
    const onWeekend = planned.filter((e) => weekend(new Date(e.date)));
    check(planned.length > 0 && onWeekend.length === 0, `${planned.length} tâche(s) à venir créées par les scénarios, aucune le week-end`, JSON.stringify(onWeekend.map((e) => [ymd(new Date(e.date)), e.type, e.followUpNumber, e.company.name, e.notes?.slice(0, 40)])));
  }

  console.log("WhatsApp : un message à J+1 (06/07), sans relance ; sa réponse agit sur le statut et les autres canaux");
  {
    const html = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const arrive = (e) => prisma.calendarEntry.update({ where: { id: e.id }, data: { date: new Date() } });
    // Sans Tier : le message WhatsApp par défaut du CRM (ceux écrits pour un Tier sont testés à part).
    const a = await company("WhatsApp A", { status: "TO_CONTACT", revenue: null, contacts: [{ name: "Wendy Mobile", phone: "06 55 44 33 22", email: "wendy@wa-a.test", isPrimary: true, isDecisionMaker: true }] });
    const fixe = await company("WhatsApp Fixe", { status: "TO_CONTACT", contacts: [{ name: "Fanny Fixe", phone: "01 55 44 33 24", email: "fanny@wa-fixe.test", isPrimary: true }] });
    await act("refreshTiers");
    const wa = async (c) => await prisma.calendarEntry.findMany({ where: { companyId: c.id, type: "WHATSAPP", status: "PLANNED" } });
    // Départ du schéma (J0) depuis les Listes : un appel sans réponse.
    await act("recordCycleOutcome", a.id, "NO_ANSWER");
    await act("recordCycleOutcome", fixe.id, "NO_ANSWER");
    const [waA] = await wa(a);
    check(waA && sameDay(waA.date, workday(1)) && waA.cycleStage === "WHATSAPP_1" && (await wa(fixe)).length === 0, "WhatsApp à J+1 pour une fiche avec un 06 ; pas vers un fixe", JSON.stringify([waA && ymd(waA.date), (await wa(fixe)).length]));
    const before = await html(`/prospecter?canal=WHATSAPP&who=all&focus=${waA.id}`);
    check(!before.includes(`${PREFIX}WhatsApp A`), "cockpit WhatsApp : l'étape de demain ne s'ouvre pas aujourd'hui (même ouverte exprès)");
    // Le Mail 1 est parti la veille : rien ne part sur les autres canaux avant le premier mail.
    await prisma.calendarEntry.updateMany({ where: { companyId: a.id, cycleStage: "MAIL_1", status: "PLANNED" }, data: { status: "DONE", date: day(-1), completedAt: day(-1) } });
    await arrive(waA);
    const cockpit = await html(`/prospecter?canal=WHATSAPP&who=all&focus=${waA.id}`);
    check(
      cockpit.includes('data-testid="open-whatsapp"') && /data-testid="cockpit-stage"[^>]*>WhatsApp</.test(cockpit) && cockpit.includes("de Parcel. J&#x27;ai essayé de vous joindre hier au sujet de"),
      "cockpit WhatsApp : bouton « Ouvrir WhatsApp » avec le message du modèle, étape « WhatsApp »",
      [cockpit.includes('data-testid="open-whatsapp"'), /data-testid="cockpit-stage"[^>]*>WhatsApp</.test(cockpit)].join()
    );
    const sent = await act("recordProspectOutcome", waA.id, "SENT", form());
    check(sent.ok && (await wa(a)).map((e) => e.cycleStage).join() === "WHATSAPP_2", "message envoyé : le WhatsApp 2 est prévu (un par semaine)", JSON.stringify(sent.error ?? sent.result?.summary));
    const ficheA = await html(`/companies/${a.id}`);
    check(ficheA.includes('data-testid="whatsapp-reply"'), "fiche : « Réponse WhatsApp reçue » une fois le message parti");
    const reply = await act("openWhatsappReply", a.id);
    const replyTask = await prisma.calendarEntry.findFirst({ where: { companyId: a.id, type: "WHATSAPP", status: "PLANNED" }, orderBy: { createdAt: "desc" } });
    check(reply.redirect?.includes(`canal=WHATSAPP`) && replyTask && reply.redirect.includes(replyTask.id), "réponse reçue : le cockpit WhatsApp s'ouvre sur elle", JSON.stringify(reply));
    await act("recordProspectOutcome", replyTask.id, "NOT_INTERESTED", form({ reason: "BUDGET" }));
    const lost = await prisma.company.findUnique({ where: { id: a.id } });
    const left = await prisma.calendarEntry.count({ where: { companyId: a.id, status: "PLANNED", type: { in: ["CALL", "EMAIL", "LINKEDIN", "WHATSAPP"] } } });
    check(lost.status === "LOST" && left === 0, "réponse WhatsApp « pas intéressé » : « Perdu », les autres canaux s'arrêtent", JSON.stringify([lost.status, left]));
    const listes = await html(`/listes?liste=jour&canal=WHATSAPP`);
    check(listes.includes("WhatsApp ") && listes.includes('data-channel="WHATSAPP"'), "Listes : filtre et lancement WhatsApp");
    const gestion = await html(`/gestion?tc=WHATSAPP&tv=SALES`);
    check(gestion.includes("un par semaine (WhatsApp, WhatsApp 2, WhatsApp 3)"), "Gestion › Modèles : onglet WhatsApp");
  }

  console.log("Cycle J+ : jamais deux messages le même jour à la même personne, jamais une étape avancée (session, liste)");
  {
    const html = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const c = await company("Meme Jour", { status: "TO_CONTACT", cycleStartedAt: day(-2), contacts: [{ name: "Jules Jour", email: "jules@memejour.test", isPrimary: true }] });
    const [jules] = c.contacts;
    await prisma.interaction.create({ data: { companyId: c.id, contactId: jules.id, type: "EMAIL", content: "Mail envoyé", date: new Date() } });
    const m = await task(c, "EMAIL", { contact: jules, cycleStage: "MAIL_2", followUpNumber: 1 });
    await html("/prospecter?canal=EMAIL&who=all");
    const moved = await prisma.calendarEntry.findUnique({ where: { id: m.id } });
    check(sameDay(moved.date, workday(1)), "déjà un mail aujourd'hui pour ce contact : le suivant passe au prochain jour ouvré (jamais deux le même jour)", ymd(moved.date));

    const later = await company("Pas Avance", { status: "TO_CONTACT", cycleStartedAt: new Date(), contacts: [{ name: "Paula Plus", email: "paula@pasavance.test", isPrimary: true }] });
    const m2 = await task(later, "EMAIL", { cycleStage: "MAIL_2", followUpNumber: 1, date: workday(2) });
    const s = await act("startProspectSession", { ids: [later.id] }, "EMAIL");
    const still = await prisma.calendarEntry.findUnique({ where: { id: m2.id } });
    check(!s.result?.ok && sameDay(still.date, workday(2)), "session de mails : une étape prévue à J+2 n'est jamais ramenée à aujourd'hui", JSON.stringify([s.result, ymd(still.date)]));
    const fromList = await act("recordCycleOutcome", later.id, "SENT");
    check(!fromList.ok && /le cycle ne s'avance pas|prévue plus tard/.test(fromList.error ?? ""), "Listes : « Mail envoyé » refusé sur une étape à venir", JSON.stringify(fromList));
    const plan = await act("bulkPlanTasks", { ids: [later.id] }, { type: "EMAIL", date: ymd(day(0)), perDay: 25, skipWeekends: true });
    check(plan.result?.created === 0 && plan.result?.inCycle === 1, "Entreprises : planifier des mails n'ajoute rien à une entreprise déjà dans son cycle", JSON.stringify(plan.result));

    // Vue des mails du cycle et envoi par étape dans Prospecter › Mails.
    const fresh = await company("Par Etape", { status: "TO_CONTACT", sector: "Sport & outdoor", contacts: [{ name: "Eva Etape", email: "eva@paretape.test", isPrimary: true }] });
    await task(fresh, "EMAIL", { cycleStage: "MAIL_1" });
    const board = await html(`/cycle?vue=mails&who=all`);
    const colMail1 = board.slice(board.indexOf('data-column="MAIL_1"'), board.indexOf('data-column="MAIL_2"'));
    check(board.includes('data-view="mails"') && colMail1.includes(`${PREFIX}Par Etape`) && board.includes(">Relance 1"), "Cycle de vente › Cycle des mails : une colonne par mail (Mail 1, Relance 1…)");
    const steps = await html(`/prospecter?canal=EMAIL&who=all&etape=MAIL_1`);
    check(steps.includes('data-testid="mail-steps"') && /data-step="MAIL_1"[^>]*>Mail 1/.test(steps) && steps.includes(`${PREFIX}Par Etape`), "Prospecter › Mails : envoi par étape (Mail 1, Relance 1…) et par secteur");
    check(
      steps.includes('data-testid="mail-sector"') && /<option value="Sport &amp; outdoor">Sport &amp; outdoor \(\d+\)/.test(steps) && steps.includes('data-testid="mail-cms"') && /<option value="SHOPIFY">Shopify \(\d+\)/.test(steps) && !steps.includes('data-testid="mail-side"') && (steps.match(/aria-label="Plateforme"/g) ?? []).length === 1,
      "Prospecter › Mails : secteur et plateforme en menus déroulants avec leurs comptes (plus de colonne à gauche, un seul menu « Plateforme »)"
    );
    const order = ['data-testid="cockpit-mail-subject"', ">Envoyer mail<", 'data-testid="cockpit-mail-body"'].map((s) => steps.indexOf(s));
    check(order[0] >= 0 && order[0] < order[1] && order[1] < order[2], "Prospecter › Mails : l'objet, puis « Envoyer mail », puis le texte du mail", order.join(","));
    const otherCms = await html(`/prospecter?canal=EMAIL&who=all&etape=MAIL_1&cms=SHOPIFY`);
    check(!otherCms.includes(`${PREFIX}Par Etape</`), "Prospecter › Mails : la plateforme choisie à gauche filtre la file");
    const onlyRelance = await html(`/prospecter?canal=EMAIL&who=all&etape=MAIL_4`);
    check(!onlyRelance.includes(`${PREFIX}Par Etape</`), "Prospecter › Mails : l'étape choisie ne montre que ses mails");
  }

  console.log("Étape d'un mail ou d'un message LinkedIn : d'après ce qui a vraiment été envoyé au contact (historique depuis J0)");
  {
    const getHtml = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const stageIn = async (t, channel) => (await getHtml(`/prospecter?canal=${channel}&who=all&focus=${t.id}`)).match(/data-testid="cockpit-stage"[^>]*>([^<]+)</)?.[1]?.trim();
    const c = await company("Conversation", {
      status: "TO_CONTACT",
      cycleStartedAt: day(-3),
      contacts: [
        { name: "Anne Conv", email: "anne@conversation-test.fr", isPrimary: true, isDecisionMaker: true },
        { name: "Bruno Conv", email: "bruno@conversation-test.fr", linkedin: "https://www.linkedin.com/in/bruno-conv" },
      ],
    });
    const [anne, bruno] = c.contacts;
    const sentTo = (k, date, content = "Mail envoyé", extra = {}) => prisma.interaction.create({ data: { companyId: c.id, contactId: k.id, type: "EMAIL", content, date, ...extra } });
    await sentTo(anne, day(-2));
    await sentTo(bruno, day(-30)); // cycle précédent : ne compte pas
    await sentTo(bruno, day(-1), "J'ai répondu"); // réponse à un prospect : pas une étape
    const mail = await task(c, "EMAIL", { contact: bruno, cycleStage: "MAIL_2", followUpNumber: 1 });
    const first = await stageIn(mail, "EMAIL");
    await sentTo(bruno, day(-1), "Mail envoyé à Bruno Conv (bruno@conversation-test.fr) — « Parcel »");
    const second = await stageIn(mail, "EMAIL");
    check(first === "Mail 1" && second === "Mail 2", "mail : « Mail 2 » prévu pour un contact qui n'a rien reçu → Mail 1, puis Mail 2 une fois un mail envoyé (cycle précédent et réponses ignorés)", JSON.stringify([first, second]));

    await prisma.calendarEntry.update({ where: { id: mail.id }, data: { status: "CANCELLED" } });
    const li = await task(c, "LINKEDIN", { contact: bruno, cycleStage: "LINKEDIN_2", notes: "Envoyer le message LinkedIn (demande acceptée)" });
    const liFirst = await stageIn(li, "LINKEDIN");
    const note = (content, date) => prisma.interaction.create({ data: { companyId: c.id, contactId: bruno.id, type: "NOTE", subject: "LinkedIn", content, date } });
    await note("En attente d'acceptation", day(-2));
    await note("En attente d'acceptation", day(-1)); // revérification : la demande ne compte qu'une fois
    const liSecond = await stageIn(li, "LINKEDIN");
    await note("Message envoyé", day(-1));
    const liThird = await stageIn(li, "LINKEDIN");
    check(liFirst === "LinkedIn 1" && liSecond === "LinkedIn 2" && liThird === "LinkedIn 3", "LinkedIn : étape d'après la demande de connexion (une fois) et les messages envoyés", JSON.stringify([liFirst, liSecond, liThird]));
  }

  console.log("Ma journée : agenda du jour en frise, objectifs Sales seuls, liste « À faire » à droite de l'agenda");
  {
    const home = (await fetch(`${BASE}/`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(
      home.includes('data-testid="day-timeline"') && !home.includes("Idées CRM") && home.includes('data-testid="todo-panel"') && home.includes('data-testid="todo-add"'),
      "Ma journée : frise de l'agenda, plus d'Idées CRM ni de Tech/Admin, liste « À faire » avec son bouton +"
    );
    check(
      home.includes('data-testid="theme-toggle"') && home.includes("prefers-color-scheme: dark") && home.includes("glass-bar") && !home.includes("#0a1029"),
      "mode nuit : bouton Auto / Nuit / Clair, mode posé avant l'affichage, barre du haut en verre (blanche le jour, noire la nuit)"
    );
    check(home.includes('t==="light"||(t==="auto"&&!m.matches)?"light":"dark"'), "mode nuit (verre fumé) par défaut : le jour seulement si choisi (ou « auto » avec l'ordinateur en clair)");
    const loginPage = await fetch(`${BASE}/login`).then((r) => r.text());
    check(loginPage.includes('data-testid="login-page"') && loginPage.includes("bg-[#050505]") && loginPage.includes("var(--ambient-dark)") && loginPage.includes("logo-white.png"), "page de connexion : sombre avec la lumière de nuit, verre fumé, grand logo blanc");
  }

  console.log("Relations proches : une fiche par personne, journal des échanges, prochain contact, visible de son seul propriétaire");
  {
    const get = async (path, c = cookie) => {
      const res = await fetch(`${BASE}${path}`, { headers: { cookie: c } });
      return { status: res.status, html: (await res.text()).replace(/<!-- -->/g, "") };
    };
    const created = await act("createRelation", form({ name: `${PREFIX}Julie Réseau`, kind: "Investisseur", company: "Fonds Test", nextContactAt: ymd(day(0)) }));
    const id = created.redirect?.split("/").pop();
    const list = await get("/relations");
    check(created.ok && id && list.html.includes(`${PREFIX}Julie Réseau`) && list.html.includes("Investisseur") && list.html.includes("1 à recontacter"), "relation créée, listée et signalée à recontacter le jour venu", JSON.stringify(created));
    const nav = await get("/listes");
    const relationsLink = nav.html.match(/<a[^>]*href="\/relations"[\s\S]*?<\/a>/)?.[0] ?? "";
    check(/>1<\/span>/.test(relationsLink), "barre d'icônes : Relations avec le nombre à recontacter", relationsLink.slice(0, 300));
    const circled = await act("createRelation", form({ name: `${PREFIX}Marc Incubé`, circle: "incubateur" }));
    const columns = (await get("/relations")).html;
    check(
      circled.ok && /aria-label="Incubateur"[\s\S]*?Flow Marc Incubé/.test(columns) && !/aria-label="Etienne"(?:(?!aria-label="Incubateur")[\s\S])*Flow Marc Incubé/.test(columns) && /aria-label="Autres"[\s\S]*?Flow Julie Réseau/.test(columns),
      "colonnes ESSEC / Etienne / Incubateur : chaque relation dans son cercle, les autres dans « Autres »",
      circled.error
    );
    await act("logRelationExchange", id, form({ text: "Café : intéressée par un pilote", nextIn: "30" }));
    const r = await prisma.relation.findUnique({ where: { id } });
    const inDays = Math.round((new Date(r.nextContactAt) - day(0)) / 86_400_000);
    check(r.log.length === 1 && r.log[0].text.startsWith("Café") && r.lastContactAt && inDays >= 29 && inDays <= 31, "échange noté : en tête du journal, dernier échange daté, prochain contact dans un mois", JSON.stringify([r.log, inDays]));
    const fiche = await get(`/relations/${id}`);
    check(fiche.html.includes("intéressée par un pilote") && fiche.html.includes("Fonds Test"), "fiche : journal et coordonnées affichés");
    const other = await get(`/relations/${id}`, await sessionCookie("alexis"));
    check(other.status === 404 && !(await get("/relations", await sessionCookie("alexis"))).html.includes(`${PREFIX}Julie`), "un autre utilisateur ne voit pas la relation");
    await act("deleteRelation", id);
    if (circled.redirect) await act("deleteRelation", circled.redirect.split("/").pop());
    check(!(await prisma.relation.findUnique({ where: { id } })), "relation supprimée");
  }

  console.log("Tri › Tier : les fiches sans CA, recherche Pappers et trois boutons de Tier");
  {
    const sector = `${PREFIX}Secteur Tier`;
    const tri = async () => (await fetch(`${BASE}/tri?mode=tier&sector=${encodeURIComponent(sector)}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const sans = await company("TierSansCA", { revenue: null, sector });
    const avec = await company("TierAvecCA", { revenue: 5_000_000, sector });
    const peu = await company("TierPeu", { revenue: null, relevance: "LOW", sector });
    await prisma.company.update({ where: { id: avec.id }, data: { tier: null } });
    const html = await tri();
    const tabs = [">PrestaShop", ">Tier<", ">À contacter"].map((t) => html.indexOf(t));
    check(tabs[0] > -1 && tabs[0] < tabs[1] && tabs[1] < tabs[2], "onglet « Tier » à droite de PrestaShop", JSON.stringify(tabs));
    check(html.includes(sans.name) && !html.includes(avec.name) && !html.includes(peu.name), "seulement les fiches sans CA, hors « Peu »");
    check(html.includes('data-testid="tri-pappers"') && html.includes("pappers.fr/recherche?q=") && html.includes('data-testid="tri-tier-actions"') && ["T1", "T2", "T3"].every((t) => html.includes(`data-tier="${t}"`)), "carte : recherche Pappers et trois boutons de Tier");
    await act("triSetTier", sans.id, "T2");
    const chosen = await prisma.company.findUnique({ where: { id: sans.id } });
    check(chosen.tier === "T2" && chosen.tierLocked && !(await tri()).includes(sans.name), "Tier choisi : enregistré à la main, la fiche sort de l'onglet");
    await act("triSetTier", sans.id, "");
    const undone = await prisma.company.findUnique({ where: { id: sans.id } });
    check(undone.tier === null && !undone.tierLocked && (await tri()).includes(sans.name), "Annuler : la fiche revient dans l'onglet");
  }

  console.log("Fiches sans CA : recherche approfondie (SIREN du site sauf celui de l'agence, nom croisé avec le département, CA de l'annuaire puis de Pappers), onglet « Résultat »");
  {
    const sector = `${PREFIX}Secteur Résultat`;
    const tab = async (mode) => (await fetch(`${BASE}/tri?mode=${mode}&sector=${encodeURIComponent(sector)}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const lyon = await company("Homonyme Lyon", { revenue: null, sector, legalName: "Boutique Homonyme", postalCode: "69003", website: "http://127.0.0.1:54334" });
    const nowhere = await company("Homonyme Sans Lieu", { revenue: null, sector, legalName: "Boutique Homonyme" });
    const viaPappers = await company("CA Pappers", { revenue: null, sector, siren: "401000021" });
    const netOnly = await company("Résultat Seul", { revenue: null, sector, siren: "443061841" });
    const deep = await company("Atelier Profond", { revenue: 0, sector, website: "http://deep.localhost:54334" });
    const platform = await company("Boutique Leboncoin", { revenue: null, sector, website: "https://www.leboncoin.fr/boutique/123" });
    const all = [lyon, nowhere, viaPappers, netOnly, deep, platform];
    for (const c of all) await act("searchRevenue", c.id);
    const [a, b, p, n, d, l] = await Promise.all(all.map((c) => prisma.company.findUnique({ where: { id: c.id } })));
    check(d.siren === "401000047" && d.revenue === 1_200_000 && d.revenueYear === "2024" && d.netIncome === 40_000, "SIREN trouvé par le plan du site (hébergeur cité juste avant l'éditeur, numéro en entités HTML) ; CA à 0 remplacé par le CA publié, résultat net repris aussi", JSON.stringify([d.siren, d.revenue, d.netIncome]));
    check(!l.siren && l.revenue === null, "site d'une plateforme (place de marché) : son SIREN n'est jamais pris pour celui de la boutique", JSON.stringify([l.siren, l.revenue]));
    check(a.siren === "401000013" && a.revenue === 2_500_000 && a.revenueYear === "2023", "SIREN de l'agence écarté des mentions légales ; nom identique et seul dans le département de la fiche : SIREN et CA repris", JSON.stringify([a.siren, a.revenue]));
    check(!b.siren && b.revenue === null && !!b.revenueCheckedAt, "même nom sans lieu connu : deux homonymes, rien n'est deviné (fiche notée cherchée)", JSON.stringify([b.siren, b.revenue]));
    check(p.revenue === 750_000 && p.revenueYear === "2024" && p.netIncome === 30_000 && p.netIncomeYear === "2024", "pas de CA dans l'annuaire : celui de Pappers est repris, avec son résultat net de la même année", JSON.stringify([p.revenue, p.revenueYear, p.netIncome, p.netIncomeYear]));
    check(n.revenue === null && n.netIncome === -12000 && n.netIncomeYear === "2023", "seul le résultat net est publié : il est repris, aucun CA inventé", JSON.stringify([n.revenue, n.netIncome]));
    check((await act("searchRevenue", n.id)).result === null, "une fiche déjà cherchée ne repasse pas avant 6 mois");
    // Fiche qui a déjà un CA, mais pas de résultat net : elle repasse une fois pour le reprendre.
    const pending = async () => (await fetch(`${BASE}/api/enrich`, { headers: { cookie } }).then((x) => x.json())).remaining;
    const before = await pending();
    // Déjà complétée (annuaire, mentions légales) : seule la recherche du résultat net la compte comme fiche à compléter.
    const withCa = await company("CA Sans Résultat", { sector, siren: "900315151", revenue: 152_000, revenueYear: "2023", enrichedAt: new Date(), legalFound: true });
    check((await pending()) === before + 1, "fiche avec un CA sans résultat net : comptée dans les fiches à compléter", JSON.stringify([before, await pending()]));
    await act("searchRevenue", withCa.id);
    const wc = await prisma.company.findUnique({ where: { id: withCa.id } });
    check(wc.revenue === 152_000 && wc.netIncome === 9000 && (await pending()) === before, "son résultat net publié est repris, le CA ne bouge pas, elle ne repasse plus", JSON.stringify([wc.revenue, wc.netIncome]));
    await prisma.company.delete({ where: { id: withCa.id } });
    const [tierTab, resultTab] = [await tab("tier"), await tab("resultat")];
    check(
      resultTab.includes(">Résultat<") && resultTab.includes(n.name) && !resultTab.includes(b.name) && resultTab.includes("Résultat net") && ["T1", "T2", "T3"].every((t) => resultTab.includes(`data-tier="${t}"`)),
      "onglet « Résultat » : les fiches avec seulement un résultat net, résultat affiché et trois boutons de Tier"
    );
    check(tierTab.includes(b.name) && ![a, p, n].some((c) => tierTab.includes(c.name)), "onglet « Tier » : seulement les fiches sans CA ni résultat");
    await prisma.company.deleteMany({ where: { id: { in: all.map((c) => c.id) } } });
  }

  console.log("Modèles par Tier : le Mail 1 proposé est celui du Tier de la fiche, jamais celui d'un autre Tier");
  {
    const contacts = [{ name: "Camille Tier", email: "camille@tier-test.fr", isDecisionMaker: true, isPrimary: true }];
    const big = await company("Enseigne Tier Un", { revenue: 50_000_000, contacts });
    const small = await company("Petite Boutique Tier Trois", { revenue: 300_000, contacts });
    const none = await company("Boutique Sans Tier", { revenue: null, contacts });
    await prisma.company.update({ where: { id: big.id }, data: { tier: "T1" } });
    await prisma.company.update({ where: { id: small.id }, data: { tier: "T3" } });
    const preview = async (c) => (await fetch(`${BASE}/api/mail/preview`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ companyId: c.id }) }).then((r) => r.json())).body ?? "";
    const [b, sm, n] = [await preview(big), await preview(small), await preview(none)];
    check(b.includes(`Sur un catalogue aussi large que celui de ${big.name}`) && b.includes("Decathlon ou Weldom"), "fiche Tier 1 : le Mail 1 écrit pour les grandes enseignes", b.slice(0, 120));
    check(sm.includes(`En parcourant ${small.name}`) && !sm.includes("Weldom"), "fiche Tier 3 : le Mail 1 des petits marchands", sm.slice(0, 120));
    check(!!n && !n.includes("Sur un catalogue aussi large") && !n.includes(`En parcourant ${none.name}`), "fiche sans Tier : aucun modèle écrit pour un Tier", n.slice(0, 120));
    const t3 = await prisma.emailTemplate.findMany({ where: { tiers: { has: "T3" } }, select: { stage: true, name: true } });
    const bis = t3.filter((t) => / Bis /.test(t.name));
    check(t3.length - bis.length === 6 && bis.length === 7 && !t3.some((t) => t.stage === "MAIL_4" || t.stage === "LINKEDIN_3"), "Tier 3 : modèles des seules étapes de son schéma (pas de Mail 4 ni de LinkedIn 3), chacun avec sa variante Bis", JSON.stringify(t3.map((t) => t.stage)));
    // Variante Bis à la même étape et pour le même Tier : le modèle principal reste proposé (vérifié par les deux aperçus ci-dessus), le Bis se choisit.
    const pick = await fetch(`${BASE}/api/mail/preview`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ companyId: big.id, templateId: "tier-t1-mail-1-bis" }) }).then((r) => r.json());
    check(pick.subject === `Prise de contact : ${big.name} x Parcel` && pick.body?.includes(`le site de ${big.name}`), "Mail 1 Bis choisi : son objet et son texte, variables remplies", `${pick.subject} | ${pick.body?.slice(0, 80)}`);
    await prisma.company.deleteMany({ where: { id: { in: [big.id, small.id, none.id] } } });
  }

  console.log("Gestion › Modèles : un onglet par Tier, modèles rangés par étape du schéma de ce Tier, ajout à une étape prérempli");
  {
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    // Partie rangée par étape (le test d'objets, plus bas, liste tous les modèles).
    const groups = (html) => html.slice(html.indexOf("data-template-stage"), html.indexOf("Test d’objets"));
    const stages = (html) => [...html.matchAll(/data-template-stage="(\w+)"/g)].map((m) => m[1]);
    const t1 = await get("/gestion?tc=EMAIL&tv=SALES");
    check(t1.includes('aria-current="page"') && stages(t1).slice(0, 4).join() === "MAIL_1,MAIL_2,MAIL_3,MAIL_4", "ouvert sur Tier 1 : Mail 1, Relance 1, Relance 2, Relance 3 dans l'ordre", stages(t1).join());
    check(groups(t1).includes("Relance 2 · Tier 1") && !groups(t1).includes("· Tier 2") && !groups(t1).includes("· Tier 3"), "onglet Tier 1 : seulement les modèles du Tier 1");
    const t3 = await get("/gestion?tc=EMAIL&tv=SALES&tt=T3");
    check(stages(t3).includes("MAIL_9") && groups(t3).includes("Relance 2 · Tier 3") && !groups(t3).includes("· Tier 1"), "onglet Tier 3 : toutes les relances jusqu'au Mail 9 (même cadence), aucun modèle Tier 1", stages(t3).join());
    const add = await get("/gestion?tc=EMAIL&tv=SALES&tt=T3&ns=MAIL_2");
    check(add.includes("+ Nouveau modèle Tier 3 · Relance 1") && /<option value="MAIL_2" selected=""/.test(add) && /<input[^>]*name="tiers"[^>]*checked=""[^>]*value="T3"/.test(add), "« + Ajouter à cette étape » : formulaire ouvert, étape Relance 1 et Tier 3 cochés d'avance");
  }

  console.log("Prospecter par Tier : changer d'étape, de secteur ou de plateforme dans les mails garde le Tier choisi");
  {
    const mk = async (name, revenue, tier) => {
      const c = await company(name, { status: "TO_CONTACT", revenue, contacts: [{ name: "Tess Tier", email: `tess@${name.toLowerCase().replace(/\W+/g, "")}.fr`, isPrimary: true }] });
      await prisma.company.update({ where: { id: c.id }, data: { tier } });
      await task(c, "EMAIL", { cycleStage: "MAIL_1" });
      return c;
    };
    const one = await mk("Mails Tier Un", 50_000_000, "T1");
    const two = await mk("Mails Tier Deux", 5_000_000, "T2");
    const get = async (path) => (await fetch(`${BASE}${path}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "").replace(/&amp;/g, "&");
    const start = await get("/prospecter?tier=T1&canal=EMAIL&who=all");
    const links = [...start.matchAll(/<a\b[^>]*\bdata-(?:step|sector|cms)="[^>]*>/g)].map((m) => m[0].match(/href="([^"]*)"/)?.[1] ?? "");
    const mail1 = links.find((h) => h.includes("etape=MAIL_1"));
    check(links.length > 0 && links.every((h) => h.includes("tier=T1")), "mails du Tier 1 : liens d'étape, de secteur et de plateforme gardent le Tier", JSON.stringify(links.slice(0, 3)));
    const step = mail1 ? await get(mail1) : "";
    check(step.includes(one.name) && !step.includes(two.name) && !start.includes(two.name), "Tier 1 puis « Mail 1 » : aucun mail d'un autre Tier dans la file", mail1);
    await prisma.company.deleteMany({ where: { id: { in: [one.id, two.id] } } });
  }

  console.log("Fiches de Vianney sans contact de sa part depuis 3 jours ouvrés : réattribuées à Balthazar avec leurs tâches");
  {
    const vianney = await prisma.user.findUniqueOrThrow({ where: { name: "vianney" } });
    const mk = (name, extra = {}) => company(name, { status: "TO_CONTACT", assignedToId: vianney.id, ...extra });
    const vtask = (c, extra = {}) => prisma.calendarEntry.create({ data: { companyId: c.id, ownerId: vianney.id, type: "EMAIL", cycleStage: "MAIL_2", date: day(0), ...extra } });
    const contact = (c, authorId, daysAgo) => prisma.interaction.create({ data: { companyId: c.id, type: "EMAIL", content: "Mail envoyé", authorId, date: day(-daysAgo) } });
    const never = await mk("Idle Jamais contactée");
    const recent = await mk("Idle Contactée hier");
    await contact(recent, vianney.id, 1);
    const waiting = await mk("Idle Cycle en attente");
    await contact(waiting, vianney.id, 6);
    await vtask(waiting, { date: day(2), createdAt: day(-10) });
    const stalled = await mk("Idle Relance oubliée");
    await contact(stalled, vianney.id, 6);
    const stalledTask = await vtask(stalled, { createdAt: day(-10) });
    const queued = await mk("Idle Reçue hier");
    await vtask(queued, { cycleStage: "MAIL_1", createdAt: day(-1) });
    const warm = await mk("Idle En attente", { status: "ON_HOLD" });
    const byMe = await mk("Idle Contactée par moi");
    await contact(byMe, owner.id, 1);
    await act("reassignIdle");
    const who = async (c) => (await prisma.company.findUnique({ where: { id: c.id }, select: { assignedToId: true } })).assignedToId;
    check((await who(never)) === owner.id && (await who(byMe)) === owner.id, "fiche jamais contactée, ou contactée seulement par moi : passe à Balthazar");
    check((await who(stalled)) === owner.id && (await prisma.calendarEntry.findUnique({ where: { id: stalledTask.id } })).ownerId === owner.id, "relance oubliée depuis 6 jours : la fiche et sa tâche passent à Balthazar");
    check((await who(recent)) === vianney.id && (await who(waiting)) === vianney.id && (await who(queued)) === vianney.id, "contactée hier, cycle qui attend son J+n, ou reçue hier : la fiche reste à Vianney");
    check((await who(warm)) === vianney.id, "fiche plus avancée (en attente) : ne bouge pas");
    await prisma.company.deleteMany({ where: { id: { in: [never, recent, waiting, stalled, queued, warm, byMe].map((c) => c.id) } } });
  }

  console.log("Agenda partagé : connexion Google de chacun visible, « M'ajouter » sur le rendez-vous d'un collègue (CRM et Google)");
  {
    const FAKE = "http://localhost:54330/calendar/events";
    const vianney = await prisma.user.findUniqueOrThrow({ where: { name: "vianney" } });
    const created = [];
    const ensureCal = async (u, email) => {
      const has = await prisma.googleAccount.findUnique({ where: { userId_purpose: { userId: u.id, purpose: "CALENDAR" } } });
      if (has) return has.email;
      created.push((await prisma.googleAccount.create({ data: { userId: u.id, purpose: "CALENDAR", email, refreshToken: "fake-refresh", accessToken: "fake-access", expiresAt: new Date(Date.now() + 3600_000) } })).id);
      return email;
    };
    await ensureCal(vianney, "vianney@agenda.test");
    await ensureCal(owner, "balthazar@agenda.test");
    // Même adresse que l'action : Google Agenda, sinon Gmail, sinon le profil.
    const acc = (purpose) => prisma.googleAccount.findUnique({ where: { userId_purpose: { userId: owner.id, purpose } } });
    const myEmail = (await acc("CALENDAR"))?.email || (await acc("MAIL"))?.email || (await prisma.user.findUnique({ where: { id: owner.id } })).email;
    const gEvent = await fetch(FAKE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ summary: "Rendez-vous de Vianney", start: { dateTime: day(1, 15).toISOString() } }) }).then((r) => r.json());
    const g = await act("joinAgendaEvent", `g:${gEvent.id}`, vianney.id);
    const gAfter = await fetch(`${FAKE}/${gEvent.id}`).then((r) => r.json());
    check(g.result?.ok && gAfter.attendees?.some((a) => a.email === myEmail) && gAfter.sendUpdates === "all", "Agenda : « M'ajouter » sur un rendez-vous Google d'un collègue → invité (Google envoie l'invitation)", JSON.stringify([g.result, gAfter.attendees, gAfter.sendUpdates]));
    const again = await act("joinAgendaEvent", `g:${gEvent.id}`, vianney.id);
    check(again.result?.ok && /déjà invité/.test(again.result.text), "Agenda : déjà invité, rien n'est ajouté deux fois", JSON.stringify(again.result));
    const crmG = await fetch(FAKE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ summary: "Démo de Vianney" }) }).then((r) => r.json());
    const co = await company("Agenda Partage");
    const demo = await prisma.calendarEntry.create({ data: { companyId: co.id, ownerId: vianney.id, type: "DEMO", date: day(1, 11), googleEventId: crmG.id } });
    const c = await act("joinAgendaEvent", demo.id, vianney.id);
    const withMe = await prisma.calendarEntry.findUnique({ where: { id: demo.id }, include: { participants: { select: { id: true } } } });
    const crmAfter = await fetch(`${FAKE}/${crmG.id}`).then((r) => r.json());
    check(c.result?.ok && withMe.participants.some((p) => p.id === owner.id) && crmAfter.attendees?.some((a) => a.email === myEmail), "Agenda : « M'ajouter » sur une démo d'un collègue → « avec aussi » dans le CRM et invité dans son Google Agenda", JSON.stringify([c.result, crmAfter.attendees]));
    const mine = await act("joinAgendaEvent", (await prisma.calendarEntry.create({ data: { companyId: co.id, ownerId: owner.id, type: "DEMO", date: day(1, 9) } })).id, owner.id);
    check(mine.result?.ok === false, "Agenda : pas de « M'ajouter » sur son propre rendez-vous", JSON.stringify(mine.result));
    const agenda = (await fetch(`${BASE}/calendar`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(agenda.includes('data-google="ok"') && /Vianney[\s\S]{0,400}data-google="(ok|expired)"/.test(agenda), "Agenda : la connexion Google Agenda de chacun est affichée à côté de son nom");
    await prisma.company.delete({ where: { id: co.id } });
    await prisma.googleAccount.deleteMany({ where: { id: { in: created } } });
  }

  console.log("Clients : vue par statut (date et ligne d'avancement, chaleur, notes), « En attente de production » et « En veille »");
  {
    const page = async () => (await fetch(`${BASE}/suivre`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const rowOf = (html, c) => { const i = html.indexOf(`data-company="${c.id}"`); return i < 0 ? "" : html.slice(i, html.indexOf("</article>", i)); };
    const sectionOf = (html, st) => html.split(`data-testid="clients-status-${st}"`)[1]?.split('data-testid="clients-status-')[0] ?? "";
    const flat = (h) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    // Démo dans 4 jours, planifiée il y a 4 jours : à mi-chemin.
    const demo = await company("Statut Demo", { status: "DEMO_SCHEDULED" });
    await prisma.statusChange.create({ data: { companyId: demo.id, status: "DEMO_SCHEDULED", createdAt: day(-4) } });
    await task(demo, "DEMO", { date: day(4, 10) });
    // En attente de test, chaleur 3 (pop-up).
    const wait = await company("Statut Attente", { status: "DEMO_SCHEDULED" });
    const w = await act("changeStatusWithDetails", wait.id, "AWAITING_TEST", form({ since: ymd(day(-1)), warmth: "3", assigneeId: owner.id }));
    // En test depuis 2 jours, fin dans 5 jours, avec ses notes.
    const test = await company("Statut Test", { status: "AWAITING_TEST" });
    const t = await act("changeStatusWithDetails", test.id, "TESTING", form({ start: ymd(day(-2)), end: ymd(day(5)), trialNotes: "Teste la recherche sur 3 catégories", assigneeId: owner.id }));
    // Pilote concluant (Tier 1) : « En attente de production ».
    const pil = await company("Statut Pilote", { status: "PILOT_2", revenue: 40_000_000 });
    await prisma.statusChange.create({ data: { companyId: pil.id, status: "PILOT_2", createdAt: day(-20) } });
    const pilTask = await task(pil, "CALL");
    const prod = await act("recordProspectOutcome", pilTask.id, "ST_AWAITING_PRODUCTION", form({ date: ymd(workday(10)), time: "10:00" }));
    // En veille : date et raisons, sans chaleur.
    const dor = await company("Statut Veille", { status: "DEMO_SCHEDULED" });
    const d = await act("changeStatusWithDetails", dor.id, "DORMANT", form({ date: ymd(workday(60)), time: "10:00", nextType: "EMAIL", summary: "Pas de budget avant septembre", assigneeId: owner.id }));
    const dorPlanned = await planned(dor.id);
    check(
      w.ok && (await prisma.company.findUnique({ where: { id: wait.id } })).warmth === 3 && t.ok && prod.ok && (await prisma.company.findUnique({ where: { id: pil.id } })).status === "AWAITING_PRODUCTION" && d.ok && (await prisma.company.findUnique({ where: { id: dor.id } })).status === "DORMANT" && dorPlanned.length === 1 && dorPlanned[0].type === "EMAIL" && dorPlanned[0].notes.startsWith("Reprendre contact (client en veille)"),
      "statuts : chaleur en attente de test, pilote concluant → « En attente de production », « En veille » sans chaleur (reprise de contact datée)",
      JSON.stringify([w, t, prod, d, dorPlanned.map((e) => e.notes)])
    );
    const html = await page();
    const demoRow = flat(rowOf(html, demo));
    const ratio = Number(rowOf(html, demo).match(/data-ratio="(\d+)"/)?.[1] ?? -1);
    check(html.includes('data-testid="clients-by-status"') && sectionOf(html, "DEMO_SCHEDULED").includes(`${PREFIX}Statut Demo`) && /Démo le .* à 10h00/.test(demoRow) && demoRow.includes("dans 4 jours") && ratio >= 40 && ratio <= 60, "vue par statut : démo planifiée avec sa date et la ligne jusqu'au jour J", JSON.stringify({ demoRow: demoRow.slice(0, 160), ratio }));
    const waitRow = rowOf(html, wait);
    check(sectionOf(html, "AWAITING_TEST").includes(`${PREFIX}Statut Attente`) && waitRow.includes('data-warmth="3"') && flat(waitRow).includes("en attente depuis"), "vue par statut : en attente de test, avec la chaleur (1 à 5)", flat(waitRow).slice(0, 160));
    const testRow = flat(rowOf(html, test));
    check(sectionOf(html, "TESTING").includes(`${PREFIX}Statut Test`) && /Du .+ au .+/.test(testRow) && testRow.includes("jour 2 sur 7") && testRow.includes("Teste la recherche sur 3 catégories") && rowOf(html, test).includes('data-testid="status-bar"'), "vue par statut : en test, du début à la fin avec la ligne d'avancement et les notes du test", testRow.slice(0, 200));
    check(sectionOf(html, "AWAITING_PRODUCTION").includes(`${PREFIX}Statut Pilote`) && sectionOf(html, "PILOT_1").includes("Tier 1 et 2"), "vue par statut : « En attente de production » (Tier 1 et 2)");
    const dorRow = rowOf(html, dor);
    check(sectionOf(html, "DORMANT").includes(`${PREFIX}Statut Veille`) && flat(dorRow).includes("Recontacter le") && flat(dorRow).includes("Pas de budget avant septembre") && !dorRow.includes("data-warmth"), "vue par statut : « En veille » avec la date de reprise de contact et les raisons (sans chaleur)", flat(dorRow).slice(0, 160));
    const carousel = (await fetch(`${BASE}/suivre?vue=carrousel&statut=DORMANT`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const panel = carousel.split('data-panel="DORMANT"')[1] ?? "";
    check(
      carousel.includes('data-testid="clients-carousel"') && (carousel.match(/role="tab"/g) ?? []).length === 9 && /aria-selected="true"[^>]*data-tab="DORMANT"/.test(carousel) && panel.includes(`${PREFIX}Statut Veille`) && !panel.includes(`${PREFIX}Statut Demo`),
      "vue carrousel : un onglet par statut, le statut choisi (dans l'adresse) en grande carte avec ses clients"
    );
    await prisma.company.deleteMany({ where: { id: { in: [demo.id, wait.id, test.id, pil.id, dor.id] } } });
  }

  console.log("Clients : une frise par Tier, chaque client placé selon l'avancement de son étape, dates modifiables");
  {
    const clients = async () => (await fetch(`${BASE}/suivre?vue=frises`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const positionOf = (html, c) => html.split(`data-company="${c.id}"`)[1]?.match(/data-position="(\d+)"/)?.[1];
    const client = async (name, tier, status, started) => {
      const c = await company(name);
      await prisma.company.update({ where: { id: c.id }, data: { tier, status } });
      await prisma.statusChange.create({ data: { companyId: c.id, status, createdAt: day(-started) } });
      return c;
    };
    const mid = await client("FriseMilieu", "T3", "TESTING", 3);
    const end = await client("FriseFin", "T3", "TESTING", 7);
    const over = await client("FriseDepasse", "T3", "TESTING", 13);
    const pilot = await client("FrisePilote", "T2", "PILOT_1", 7);
    const big = await client("FriseT3", "T1", "TESTING", 7);
    const html = await clients();
    check(positionOf(html, mid) === "46" && html.includes("Test · jour 3 sur 7"), "Tier 3, jour 3 du test d'une semaine : avancé d'autant sur la frise", positionOf(html, mid));
    check(positionOf(html, end) === "80", "Tier 3, fin de la semaine de test : au bout du test", positionOf(html, end));
    check(positionOf(html, over) === "80" && html.includes("dépassé de 6 j"), "test dépassé : reste au bout de l'étape, en retard", positionOf(html, over));
    check(positionOf(html, pilot) === "43", "Tier 2, jour 7 sur 21 de Pilote 1 : un tiers de l'étape", positionOf(html, pilot));
    const section = (t) => html.split(`data-testid="tier-cycle-${t}"`)[1]?.split('data-testid="tier-cycle-')[0] ?? "";
    check(!section("T3").includes(">Attente<") && !section("T3").includes(">Pilote<") && section("T3").includes(">Déployé<") && section("T2").includes(">Pilote<") && section("T1").includes(">Attente<"), "frises : Tier 3 sans pilote, Tier 1 et 2 avec l'attente de pilote et le pilote");

    const later = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const saved = await act("saveClientPlan", mid.id, form({ TESTING_end: later(14), note: "Équipe du client en congés" }));
    const call = await prisma.calendarEntry.findFirst({ where: { companyId: mid.id, type: "CALL", status: "PLANNED", notes: "Call de fin de test" } });
    const moved = await clients();
    check(saved.result?.ok && positionOf(moved, mid) === "31" && moved.includes("Équipe du client en congés"), "cycle modifié : test rallongé, le client recule sur la frise, raison affichée", JSON.stringify(saved) + positionOf(moved, mid));
    check(!!call && ymd(call.date) === later(14), "cycle modifié : call de fin de test posé dans l'agenda à la date choisie", call?.date);
    await act("saveClientPlan", big.id, form({ TESTING_end: later(14) }));
    const shifted = (await act("companyPeek", big.id)).result?.fields.find((f) => f.name === "PILOT_1_start")?.value;
    check(shifted === later(14), "cycle modifié : le pilote suivant se recale sur la nouvelle fin de test", shifted);
    const bad = await act("saveClientPlan", mid.id, form({ TESTING_start: later(5), TESTING_end: later(2) }));
    check(bad.result?.ok === false && bad.result.error.includes("la fin doit suivre le début"), "dates incohérentes : refusées avec un message", JSON.stringify(bad));
    const reset = await act("resetClientPlan", mid.id);
    const back = await clients();
    check(reset.result?.ok && positionOf(back, mid) === "46" && (await prisma.calendarEntry.count({ where: { companyId: mid.id, status: "PLANNED", notes: "Call de fin de test" } })) === 0, "retour au cycle standard : position et agenda remis");

    const blank = await client("FriseSansTache", "T2", "PILOT_1", 3);
    const doneClient = await client("FriseDeploye", "T2", "DEPLOYMENT", 10);
    const board = await clients();
    const rowOf = (c) => board.split(`data-company="${c.id}"`)[1]?.split("data-company=")[0] ?? "";
    check(rowOf(blank).includes("Aucune action prévue") && rowOf(over).includes("Test dépassé de 6 j"), "À traiter : client sans action et test dépassé signalés, avec leur raison", rowOf(blank).slice(0, 300));
    check(!board.includes(`data-company="${doneClient.id}"`) && board.split('data-testid="clients-deployed"')[1]?.includes("FriseDeploye"), "déployé : hors des frises, dans la section Déployés");
    const detail = await act("companyPeek", blank.id);
    check(detail.result?.fields.some((f) => f.name === "TESTING_end") && Array.isArray(detail.result.tasks) && Array.isArray(detail.result.history), "panneau du client : dates du cycle, tâches et échanges", JSON.stringify(detail).slice(0, 200));

    await task(mid, "CALL");
    const noPilot = await act("recordStageOutcome", mid.id, "CALL", "ST_PILOT_1", form({ date: ymd(workday(7)), time: "10:00" }));
    check(!noPilot.ok && (await prisma.company.findUnique({ where: { id: mid.id } })).status === "TESTING", "Tier 3 : pas de « Pilote 1 lancé » après le test", JSON.stringify(noPilot));
    const direct = await act("recordStageOutcome", mid.id, "CALL", "ST_DEPLOYED", form({}));
    check(direct.ok && (await prisma.company.findUnique({ where: { id: mid.id } })).status === "DEPLOYMENT", "Tier 3 : du test directement au déploiement", JSON.stringify(direct));
  }

  console.log("Réponse « Fausse alerte » : les contacts mis en pause par la réponse reprennent");
  {
    const c = await company("Fausse Alerte", {
      contacts: [
        { name: "Rémi Repond", email: "remi@fausse-alerte.test", isPrimary: true },
        { name: "Paula Pause", email: "paula@fausse-alerte.test", stoppedChannels: ["EMAIL", "CALL", "LINKEDIN", "WHATSAPP"] },
      ],
    });
    const reply = await task(c, "EMAIL", { notes: "Réponse reçue de Rémi Repond : « Re: Votre site »" });
    const r = await act("recordProspectOutcome", reply.id, "FALSE_ALARM", form());
    const paula = await prisma.contact.findFirstOrThrow({ where: { companyId: c.id, name: "Paula Pause" } });
    check(r.ok !== false && paula.stoppedChannels.length === 0, "fausse alerte : Paula de nouveau relancée", JSON.stringify([r, paula.stoppedChannels]));
  }

  console.log("Pilotage › Marché : couverture, actions et démos d'un secteur, sur la période et la précédente");
  {
    const sector = "Secteur Marché Test";
    const [a, b] = await Promise.all(["Marché A", "Marché B", "Marché C"].map((n) => company(n, { sector, status: "TO_CONTACT" })));
    const now = new Date();
    await task(a, "CALL", { status: "DONE", completedAt: now, date: now, outcome: "INTERESTED" });
    await task(a, "EMAIL", { status: "DONE", completedAt: now, date: now, outcome: "SENT" });
    // Avant la période (7 jours) : compte pour la période précédente, et la fiche est déjà contactée.
    const before = new Date(Date.now() - 10 * 86_400_000);
    await task(b, "CALL", { status: "DONE", completedAt: before, date: before, outcome: "NO_ANSWER" });
    await prisma.statusChange.create({ data: { companyId: a.id, status: "DEMO_SCHEDULED", userId: owner.id } });
    const html = (await fetch(`${BASE}/marche?p=7j&secteur=${encodeURIComponent(sector)}`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    check(html.includes("Couverture du marché par secteur") && html.includes("2 fiches sur 3"), "Marché : 2 fiches contactées sur 3 dans le secteur filtré", html.match(/\d+ fiches sur \d+/)?.[0]);
    check(html.includes("2 actions faites") && html.includes("vs 1 avant"), "Marché : 2 actions sur 7 jours, 1 la période précédente");
    check(html.includes("1 démo planifiée sur la période"), "Marché : la démo planifiée est comptée");
  }

  console.log("Groupes : choisis à la création (existant ou nouveau), filtre « Groupe » dans les listes");
  {
    const mk = (name, groupName) => act("createCompany", form({ name: `${PREFIX}${name}`, groupName }));
    const first = await mk("Créa Alpha", `${PREFIX}Groupe Créa`);
    const one = await prisma.company.findFirst({ where: { name: `${PREFIX}Créa Alpha` }, include: { group: true } });
    check(one?.group?.name === `${PREFIX}Groupe Créa`, "nouveau groupe à la création : sa fiche est créée et la marque y est rattachée", first.error);
    await mk("Créa Beta", `${PREFIX}GROUPE créa`);
    const two = await prisma.company.findFirst({ where: { name: `${PREFIX}Créa Beta` } });
    const groupCopies = await prisma.company.count({ where: { name: { equals: `${PREFIX}Groupe Créa`, mode: "insensitive" } } });
    check(!!one?.groupId && two?.groupId === one.groupId && groupCopies === 1, "groupe existant (majuscules ou non) : même groupe, pas de doublon", `${groupCopies} fiche(s) de groupe`);
    await company("Créa Seule");
    const list = async (group, q) => (await fetch(`${BASE}/companies?q=${encodeURIComponent(q)}&group=${group}&size=200`, { headers: { cookie } }).then((r) => r.text())).replace(/<!-- -->/g, "");
    const byGroup = await list(one?.groupId, "Flow");
    check(byGroup.includes(">Flow Créa Alpha<") && byGroup.includes(">Flow Créa Beta<") && !byGroup.includes(">Flow Créa Seule<"), "filtre sur un groupe : sa fiche et ses marques, rien d'autre");
    const outside = await list("none", "Flow Créa Seule");
    const outsideBrand = await list("none", "Flow Créa Alpha");
    check(outside.includes(">Flow Créa Seule<") && !outsideBrand.includes(">Flow Créa Alpha<"), "filtre « Hors groupe » : les fiches sans groupe");
    check(byGroup.includes("Groupe : Flow Groupe Créa"), "filtre actif affiché : « Groupe : <nom> »");
  }

  console.log("Compte qui ne prospecte pas (ex. Alexis) : administrateur sans fiche attribuée, sans file du jour, sans page Prospecter");
  {
    await prisma.user.deleteMany({ where: { name: "flownoprospect" } });
    const np = await prisma.user.create({ data: { name: "flownoprospect", displayName: "Flow Sans Prospection", passwordHash: "x", role: "ADMIN", prospects: false } });
    const c = await company("SansProspection");
    const r = await act("setCompanyAssignee", c.id, np.id);
    check(r.ok && (await prisma.company.findUnique({ where: { id: c.id } })).assignedToId === null, "fiche qu'on lui attribue : reste sans responsable", r.error);
    const created = await prisma.company.create({ data: { name: `${PREFIX}SansProspection bis`, assignedToId: np.id } });
    check(created.assignedToId === null, "fiche créée à son nom (extension, Calendly…) : sans responsable");
    const saved = cookie;
    cookie = await sessionCookie("flownoprospect");
    check(!(await act("generateDailyQueue", form({}))).ok, "pas de file de prospection du jour");
    const page = await fetch(`${BASE}/prospecter`, { headers: { cookie }, redirect: "manual" });
    check(page.status >= 300 && page.status < 400 && new URL(page.headers.get("location"), BASE).pathname === "/", "page Prospecter : renvoyé à sa journée", String(page.status));
    const home = await fetch(`${BASE}/`, { headers: { cookie } }).then((res) => res.text());
    check(home.includes('aria-label="Gestion"') && !home.includes('aria-label="Prospecter"'), "barre : Gestion comme un administrateur, sans Prospecter");
    cookie = saved;
    await prisma.user.delete({ where: { id: np.id } });
  }

  console.log("Compte supprimé : sa session, encore signée, est refusée tout de suite");
  {
    await prisma.user.deleteMany({ where: { name: "flowgone" } });
    const gone = await prisma.user.create({ data: { name: "flowgone", displayName: "Flow Gone", passwordHash: "x", role: "ADMIN" } });
    const goneCookie = await sessionCookie("flowgone");
    await prisma.user.delete({ where: { id: gone.id } });
    const visit = async (path) => {
      const res = await fetch(`${BASE}${path}`, { headers: { cookie: goneCookie }, redirect: "manual" });
      const cleared = /crm_session=;/.test(res.headers.get("set-cookie") ?? "") ? " cookie effacé" : "";
      return `${path} → ${res.status} ${res.headers.get("location") ? new URL(res.headers.get("location"), BASE).pathname : ""}${cleared}`;
    };
    const seen = (await Promise.all(["/companies", "/api/export", "/deconnexion"].map(visit))).join(" | ");
    check(
      seen === "/companies → 307 /deconnexion | /api/export → 307 /login cookie effacé | /deconnexion → 307 /login cookie effacé",
      "pages et export refusés, cookie effacé, retour à /login",
      seen,
    );
  }

  await prisma.setting.deleteMany({ where: { key: "cycle:days" } });
  if (savedCadence) await prisma.setting.update({ where: { key: "cadence" }, data: { value: savedCadence.value } });
  else await prisma.setting.deleteMany({ where: { key: "cadence" } });

  await prisma.company.deleteMany({ where: { name: { startsWith: PREFIX } } });
  console.log(`\n${passes} vérification(s) OK, ${failures} échec(s)`);
  if (failures) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

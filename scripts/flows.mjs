// Tests de scénarios du moteur de prospection : appelle les vraies actions serveur (via /api/test/action) sur la base de test,
// puis vérifie en base ce qu'elles ont produit (tâches, historique, statuts, relances, annulation).
// Prérequis : node scripts/testdb.mjs + scripts/dev-test.sh en cours d'exécution (port 3100).

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3100";
const SECRET = process.env.SESSION_SECRET_TEST ?? "local-test-secret-not-for-production";
process.env.DATABASE_URL = "postgresql://postgres:postgres@localhost:54329/crm_test";

const prismaModule = await import("../src/generated/prisma/index.js");
const { PrismaClient } = prismaModule.default ?? prismaModule;
const prisma = new PrismaClient();

const b64url = (bytes) => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sessionCookie(name) {
  const user = await prisma.user.findUniqueOrThrow({ where: { name } });
  const payload = { uid: user.id, name: user.name, displayName: user.displayName, role: user.role, exp: Date.now() + 3600_000 };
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
/** Jour ouvré à J+n (même règle que le serveur : samedi et dimanche repoussés au lundi). */
const workday = (offset) => {
  const d = day(offset);
  if (d.getDay() === 6) d.setDate(d.getDate() + 2);
  else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return d;
};
const sameDay = (a, b) => ymd(new Date(a)) === ymd(new Date(b));

let owner;
async function company(name, { relevance = "VERY", contacts = [{ name: "Jean Test", phone: "06 11 22 33 44", isDecisionMaker: true, isPrimary: true }], status = "TO_CALL", ...extra } = {}) {
  return prisma.company.create({
    data: { name: `${PREFIX}${name}`, status, relevance, assignedToId: owner.id, contacts: { create: contacts }, ...extra },
    include: { contacts: { orderBy: { createdAt: "asc" } } },
  });
}
async function task(c, type, { contact = c.contacts[0], date = day(0), ...extra } = {}) {
  return prisma.calendarEntry.create({ data: { companyId: c.id, contactId: contact?.id ?? null, ownerId: owner.id, type, date, ...extra } });
}
const planned = (companyId, where = {}) => prisma.calendarEntry.findMany({ where: { companyId, status: "PLANNED", ...where }, orderBy: { date: "asc" } });

async function main() {
  owner = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  cookie = await sessionCookie("balthazar");
  await prisma.company.deleteMany({ where: { name: { startsWith: PREFIX } } });
  await prisma.setting.deleteMany({ where: { key: { startsWith: "dayPlan:" } } });
  // Le serveur de test peut garder d'anciennes connexions après une réinitialisation : on le réveille d'abord.
  for (let i = 0; i < 3; i++) await act("__ping").catch(() => {});

  console.log("Appel : pas de réponse → relance n°1 planifiée, appel noté");
  {
    const c = await company("NoAnswer");
    const t = await task(c, "CALL");
    const r = await act("recordProspectOutcome", t.id, "NO_ANSWER", form());
    check(r.ok, "résultat enregistré", r.error);
    const done = await prisma.calendarEntry.findUnique({ where: { id: t.id } });
    check(done.status === "DONE", "tâche d'origine faite");
    const next = await planned(c.id, { type: "CALL" });
    check(next.length === 1 && next[0].followUpNumber === 1 && sameDay(next[0].date, workday(2)), "relance d'appel n°1 à J+2", JSON.stringify(next.map((n) => [n.followUpNumber, ymd(n.date)])));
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
    const cb = next.find((n) => new Date(n.date).getTime() === when.getTime());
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

  console.log("Appel : intéressé, documentation → mail du jour + rappel à J+3");
  {
    const c = await company("Docs");
    const t = await task(c, "CALL");
    const r = await act("recordProspectOutcome", t.id, "INTERESTED", form({ next: "docs" }));
    check(r.ok, "résultat enregistré", r.error);
    const mail = await planned(c.id, { type: "EMAIL" });
    check(mail.some((m) => m.notes === "Envoyer la documentation (suite à l'appel)" && sameDay(m.date, new Date())), "tâche « envoyer la documentation » aujourd'hui");
    const call = await planned(c.id, { type: "CALL" });
    check(call.some((m) => sameDay(m.date, workday(3))), "rappel d'appel à J+3");
  }

  console.log("Pas intéressé : un non-décideur s'arrête seul, un décideur passe l'entreprise en Perdu");
  {
    const c = await company("NotDecider", {
      contacts: [
        { name: "Chef Décideur", phone: "06 00 00 00 01", isDecisionMaker: true },
        { name: "Assistant Test", phone: "06 00 00 00 02" },
      ],
    });
    const assistant = c.contacts.find((k) => k.name === "Assistant Test");
    const t = await task(c, "CALL", { contact: assistant });
    const r = await act("recordProspectOutcome", t.id, "NOT_INTERESTED", form({ note: "pas son sujet" }));
    check(r.ok, "résultat enregistré", r.error);
    const fresh = await prisma.company.findUnique({ where: { id: c.id }, include: { contacts: true } });
    check(fresh.status !== "LOST", "entreprise pas perdue pour un non-décideur", fresh.status);
    check(fresh.contacts.find((k) => k.id === assistant.id).stoppedChannels.length === 3, "le non-décideur n'est plus contacté");

    const d = await company("Decider");
    const t2 = await task(d, "CALL");
    const r2 = await act("recordProspectOutcome", t2.id, "NOT_INTERESTED", form());
    check(r2.ok, "résultat enregistré", r2.error);
    check((await prisma.company.findUnique({ where: { id: d.id } })).status === "LOST", "un décideur pas intéressé : entreprise perdue");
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

  console.log("Étape démo : « Démo réalisée » → statut « Proposition à envoyer »");
  {
    const c = await company("DemoDone", { status: "DEMO_SCHEDULED" });
    await task(c, "DEMO", { date: day(0, 10) });
    const t = await task(c, "CALL");
    const r = await act("recordProspectOutcome", t.id, "ST_DEMO_DONE", form());
    check(r.ok, "résultat enregistré", r.error);
    check((await prisma.company.findUnique({ where: { id: c.id } })).status === "PROPOSAL_TO_SEND", "statut « Proposition à envoyer »");
    check((await planned(c.id, { type: "DEMO" })).length === 0, "démo notée réalisée");
  }

  console.log("Fiche entreprise : résultat sans tâche prévue → même automatisation");
  {
    const c = await company("FromSheet", { contacts: [{ name: "Paul Fiche", email: "paul@flow.test", isPrimary: true }], status: "TO_CONTACT" });
    const r = await act("recordCompanyOutcome", c.id, "EMAIL", "SENT", form());
    check(r.ok, "résultat enregistré", r.error);
    check((await prisma.calendarEntry.count({ where: { companyId: c.id, type: "EMAIL", status: "DONE" } })) === 1, "action notée comme faite");
    check((await planned(c.id, { type: "EMAIL" })).some((n) => n.followUpNumber === 1), "relance planifiée");
  }

  console.log("Profil restreint : pas de génération de file");
  {
    const saved = cookie;
    cookie = await sessionCookie("alexis");
    const r = await act("fillProspectQueue", "CALL", 5);
    check(!r.ok, "remplissage refusé au profil restreint");
    cookie = saved;
  }

  if (typeof extraScenarios === "function") await extraScenarios();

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

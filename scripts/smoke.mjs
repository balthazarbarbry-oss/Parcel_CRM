// Test de non-régression : parcourt les pages clés du CRM de test (port 3100) avec une session valide
// et vérifie qu'elles répondent sans erreur, et que chaque filtre Entreprises réduit bien les résultats.
// Prérequis : node scripts/testdb.mjs + scripts/dev-test.sh en cours d'exécution.

import { FAKE_GMAIL_PORT, createFakeGmail } from "./fake-gmail.mjs";
import { FAKE_WEB_PORTS, startFakeWeb } from "./fake-web.mjs";
import { isOffDay } from "../src/lib/dates.ts";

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
const check = (cond, okMsg, koMsg) => (cond ? ok(okMsg) : fail(koMsg));
const ok = (msg) => console.log(`  ✓ ${msg}`);
const fail = (msg) => {
  failures++;
  console.log(`  ✗ ${msg}`);
};

async function get(path, cookie) {
  const res = await fetch(`${BASE}${path}`, { headers: { cookie }, redirect: "manual", signal: AbortSignal.timeout(120_000) });
  const html = await res.text();
  return { status: res.status, html };
}

// Samedi, dimanche et jours fériés sont off : Aujourd'hui et « À faire maintenant » n'affichent aucune tâche, seulement l'annonce du week-end.
const WEEKEND = isOffDay(new Date());
const WEEKEND_NOTE = "Pas de prospection";

const ERROR_MARKERS = ["Application error", "This page couldn’t load", "Unhandled Runtime Error", "NEXT_REDIRECT"];

async function page(path, cookie, mustContain = []) {
  const { status, html } = await get(path, cookie);
  const marker = ERROR_MARKERS.find((m) => html.includes(m));
  const missing = mustContain.filter((t) => !html.includes(t));
  if (status !== 200 || marker || missing.length) {
    fail(`${path} → ${status}${marker ? ` [${marker}]` : ""}${missing.length ? ` manque: ${missing.join(", ")}` : ""}`);
  } else ok(`${path}`);
  return html;
}

const resultCount = (html) => {
  // Le nombre est mis en valeur dans sa propre balise : on lit le texte sans les balises.
  const text = html.replace(/<!-- -->/g, "").replace(/<\/?span[^>]*>/g, "");
  const m = text.match(/>([\d\s\u00a0\u202f]+) résultats?\b/);
  const raw = (m?.[1] ?? "").replace(/[\s\u00a0\u202f]/g, "");
  return raw ? Number(raw) : NaN;
};

async function main() {
  const admin = await sessionCookie("balthazar");
  const restricted = await sessionCookie("alexis");
  const company = await prisma.company.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  const sector = company.sector;

  // Après une réinitialisation de la base, le serveur de test peut garder d'anciennes connexions : on les purge d'abord.
  for (let i = 0; i < 4; i++) await get("/companies", admin).catch(() => {});

  console.log("Pages (admin)");
  await page("/", admin, ["Suivi"]);
  const all = await page("/companies", admin, ["Pipeline"]);
  await page("/companies?view=pipeline", admin, ["Pipeline"]);
  await page(`/companies/${company.id}`, admin, [company.name, "Décideur"]);
  await page("/today", admin);
  for (const [key, canal] of [["call", "CALL"], ["mail", "EMAIL"], ["linkedin", "LINKEDIN"]]) {
    const r = await get(`/today/session/${key}`, admin);
    check([307, 308].includes(r.status) && (await fetch(`${BASE}/today/session/${key}`, { headers: { cookie: admin }, redirect: "manual" })).headers.get("location")?.includes(`/prospecter?canal=${canal}`), `/today/session/${key} → cockpit de prospection`, `/today/session/${key} : ${r.status}`);
  }
  await page("/calendar", admin, ["Agenda", "Créer", "Agendas", "Prochains rendez-vous", "Légende", "Afficher les week-ends"]);
  await page("/calendar?view=day&who=me", admin, ["Agenda", "Créer"]);
  await page("/calendar?view=month&who=all", admin, ["Agenda", "Créer"]);
  await page("/calendar?view=agenda", admin, ["Planning"]);
  await page("/calendar?view=week&we=1", admin, ["Masquer les week-ends"]);
  await page("/messages", admin, ["Messages", "Équipe"]);
  await page(`/companies/${company.id}`, admin, ["Partager"]);
  check((await get("/produits", admin)).status === 404, "page Tech retirée", "page Tech encore là");
  {
    const r = await get("/admin", admin);
    check([307, 308].includes(r.status) && (await fetch(`${BASE}/admin`, { headers: { cookie: admin }, redirect: "manual" })).headers.get("location")?.includes("/gestion#admin"), "Admin : la page mène à l'onglet « Admin & Compta » de Gestion", `/admin : ${r.status}`);
    await page("/gestion", admin, ["Admin &amp; Compta", "Compta &amp; Finance", "Ajouter une tâche"]);
  }
  await page("/gestion", admin, ["Gestion"]);
  await page("/companies/duplicates", admin);
  await page("/companies/nettoyage", admin, ["Nettoyage des boutiques PrestaShop", "Inactives", "Sites sans visiteurs"]);
  await page("/companies/new", admin);
  // Une tâche d'appel du jour à soi, ouverte exprès (focus) : le cockpit a quelque chose à afficher quel que soit le jour (le week-end, les
  // tâches de la base de test passent au jour ouvré suivant).
  const smokeOwner = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  await prisma.company.deleteMany({ where: { name: "SmokeDue Cockpit" } });
  const smokeDue = await prisma.company.create({
    data: {
      name: "SmokeDue Cockpit", status: "TO_CALL", relevance: "VERY", assignedToId: smokeOwner.id,
      contacts: { create: [{ name: "Due Test", phone: "06 55 44 33 22", isPrimary: true }] },
      calendarEntries: { create: [{ type: "CALL", status: "PLANNED", date: new Date(), ownerId: smokeOwner.id, cycleStage: "COLD_CALL" }] },
    },
    include: { calendarEntries: true },
  });
  const dueFocus = `/prospecter?focus=${smokeDue.calendarEntries[0].id}`;
  await page(dueFocus, admin, ["Prospecter", "Résultat"]);
  // Responsive : les résultats juste sous le message, toujours à l'écran (le message défile s'il est long ; barre collée en bas sur téléphone
  // et tablette), la fiche et le script défilent à part, les suites et la note se déplient sur écran moyen.
  const cockpitLayout = (await get(dueFocus, admin)).html;
  check(
    /sticky bottom-\[var\(--rail-space\)\][^"]*lg:static[^"]*lg:shrink-0/.test(cockpitLayout) && cockpitLayout.includes("contents lg:flex lg:min-h-0 lg:flex-col") && cockpitLayout.includes("lg:overflow-y-auto") && cockpitLayout.includes("Note, suites, passer") && cockpitLayout.includes("100dvh-var(--header-h"),
    "Prospecter : résultats juste sous le message et toujours à l'écran (barre en bas sur petit écran), fiche et script qui défilent à part",
    "Prospecter : mise en page adaptative absente"
  );

  // Téléphone : filtres repliés derrière un bouton, tableau en liste, barre d'icônes prise en compte par les actions collées en bas.
  const phoneList = (await get("/companies", admin)).html;
  const phoneTri = (await get("/tri", admin)).html;
  check(phoneList.includes('id="company-filters"') && phoneList.includes("rows-as-cards") && phoneTri.includes('id="tri-filters"'), "Téléphone : filtres repliables et tableau en liste", "Téléphone : filtres repliables ou tableau en liste absents");

  await page("/prospecter?canal=EMAIL", admin, ["Prospecter"]);
  await page("/prospecter?canal=LINKEDIN&who=all", admin, ["Prospecter"]);

  console.log("Filtres Entreprises (chacun doit réduire le total)");
  const total = resultCount(all);
  if (!Number.isFinite(total) || total === 0) fail(`total introuvable (${total})`);
  else ok(`total = ${total}`);
  const filters = {
    status: "TO_CALL",
    sector,
    city: company.city,
    dept: company.department,
    tag: "salon-2026",
    relevance: "EXTREMELY",
    phonePrefix: "06",
    phoneQuery: "06",
    scoreMin: "90",
    scoreMax: "50",
    email: "no",
    phone: "no",
    assignedTo: "unassigned",
    q: company.name.split(" ")[0],
  };
  for (const [key, value] of Object.entries(filters)) {
    const html = await page(`/companies?${key}=${encodeURIComponent(value)}`, admin);
    const n = resultCount(html);
    if (!Number.isFinite(n)) fail(`${key}=${value} : compteur introuvable`);
    else if (n >= total) fail(`${key}=${value} ne filtre pas (${n} / ${total})`);
    else ok(`${key}=${value} → ${n}`);
  }
  // Les mobiles 06 et 07 sont regroupés : « 06-07 », et les anciennes valeurs « 06 » / « 07 » donnent le même résultat.
  const mobiles = await page("/companies?phonePrefix=06-07", admin);
  const legacy06 = await page("/companies?phonePrefix=06", admin);
  const legacy07 = await page("/companies?phonePrefix=07", admin);
  check(resultCount(mobiles) === resultCount(legacy06) && resultCount(mobiles) === resultCount(legacy07) && resultCount(mobiles) < total, `06 et 07 regroupés (${resultCount(mobiles)} résultats, anciens liens identiques)`, `regroupement 06/07 : ${resultCount(mobiles)} / ${resultCount(legacy06)} / ${resultCount(legacy07)}`);
  check(mobiles.includes("06 / 07") && !/>\s*07\s*</.test(mobiles.replace(/<!-- -->/g, "")), "filtre : une seule pastille « 06 / 07 »", "filtre : pastilles 06 / 07 séparées");
  const combo = await page(`/companies?sector=${encodeURIComponent(sector)}&phonePrefix=06`, admin);
  ok(`combinaison secteur + préfixe → ${resultCount(combo)}`);
  await page(`/companies?view=pipeline&relevance=EXTREMELY&sector=${encodeURIComponent(sector)}`, admin, ["Pipeline"]);

  console.log("Tri Entreprises (pertinence puis statut, « Perdu » toujours à la fin)");
  for (const q of ["size=200", "size=200&sort=name", "size=25&page=2"]) {
    const html = await page(`/companies?${q}`, admin);
    const statuses = [...html.matchAll(/whitespace-nowrap shadow-sm[^>]*>([^<]+)</g)].map((m) => m[1]);
    const firstLost = statuses.indexOf("Perdu");
    if (firstLost !== -1 && statuses.slice(firstLost).some((st) => st !== "Perdu")) fail(`${q} : une entreprise non perdue après « Perdu »`);
    else ok(`${q} : « Perdu » en fin de liste (${statuses.length} lignes)`);
  }

  console.log("Filtres actifs dans la couleur d'accent (comme toute sélection)");
  const ACTIVE = "bg-brand text-on-brand border-brand";
  const noFilter = await get("/companies", admin);
  if (noFilter.html.includes(ACTIVE)) fail("un filtre est marqué actif alors qu'aucun n'est activé");
  else ok("aucun filtre actif : aucun marqué");
  for (const q of ["status=TO_CALL", "relevance=EXTREMELY", "phonePrefix=06", "email=no"]) {
    const { html } = await get(`/companies?${q}`, admin);
    if (html.includes(ACTIVE)) ok(`${q} : filtre marqué actif`);
    else fail(`${q} : filtre activé mais pas marqué`);
  }

  console.log("Résultats LinkedIn (ordre et couleurs)");
  // Une tâche LinkedIn due aujourd'hui doit exister pour que le cockpit affiche ses résultats.
  const liOwner = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeLI" } } });
  // Un numéro et une adresse : sans eux, la première ouverture du cockpit annule les tâches d'appel et de mail de la fiche (rerouteUnreachable).
  const liCompany = await prisma.company.create({ data: { name: "SmokeLI Test", status: "TO_CALL", relevance: "VERY", contacts: { create: [{ name: "Test LI", phone: "01 23 45 67 91", email: "test@smokeli.test", isPrimary: true }] } } });
  const liDate = new Date();
  liDate.setHours(9, 0, 0, 0);
  await prisma.calendarEntry.create({ data: { companyId: liCompany.id, ownerId: liOwner.id, type: "LINKEDIN", date: liDate, notes: "Envoyer la demande de connexion LinkedIn" } });
  const outcomeCallTask = await prisma.calendarEntry.create({ data: { companyId: liCompany.id, ownerId: liOwner.id, type: "CALL", date: liDate } });
  const outcomeMailTask = await prisma.calendarEntry.create({ data: { companyId: liCompany.id, ownerId: liOwner.id, type: "EMAIL", date: liDate } });
  const li = await page("/prospecter?canal=LINKEDIN&who=all", admin);
  const callPage = await page(`/prospecter?canal=CALL&who=all&focus=${outcomeCallTask.id}`, admin);
  const mailPage = await page(`/prospecter?canal=EMAIL&who=all&focus=${outcomeMailTask.id}`, admin);
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeLI" } } });
  const order = ["Répondu, intéressé", "Profil introuvable", "Message envoyé", "En attente d&#x27;acceptation", "Pas intéressé"];
  // Les boutons de résultat seulement (les modèles de script citent aussi « Pas intéressé »…).
  const outcomesOf = (html) => html.slice(Math.max(0, html.indexOf("--cols")));
  const liGrid = outcomesOf(li);
  const positions = order.map((label) => liGrid.indexOf(label.replace("&#x27;", "'")) === -1 ? liGrid.indexOf(label) : liGrid.indexOf(label.replace("&#x27;", "'")));
  if (positions.some((x) => x === -1)) fail(`résultats LinkedIn manquants (${positions.join(",")})`);
  else if (positions.some((x, i) => i > 0 && x < positions[i - 1])) fail(`ordre LinkedIn incorrect (${positions.join(",")})`);
  else ok("ordre LinkedIn : répondu, profil introuvable, message envoyé, en attente d'acceptation, pas intéressé");
  // Résultats doux (sous le message) : boutons en verre clair, seule l'icône porte la couleur de la famille (bleu, vert, rouge), plus de fonds teintés.
  const icons = ["text-blue-600", "text-emerald-600", "text-red-600"];
  if (icons.every((c) => li.includes(c)) && !li.includes("bg-emerald-50 text-emerald-900 ring-1 ring-inset ring-emerald-300") && !li.includes("bg-emerald-500 text-white")) ok("résultats doux : boutons clairs, icônes bleu / vert / rouge");
  else fail(`couleurs des résultats : ${icons.filter((c) => !li.includes(c)).join(", ")}`);
  const inOrder = (html, labels) => {
    const at = labels.map((l) => html.replace(/&#x27;/g, "'").indexOf(l));
    return at.every((x) => x > -1) && at.every((x, i) => i === 0 || x > at[i - 1]);
  };
  check(inOrder(outcomesOf(callPage), ["Intéressé", "Rappel demandé", "Pas de réponse", "Mauvais numéro", "Pas intéressé"]) && !callPage.includes("Barrage standard") && !callPage.includes(">Messagerie<"), "appels : Intéressé, Rappel demandé, Pas de réponse, Mauvais numéro, Pas intéressé (barrage et messagerie fusionnés)", "appels : ordre ou blocs incorrects");
  check(inOrder(outcomesOf(mailPage), ["Répondu, intéressé", "Adresse invalide", "Mail envoyé", "Pas intéressé"]), "mails : Répondu intéressé, Adresse invalide, Mail envoyé, Pas intéressé", "mails : ordre incorrect");
  check(callPage.includes("--cols") && callPage.includes("repeat(var(--cols)"), "résultats sur une seule ligne dans Prospecter", "résultats : pas de disposition sur une ligne");
  check(/aria-label="(Appeler|Mail|LinkedIn)"/.test(callPage) && !/>\s*Appeler\s*<kbd/.test(callPage.replace(/<!-- -->/g, "")), "boutons de canaux : des icônes (libellé en infobulle)", "boutons de canaux : verbes encore affichés");
  check(!/SIREN \d/.test(callPage) && callPage.includes('aria-label="Pertinence"'), "Prospecter : plus de SIREN ni d'effectif sous le titre, la pertinence à leur place", "Prospecter : SIREN encore affiché");
  const flat0 = li.replace(/<!-- -->/g, "");
  check(flat0.includes("lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]") && flat0.includes('aria-label="Avancement de la file"'), "Prospecter : infos sur 2/5, script et résultats sur 3/5, barre d'avancement", "Prospecter : mise en page 2/5 - 3/5 ou barre d'avancement absente");
  check(!flat0.includes("démo + Meet"), "Prospecter : légende grise des raccourcis retirée", "Prospecter : légende des raccourcis encore affichée");
  check(flat0.indexOf("Script") !== -1 && flat0.indexOf("Résultat") > flat0.indexOf("Message") - 1, "Prospecter : les résultats viennent après le message", "Prospecter : ordre message / résultats incorrect");

  console.log("LinkedIn : un contact arrêté (profil introuvable, pas intéressé, demande non acceptée en 2 semaines) n'est plus proposé");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeLIStopQ" } } });
  const liStopOwner = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  const liStopCo = await prisma.company.create({
    data: {
      name: "SmokeLIStopQ Test", status: "TO_CONTACT", assignedToId: liStopOwner.id,
      contacts: { create: [{ name: "Arrete Linkedin", linkedin: "https://linkedin.com/in/arrete", stoppedChannels: ["LINKEDIN"], isPrimary: true }, { name: "Actif Linkedin", linkedin: "https://linkedin.com/in/actif" }] },
    },
    include: { contacts: true },
  });
  const stoppedK = liStopCo.contacts.find((k) => k.name === "Arrete Linkedin");
  const activeK = liStopCo.contacts.find((k) => k.name === "Actif Linkedin");
  const liToday = new Date(); liToday.setHours(8, 0, 0, 0);
  const stoppedTask = await prisma.calendarEntry.create({ data: { companyId: liStopCo.id, contactId: stoppedK.id, ownerId: liStopOwner.id, type: "LINKEDIN", date: liToday, notes: "Envoyer la demande de connexion LinkedIn" } });
  const liQueue1 = (await get(`/prospecter?canal=LINKEDIN&who=all&focus=${stoppedTask.id}`, admin)).html.replace(/<!-- -->/g, "");
  check(!liQueue1.includes("Arrete Linkedin"), "file LinkedIn : la tâche d'un contact arrêté sur LinkedIn n'apparaît pas", "file LinkedIn : contact arrêté encore proposé");
  const activeTask = await prisma.calendarEntry.create({ data: { companyId: liStopCo.id, contactId: activeK.id, ownerId: liStopOwner.id, type: "LINKEDIN", date: liToday, notes: "Envoyer la demande de connexion LinkedIn" } });
  const liQueue2 = (await get(`/prospecter?canal=LINKEDIN&who=all&focus=${activeTask.id}`, admin)).html.replace(/<!-- -->/g, "");
  // Le nom tel qu'il est affiché (et non dans les données de la page, qui peuvent arriver avant l'affichage).
  const otherAt = liQueue2.indexOf("Arrete Linkedin</span>");
  const otherRow = liQueue2.slice(otherAt, otherAt + 900);
  check(liQueue2.includes("Actif Linkedin") && otherRow.includes("LinkedIn arrêté") && !/>Cibler</.test(otherRow), "file LinkedIn : le contact arrêté est marqué « LinkedIn arrêté », sans bouton « Cibler »", "file LinkedIn : contact arrêté encore ciblable");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeLIStopQ" } } });

  console.log("Statut d'un prospect calculé d'après ses coordonnées (jamais écrit en base)");
  const owner = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  const owner0 = owner;
  const dayAt = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    d.setHours(9, 0, 0, 0);
    return d;
  };
  const mkCompany = async (name, status, phone, entries) => {
    const c = await prisma.company.create({
      data: { name, status, contacts: { create: [{ name: "Test Smoke", email: "smoke@example.test", phone, isPrimary: true }] } },
      include: { contacts: true },
    });
    for (const [type, offset, entryStatus] of entries) {
      await prisma.calendarEntry.create({
        data: { companyId: c.id, contactId: c.contacts[0].id, ownerId: owner.id, type, date: dayAt(offset), status: entryStatus ?? "PLANNED", completedAt: entryStatus === "DONE" ? dayAt(offset) : null },
      });
    }
    return c;
  };
  await prisma.company.deleteMany({ where: { name: { startsWith: "[SMOKE]" } } });
  const mkStatus = (name, status, relevance, contact, extra = {}) =>
    prisma.company.create({ data: { name, status, relevance, contacts: { create: [{ name: "Test Smoke", isPrimary: true, ...contact, ...extra }] } } });
  const derived = [
    { name: "[SMOKE] tel seul", status: "TO_CONTACT", contact: { phone: "01 02 03 04 05" }, expect: "TO_CALL" },
    { name: "[SMOKE] mail seul", status: "TO_CALL", contact: { email: "smoke@example.test" }, expect: "TO_CONTACT" },
    { name: "[SMOKE] mail et tel", status: "ON_HOLD", contact: { email: "smoke@example.test", phone: "01 02 03 04 05" }, expect: "BOTH" },
    { name: "[SMOKE] linkedin seul", status: "TO_CALL", contact: { linkedin: "https://linkedin.com/in/smoke" }, expect: "NONE" },
    { name: "[SMOKE] mail arrete", status: "TO_CONTACT", contact: { email: "smoke@example.test", phone: "01 02 03 04 05" }, extra: { stoppedChannels: ["EMAIL"] }, expect: "TO_CALL" },
    { name: "[SMOKE] demo sans contact", status: "DEMO_SCHEDULED", contact: {}, expect: "DEMO_SCHEDULED" },
    { name: "[SMOKE] perdue", status: "LOST", contact: { phone: "01 02 03 04 05" }, expect: "LOST" },
    { name: "[SMOKE] peu", status: "TO_CALL", relevance: "LOW", contact: { phone: "01 02 03 04 05" }, expect: "ARCHIVED" },
  ];
  for (const t of derived) await mkStatus(t.name, t.status, t.relevance ?? null, t.contact, t.extra);
  const found = await fetch(`${BASE}/api/search?q=${encodeURIComponent("[SMOKE]")}`, { headers: { cookie: admin } }).then((r) => r.json());
  const keys = Object.fromEntries((found.companies ?? []).map((c) => [c.name, c.status]));
  for (const t of derived) check(keys[t.name] === t.expect, `${t.name} → ${t.expect}`, `${t.name} : ${keys[t.name]} au lieu de ${t.expect}`);
  // Aucune écriture : les statuts enregistrés sont restés tels quels après le passage des pages.
  await page("/companies?q=%5BSMOKE%5D", admin);
  await page("/", admin);
  const stored = Object.fromEntries((await prisma.company.findMany({ where: { name: { startsWith: "[SMOKE]" } }, select: { name: true, status: true } })).map((c) => [c.name, c.status]));
  check(derived.every((t) => stored[t.name] === t.status), "aucun statut de prospect réécrit en base (le statut se calcule à l'affichage)", `statuts réécrits : ${JSON.stringify(stored)}`);
  await prisma.company.deleteMany({ where: { name: { startsWith: "[SMOKE]" } } });

  console.log("Gmail (faux serveur : brouillons, réponses, mails envoyés, mails rejetés)");
  const fakeUrl = `http://localhost:${FAKE_GMAIL_PORT}`;
  let fakeServer = null;
  const reachable = await fetch(`${fakeUrl}/__control/reset`, { method: "POST" }).then(() => true).catch(() => false);
  if (!reachable) {
    fakeServer = createFakeGmail().server;
    await new Promise((resolve) => fakeServer.listen(FAKE_GMAIL_PORT, resolve));
  }
  const control = (path, body = {}) => fetch(`${fakeUrl}/__control/${path}`, { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
  await control("reset");
  const post = (path, body) =>
    fetch(`${BASE}${path}`, { method: "POST", headers: { cookie: admin, "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const account = await prisma.googleAccount.findFirst({ where: { purpose: "MAIL", userId: owner0.id } });
  if (!account) fail("compte Gmail fictif absent du jeu de test");
  const syncNow = async () => {
    await prisma.googleAccount.update({ where: { id: account.id }, data: { mailSyncedAt: null, mailSyncStartedAt: null } });
    await prisma.googleAccount.update({ where: { id: account.id }, data: { mailSyncedAt: new Date(Date.now() - 5 * 60_000) } });
    return post("/api/mail/sync", { force: true });
  };
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeGmail" } } });
  // Adresses de test qualifiées invalides lors d'un passage précédent : la liste noire est globale, on repart de zéro.
  await prisma.setting.deleteMany({ where: { key: { startsWith: "dead:EMAIL:" }, AND: { key: { endsWith: "@smokegmail.test" } } } });
  await prisma.interaction.deleteMany({ where: { externalId: { startsWith: "gmail:" } } });
  // Le modèle « Premier contact (liens Calendly + Shopify) » (migration) est testé à part : les tests ci-dessous gardent le modèle du jeu de test par défaut.
  await prisma.emailTemplate.updateMany({ where: { id: "tpl_premier_contact_liens" }, data: { createdAt: new Date("2000-01-01") } });
  const today9 = dayAt(0);
  const gco = await prisma.company.create({
    data: {
      name: "SmokeGmail Test",
      status: "TO_CALL",
      assignedToId: owner0.id,
      contacts: {
        create: [
          { name: "Léa Test", email: "lea@smokegmail.test", phone: "01 23 45 67 89", isPrimary: true, isDecisionMaker: true },
          { name: "Paul Test", email: "paul@smokegmail.test", email2: "paul2@smokegmail.test", phone: "01 23 45 67 90" },
        ],
      },
    },
    include: { contacts: true },
  });
  const lea = gco.contacts.find((c) => c.name === "Léa Test");
  const paul = gco.contacts.find((c) => c.name === "Paul Test");
  for (const type of ["EMAIL", "CALL", "LINKEDIN"]) {
    await prisma.calendarEntry.create({ data: { companyId: gco.id, contactId: lea.id, ownerId: owner0.id, type, date: today9, notes: type === "LINKEDIN" ? "Envoyer la demande de connexion LinkedIn" : null } });
  }
  const entriesOf = () => prisma.calendarEntry.findMany({ where: { companyId: gco.id }, orderBy: [{ createdAt: "asc" }] });

  // Onglet Mails : l'objet, le grand bouton « Envoyer mail » juste dessous, puis le message
  const mailEntry = (await entriesOf()).find((e) => e.type === "EMAIL");
  const mailTab = await get(`/prospecter?canal=EMAIL&focus=${mailEntry.id}`, admin);
  const posSubject = mailTab.html.indexOf("Objet :");
  const posButton = mailTab.html.indexOf("Envoyer mail", posSubject);
  const posBody = mailTab.html.indexOf("Bonjour", posButton);
  const posHistory = mailTab.html.indexOf("Historique", posSubject);
  check(posSubject !== -1 && posButton > posSubject && posBody > posButton, "onglet Mails : l'objet, puis le bouton « Envoyer mail », puis le message", `onglet Mails : ordre incorrect (${posSubject}/${posButton}/${posBody})`);
  check(posBody !== -1 && posHistory > posBody, "onglet Mails : le bloc du mail est à droite, au-dessus de l'historique", `onglet Mails : bloc après l'historique (${posBody}/${posHistory})`);

  // 0. Sans signature dans Gmail : le brouillon reste en HTML (sinon Gmail l'ouvre en « texte brut » et la signature insérée à la main perd son image et sa mise en forme)
  await control("signature", { html: "" });
  const d0 = await post("/api/mail/draft", { companyId: gco.id, contactId: lea.id });
  const draftsNoSig = await fetch(`${fakeUrl}/__control/drafts`).then((r) => r.json());
  const noSigHtml = draftsNoSig[0]?.decoded.html ?? "";
  check(d0.ok && d0.signature === false && /multipart\/alternative/.test(draftsNoSig[0]?.decoded.headers["content-type"] ?? "") && noSigHtml.includes("Bonjour Léa") && !noSigHtml.includes("gmail_signature") && draftsNoSig[0].decoded.body.trim().endsWith("Balthazar"), "sans signature Gmail : brouillon quand même en HTML (mise en forme), le nom du modèle reste", `sans signature : ${JSON.stringify(d0)} / ${JSON.stringify(noSigHtml)}`);
  check(/Aucune signature trouvée dans Gmail/.test(d0.signatureNote ?? ""), "sans signature Gmail : explication affichée (insérer la signature avec le stylo de Gmail)", `sans signature : note absente ${JSON.stringify(d0.signatureNote)}`);
  await control("reset");
  // Signature portée par une autre adresse que celle du compte connecté : elle est quand même reprise
  await control("signature", { default: true, alias: true });
  const dAlias = await post("/api/mail/draft", { companyId: gco.id, contactId: lea.id });
  const draftsAlias = await fetch(`${fakeUrl}/__control/drafts`).then((r) => r.json());
  check(dAlias.ok && dAlias.signature === true && (draftsAlias[0]?.decoded.html ?? "").includes("gmail_signature"), "signature : reprise même quand elle est sur une autre adresse du compte (alias)", `signature alias : ${JSON.stringify(dAlias)}`);
  await control("reset");
  // Gmail refuse de donner la signature (droits insuffisants) : le brouillon est créé quand même, avec l'explication
  await control("signature", { fail: true });
  const dFail = await post("/api/mail/draft", { companyId: gco.id, contactId: lea.id });
  check(dFail.ok && dFail.mode === "draft" && dFail.signature === false && /Signature Gmail non récupérée/.test(dFail.warning ?? ""), "signature illisible : brouillon créé quand même, avec l'explication", `signature illisible : ${JSON.stringify(dFail)}`);
  await control("reset");

  // Mail d'envoi de documentation (appel « Intéressé » sans démo) : le modèle de documentation du CRM, sans fil de discussion
  const dDocs = await post("/api/mail/draft", { companyId: gco.id, contactId: lea.id, templateId: "builtin:DOCS:EMAIL", thread: false });
  const draftsDocs = await fetch(`${fakeUrl}/__control/drafts`).then((r) => r.json());
  check(dDocs.ok && /^Documentation Parcel pour/.test(dDocs.subject ?? "") && dDocs.missing?.includes("[Lien documentation]") && (draftsDocs[0]?.decoded.body ?? "").includes("voici la documentation sur Parcel"), "appel « Intéressé » : mail d'envoi de documentation (modèle du CRM, [Lien documentation] à renseigner)", `documentation : ${JSON.stringify(dDocs)}`);
  await control("reset");

  // 1. Brouillon pré-rempli (rien n'est envoyé)
  const d1 = await post("/api/mail/draft", { companyId: gco.id, contactId: lea.id });
  check(d1.ok && d1.mode === "draft" && d1.to === "lea@smokegmail.test", `brouillon créé pour ${d1.to}`, `brouillon KO : ${JSON.stringify(d1)}`);
  const drafts1 = await fetch(`${fakeUrl}/__control/drafts`).then((r) => r.json());
  check(drafts1.length === 1 && drafts1[0].decoded.body.includes("Bonjour Léa"), "brouillon : destinataire, objet et prénom remplis", "brouillon : contenu incorrect");
  check(!drafts1[0]?.decoded.headers["in-reply-to"], "premier mail : pas de fil de discussion", "premier mail : fil inattendu");
  const sigHtml = drafts1[0]?.decoded.html ?? "";
  check(d1.signature === true && /multipart\/alternative/.test(drafts1[0].decoded.headers["content-type"] ?? ""), "brouillon en deux versions (texte + HTML) avec la signature Gmail", `brouillon sans signature : ${JSON.stringify(d1)}`);
  check(sigHtml.includes('<img src="https://ci3.googleusercontent.com/mail-sig/FAKE"') && sigHtml.includes("border-left:1px solid #333") && sigHtml.includes("Balthazar Barbry") && sigHtml.includes('class="gmail_signature"') && sigHtml.includes("Bonjour Léa"), "signature : image, mise en forme et texte conservés dans le brouillon", "signature : image ou mise en forme perdues");
  const plain1 = drafts1[0].decoded.body.replace(/\r\n/g, "\n");
  check(plain1.includes("[Lien Calendly]\n\n-- \nBalthazar Barbry") && !/Balthazar\s*\n\n-- /.test(plain1), "signature : la formule « [Signature] » du modèle est remplacée (pas de nom en double)", `signature : nom en double ? ${JSON.stringify(plain1.slice(-160))}`);
  check(d1.missing?.includes("[Lien Calendly]"), "marqueur non rempli signalé ([Lien Calendly])", `marqueurs manquants non signalés : ${JSON.stringify(d1.missing)}`);

  // 2. Envoi du brouillon détecté : tâche terminée + relance planifiée
  await control("send-draft", {});
  const s1 = await syncNow();
  check(s1.status === "ok" && s1.sent === 1, "mail envoyé détecté", `envoi non détecté : ${JSON.stringify(s1)}`);
  const e1 = await entriesOf();
  check(e1.some((e) => e.type === "EMAIL" && e.status === "DONE") && e1.some((e) => (e.type === "EMAIL" || e.type === "CALL") && e.status === "PLANNED" && e.cycleStage && e.date > today9), "tâche mail terminée + étape suivante du cycle planifiée", "tâche/étape suivante incorrectes après envoi");

  // 3. Le prospect répond : séquence arrêtée, tâche « Répondre »
  await control("messages", { labelIds: ["INBOX"], snippet: "Oui, intéressée, on en parle ?", headers: { From: '"Léa Test" <lea@smokegmail.test>', To: "balthazar@example.test", Subject: "Re: SmokeGmail Test × Parcel" } });
  await control("messages", { labelIds: ["INBOX"], snippet: "promo", headers: { From: "news@smokegmail.test", To: "balthazar@example.test", Subject: "Newsletter", "List-Unsubscribe": "<mailto:x@y.z>" } });
  await control("messages", { labelIds: ["INBOX"], snippet: "spam", headers: { From: "inconnu@nulle-part.test", To: "balthazar@example.test", Subject: "Hello" } });
  const s2 = await syncNow();
  check(s2.replies === 1, "réponse du prospect détectée (newsletter et inconnu ignorés)", `réponse non détectée : ${JSON.stringify(s2)}`);
  const e2 = await entriesOf();
  const replyTasks = e2.filter((e) => e.status === "PLANNED" && e.notes?.startsWith("Réponse reçue"));
  check(replyTasks.length === 1, "tâche « Répondre » créée", `tâche « Répondre » : ${replyTasks.length}`);
  check(e2.filter((e) => e.status === "PLANNED" && !e.notes?.startsWith("Réponse reçue")).length === 0, "séquence de relances arrêtée", "des relances sont restées actives");
  const s2b = await syncNow();
  check(s2b.changed === false, "synchronisation idempotente (rien de retraité)", `retraitement : ${JSON.stringify(s2b)}`);
  // Léa a répondu : elle reste le contact principal, et les relances de Paul sont mises en pause (« reprendre » sur la fiche).
  const [leaReplied, paulPaused] = await Promise.all([lea, paul].map((c) => prisma.contact.findUniqueOrThrow({ where: { id: c.id } })));
  check(
    leaReplied.isPrimary && !leaReplied.stoppedChannels.length && ["EMAIL", "CALL", "LINKEDIN", "WHATSAPP"].every((ch) => paulPaused.stoppedChannels.includes(ch)),
    "réponse : Léa contact principal, relances de Paul en pause",
    `pause : ${leaReplied.isPrimary}/${leaReplied.stoppedChannels}/${paulPaused.stoppedChannels}`
  );
  const cockpit = await get("/prospecter?canal=EMAIL", admin);
  check(cockpit.html.includes("Réponse reçue"), "cockpit : réponse en tête avec son badge", "cockpit : badge « Réponse reçue » absent");
  check(cockpit.html.includes("J&#x27;ai répondu") || cockpit.html.includes("J'ai répondu"), "cockpit : résultats propres à une réponse", "cockpit : résultats de réponse absents");

  // 4. Un collègue du contact répond aussi : noté, mais une seule tâche « Répondre »
  await control("messages", { labelIds: ["INBOX"], snippet: "Je suis son collègue", headers: { From: "collegue@smokegmail.test", To: "balthazar@example.test", Subject: "Re: SmokeGmail Test × Parcel" } });
  const s3 = await syncNow();
  const e3 = await entriesOf();
  check(s3.replies === 1 && e3.filter((e) => e.status === "PLANNED" && e.notes?.startsWith("Réponse reçue")).length === 1, "réponse d'un collègue (même domaine) notée, une seule tâche ouverte", `collègue : ${JSON.stringify(s3)}`);
  const colleague = await prisma.contact.findFirst({ where: { companyId: gco.id, email: "collegue@smokegmail.test" } });
  const leaPaused = await prisma.contact.findUniqueOrThrow({ where: { id: lea.id } });
  const takeOvers = await prisma.interaction.count({ where: { companyId: gco.id, subject: "Contact principal" } });
  check(
    colleague?.isPrimary && !leaPaused.isPrimary && leaPaused.stoppedChannels.includes("EMAIL") && takeOvers === 2,
    "réponse d'un collègue : ajouté aux contacts, devient le contact principal, relances de Léa en pause (noté dans l'historique)",
    `collègue : ${JSON.stringify(colleague)} / ${leaPaused.isPrimary}/${leaPaused.stoppedChannels} / notes=${takeOvers}`
  );
  // « Reprendre » sur la fiche : Léa et Paul sont de nouveau prospectables (la suite du test les relance).
  await prisma.contact.updateMany({ where: { id: { in: [lea.id, paul.id] } }, data: { stoppedChannels: [] } });

  // 5. Brouillon de réponse dans le fil du prospect, puis envoi détecté → « J'ai répondu »
  const d2 = await post("/api/mail/draft", { companyId: gco.id, contactId: lea.id, reply: true });
  const drafts2 = await fetch(`${fakeUrl}/__control/drafts`).then((r) => r.json());
  const replyDraft = drafts2[drafts2.length - 1];
  check(d2.ok && d2.threaded && replyDraft?.decoded.headers["in-reply-to"] && /^Re:/.test(replyDraft.decoded.headers.subject), "brouillon de réponse dans le fil de discussion", `brouillon de réponse : ${JSON.stringify(d2)}`);
  check(!replyDraft.decoded.body.includes("Je me permets"), "réponse : pas de modèle de relance", "réponse : modèle de relance inséré");
  await control("send-draft", { draftId: replyDraft.id });
  const s4 = await syncNow();
  const e4 = await entriesOf();
  check(s4.sent === 1 && e4.some((e) => e.status === "PLANNED" && e.notes?.startsWith("Relance : pas de nouvelle")), "envoi de la réponse détecté : relance dans 3 jours", `réponse envoyée : ${JSON.stringify(s4)}`);
  check(!e4.some((e) => e.status === "PLANNED" && e.notes?.startsWith("Réponse reçue")), "tâche « Répondre » terminée", "tâche « Répondre » toujours ouverte");

  // 6. Mails rejetés : 2e adresse, puis contact arrêté
  await control("messages", { labelIds: ["INBOX"], snippet: "Delivery has failed to paul@smokegmail.test", headers: { From: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", To: "balthazar@example.test", Subject: "Delivery Status Notification (Failure)", "X-Failed-Recipients": "paul@smokegmail.test" } });
  const s5 = await syncNow();
  const paul1 = await prisma.contact.findUniqueOrThrow({ where: { id: paul.id } });
  check(s5.bounces === 1 && paul1.email === "paul2@smokegmail.test" && paul1.email2 === null, "mail rejeté : 2e adresse utilisée", `rejet 1 : ${JSON.stringify(s5)} ${paul1.email}/${paul1.email2}`);
  await control("messages", { labelIds: ["INBOX"], snippet: "failed", headers: { From: "postmaster@smokegmail.test", To: "balthazar@example.test", Subject: "Undeliverable: hello", "X-Failed-Recipients": "paul2@smokegmail.test" } });
  const s6 = await syncNow();
  const paul2 = await prisma.contact.findUniqueOrThrow({ where: { id: paul.id } });
  check(s6.bounces === 1 && !paul2.email && !paul2.email2 && !paul2.stoppedChannels.includes("EMAIL"), "2e rejet : adresse retirée de la fiche, mails annulés pour ce contact", `rejet 2 : ${JSON.stringify(s6)} ${paul2.email}/${paul2.email2}/${paul2.stoppedChannels}`);

  // 7. Réponse automatique : notée, ne crée aucune tâche
  const before = await prisma.calendarEntry.count({ where: { companyId: gco.id } });
  await control("messages", { labelIds: ["INBOX"], snippet: "Je suis absent jusqu'au 12", headers: { From: "lea@smokegmail.test", To: "balthazar@example.test", Subject: "Réponse automatique : absente", "Auto-Submitted": "auto-replied" } });
  const s7 = await syncNow();
  check(s7.auto === 1 && s7.replies === 0 && (await prisma.calendarEntry.count({ where: { companyId: gco.id } })) === before, "réponse automatique : notée sans arrêter la séquence", `auto : ${JSON.stringify(s7)}`);

  // 7a. Call de démo accepté (Google Agenda, puis Outlook) : noté sur la démo prévue et dans l'historique, jamais un mail « à répondre »
  const demoAt = new Date(Date.now() + 2 * 86400_000);
  demoAt.setHours(10, 0, 0, 0);
  const demo = await prisma.calendarEntry.create({ data: { companyId: gco.id, contactId: lea.id, type: "DEMO", date: demoAt, durationMin: 45 } });
  await control("messages", {
    labelIds: ["INBOX"],
    snippet: "Léa a accepté cette invitation.",
    headers: { From: "Léa <lea@smokegmail.test>", Sender: "Google Agenda <calendar-notification@google.com>", To: "balthazar@example.test", Subject: "Invitation acceptée : Démo Parcel @ lun. 27 oct. 2026 10:00 - 10:45 (CET) (balthazar@example.test)" },
  });
  await control("messages", { labelIds: ["INBOX"], snippet: "", headers: { From: "lea@smokegmail.test", To: "balthazar@example.test", Subject: "Accepted: Démo Parcel", "Content-Type": "multipart/alternative; boundary=x; method=REPLY" } });
  const s7a = await syncNow();
  const agendaNotes = await prisma.interaction.count({ where: { companyId: gco.id, subject: "Agenda", content: { startsWith: "Démo du", contains: "invitation acceptée" } } });
  const demoAfter = await prisma.calendarEntry.findUniqueOrThrow({ where: { id: demo.id } });
  check(
    s7a.calendar === 2 && s7a.replies === 0 && agendaNotes === 2 && demoAfter.answer === "accepted" && (await prisma.calendarEntry.count({ where: { companyId: gco.id } })) === before + 1,
    "invitation de démo acceptée : notée sur la démo (✓ acceptée) et dans l'historique, aucune tâche « Répondre »",
    `agenda : ${JSON.stringify(s7a)} notes=${agendaNotes} answer=${demoAfter.answer}`
  );
  const demoFiche = await get(`/companies/${gco.id}`, admin);
  check(demoFiche.html.includes("✓ acceptée"), "fiche : la démo affiche « ✓ acceptée »", "fiche : réponse à l'invitation absente");

  // 7a bis. Rendez-vous accepté par mail (lu par l'IA) : la démo prévue d'un prospect est acceptée (pas de « Répondre ») ;
  // un client fixe un point d'avancement : il entre dans l'agenda à l'heure dite.
  await control("messages", { labelIds: ["INBOX"], snippet: "Ok pour la démo, à bientôt", headers: { From: "lea@smokegmail.test", To: "balthazar@example.test", Subject: "Re: Démo Parcel" } });
  const callAt = new Date(Date.now() + 3 * 86400_000);
  callAt.setHours(10, 30, 0, 0);
  const ymdhm = `${callAt.getFullYear()}-${String(callAt.getMonth() + 1).padStart(2, "0")}-${String(callAt.getDate()).padStart(2, "0")}T10:30`;
  const client = await prisma.company.create({
    data: { name: "SmokeGmail Client", status: "PILOT_1", assignedToId: owner0.id, contacts: { create: [{ name: "Hugo Client", email: "hugo@smokegmail-client.test", isPrimary: true }] } },
  });
  await control("messages", { labelIds: ["INBOX"], snippet: `Ok pour le point d'avancement le ${ymdhm}`, headers: { From: "hugo@smokegmail-client.test", To: "balthazar@example.test", Subject: "Re: Point pilote" } });
  const s7m = await syncNow();
  const progress = await prisma.calendarEntry.findFirst({ where: { companyId: client.id, title: "Call d'avancement" } });
  check(
    s7m.replies === 2 && progress?.date.getTime() === callAt.getTime() && progress.answer === "accepted" && !(await prisma.calendarEntry.count({ where: { companyId: { in: [gco.id, client.id] }, notes: { startsWith: "Réponse reçue" }, status: "PLANNED" } })),
    "réponse « ok pour… » : démo du prospect acceptée sans tâche « Répondre », call d'avancement du client posé dans l'agenda",
    `rendez-vous : ${JSON.stringify([s7m, progress?.date, progress?.answer])}`
  );
  await prisma.company.delete({ where: { id: client.id } });

  // 7b. Mail rejeté archivé (hors boîte de réception) : la synchro ne le voit pas, la recherche des adresses invalides le trouve
  await control("messages", { labelIds: ["CATEGORY_UPDATES"], snippet: "Your message to lea@smokegmail.test couldn't be delivered.", headers: { From: "Microsoft Outlook <postmaster@outlook.com>", To: "balthazar@example.test", Subject: "Undeliverable: Parcel" } });
  const s7b = await syncNow();
  const scan = (await post("/api/test/action", { action: "scanBounces" })).result;
  const scan2 = (await post("/api/test/action", { action: "scanBounces" })).result;
  const leaAfter = await prisma.contact.findUniqueOrThrow({ where: { id: lea.id } });
  check(s7b.bounces === 0 && scan?.ok && scan.found === 1 && !leaAfter.email && scan2?.found === 0, "boîte relue : mail rejeté archivé détecté une seule fois, adresse retirée de la fiche", `scan : ${JSON.stringify([s7b.bounces, scan, scan2?.found, leaAfter.email])}`);

  // L'adresse de Léa a été retirée par le mail rejeté : une nouvelle adresse est saisie avant de tester le brouillon de secours.
  await prisma.contact.update({ where: { id: lea.id }, data: { email: "lea.nouvelle@smokegmail.test" } });
  // 8. Ancienne connexion (sans droits Gmail) : invitation à reconnecter, aucun plantage
  await prisma.googleAccount.update({ where: { id: account.id }, data: { scope: "https://www.googleapis.com/auth/userinfo.email" } });
  const s8 = await post("/api/mail/sync", { force: true });
  const d3 = await post("/api/mail/draft", { companyId: gco.id, contactId: lea.id });
  check(s8.status === "reconnect" && d3.ok && d3.mode === "compose", "connexion sans droits Gmail : reconnexion demandée, fenêtre pré-remplie en secours", `sans droits : ${JSON.stringify([s8.status, d3.mode])}`);
  await prisma.googleAccount.update({ where: { id: account.id }, data: { scope: account.scope } });

  // 9. Rédaction assistée par l'IA (faux Claude) : mail personnalisé à relire, puis brouillon Gmail avec ce texte exact
  await control("reset");
  const aiCo = await prisma.company.create({
    data: { name: "SmokeGmail Atelier IA", sector: "Mode", cms: "SHOPIFY", status: "TO_CONTACT", relevance: "VERY", contacts: { create: [{ name: "Inès Atelier", role: "Fondatrice", email: "ines@smokegmail.test", isPrimary: true, isDecisionMaker: true }] } },
    include: { contacts: true },
  });
  const ai1 = await post("/api/mail/ai", { companyId: aiCo.id });
  const aiReqs = await fetch(`${fakeUrl}/__control/ai`, { method: "POST" }).then((r) => r.json());
  check(ai1.ok && ai1.kind === "first" && ai1.subject.includes("SmokeGmail Atelier IA") && ai1.to === "ines@smokegmail.test", "IA : premier mail proposé pour le bon contact", JSON.stringify(ai1).slice(0, 200));
  check(aiReqs.length === 1 && aiReqs[0].prompt.includes("Fondatrice") && aiReqs[0].prompt.includes("Shopify") && /vouvoiement/.test(aiReqs[0].system) && aiReqs[0].model, "IA : la fiche (poste, CMS) et les consignes de ton sont transmises", JSON.stringify(aiReqs[0] ?? {}).slice(0, 200));
  const ai2 = await post("/api/mail/ai", { companyId: aiCo.id, instructions: "Plus court" });
  check(ai2.ok && ai2.body.includes("Plus court"), "IA : régénération avec une consigne", JSON.stringify(ai2).slice(0, 160));
  const edited = `${ai1.body}\n\nPS : texte relu et modifié à la main.`;
  const aiDraft = await post("/api/mail/draft", { companyId: aiCo.id, contactId: aiCo.contacts[0].id, custom: { subject: "Objet corrigé à la main", body: edited } });
  const aiDrafts = await fetch(`${fakeUrl}/__control/drafts`, { method: "POST" }).then((r) => r.json());
  const aiRaw = aiDrafts.at(-1)?.decoded?.body ?? "";
  check(aiDraft.ok && aiDraft.mode === "draft" && aiDraft.subject === "Objet corrigé à la main" && aiRaw.includes("texte relu et modifié"), "IA : le brouillon Gmail reprend le texte relu (objet et message modifiés)", JSON.stringify(aiDraft).slice(0, 200));
  const noMail = await prisma.company.create({ data: { name: "SmokeGmail Sans Email", contacts: { create: [{ name: "Pas Demail", phone: "01 02 03 04 05" }] } } });
  const ai3 = await post("/api/mail/ai", { companyId: noMail.id });
  check(!ai3.ok && /email/i.test(ai3.error), "IA : sans email, message clair (pas d'appel à l'IA)");
  // 10. Suivi des ouvertures : image invisible dans le brouillon, comptée seulement une fois le mail envoyé
  const trackHtml = aiDrafts.at(-1)?.decoded?.html ?? "";
  const trackToken = trackHtml.match(/\/api\/t\/([0-9a-f]{24})\.gif/)?.[1];
  check(!!trackToken, "suivi : image invisible ajoutée au brouillon", trackHtml.slice(-300));
  const pixel = () => fetch(`${BASE}/api/t/${trackToken}.gif`).then(async (r) => ({ status: r.status, type: r.headers.get("content-type"), size: (await r.arrayBuffer()).byteLength }));
  const opensOf = () => prisma.interaction.count({ where: { companyId: aiCo.id, subject: "Mail ouvert" } });
  const p0 = await pixel();
  check(p0.status === 200 && p0.type === "image/gif" && p0.size > 0 && (await opensOf()) === 0, "suivi : brouillon relu avant l'envoi, pas d'ouverture comptée (image servie sans connexion)");
  // Le faux Gmail renumérote ses messages après chaque remise à zéro : on oublie les messages déjà vus pour que celui-ci soit traité.
  await prisma.interaction.deleteMany({ where: { externalId: { startsWith: "gmail:" } } });
  const sentDraft = await control("send-draft", {});
  const trackSync = await syncNow();
  const tracker = JSON.parse((await prisma.setting.findUnique({ where: { key: `mailTrack:${trackToken}` } })).value);
  check(!!tracker.sentAt, "suivi : envoi détecté dans Gmail", JSON.stringify({ tracker, trackSync, sentDraft }).slice(0, 900));
  await pixel();
  check((await opensOf()) === 0, "suivi : vu juste après l'envoi (dossier « Envoyés ») : pas compté");
  await prisma.setting.update({ where: { key: `mailTrack:${trackToken}` }, data: { value: JSON.stringify({ ...tracker, sentAt: new Date(Date.now() - 5 * 60_000).toISOString() }) } });
  await pixel();
  const notif = await fetch(`${BASE}/api/notifications`, { headers: { cookie: admin } }).then((r) => r.json());
  check((await opensOf()) === 1 && !notif.some((n) => n.title.includes("ouvrir ton mail")), "suivi : ouverture notée sur la fiche, sans notification", JSON.stringify(notif.map((n) => n.title)));
  await pixel();
  check((await opensOf()) === 1, "suivi : rechargements rapprochés comptés une seule fois");
  const tOff = await fetch(`${BASE}/api/test/action`, { method: "POST", headers: { cookie: admin, "content-type": "application/json" }, body: JSON.stringify({ action: "setMyMailTracking", args: [false] }) }).then((r) => r.json());
  await control("reset");
  await post("/api/mail/draft", { companyId: aiCo.id, contactId: aiCo.contacts[0].id, custom: { subject: "Sans suivi", body: "Bonjour" } });
  const offDrafts = await fetch(`${fakeUrl}/__control/drafts`, { method: "POST" }).then((r) => r.json());
  check(tOff.ok && !(offDrafts.at(-1)?.decoded?.html ?? "").includes("/api/t/"), "suivi désactivé (Gestion) : pas d'image dans le brouillon");
  await fetch(`${BASE}/api/test/action`, { method: "POST", headers: { cookie: admin, "content-type": "application/json" }, body: JSON.stringify({ action: "setMyMailTracking", args: [true] }) });
  await prisma.setting.deleteMany({ where: { OR: [{ key: { startsWith: "mailTrack" } }, { key: { startsWith: "mailOpenEv:" } }] } });

  const cockpitAi = await get(`/prospecter?canal=EMAIL&who=all`, admin);
  check(cockpitAi.status === 200, "Prospecter (mails) s'affiche avec le bouton IA");

  // Synchro Gmail côté serveur (tâche planifiée, sans onglet ouvert) + réponses classées par l'IA.
  console.log("Gmail traité par le serveur, réponses lues par l'IA, brief");
  const job = (action, ...args) =>
    fetch(`${BASE}/api/test/action`, { method: "POST", headers: { cookie: admin, "content-type": "application/json" }, body: JSON.stringify({ action, args }) }).then((r) => r.json());
  await control("reset");
  await prisma.interaction.deleteMany({ where: { externalId: { startsWith: "gmail:" } } });
  const aiCo2 = await prisma.company.create({
    data: {
      name: "SmokeGmail IA",
      status: "TO_CALL",
      assignedToId: owner0.id,
      contacts: { create: [{ name: "Max Absent", email: "max@smokeia.test", isPrimary: true }, { name: "Nina Stop", email: "nina@smokeia.test" }] },
    },
    include: { contacts: true },
  });
  const [maxC, ninaC] = [aiCo2.contacts.find((c) => c.name === "Max Absent"), aiCo2.contacts.find((c) => c.name === "Nina Stop")];
  const maxTask = await prisma.calendarEntry.create({ data: { companyId: aiCo2.id, contactId: maxC.id, ownerId: owner0.id, type: "CALL", date: dayAt(1) } });
  await control("messages", { labelIds: ["INBOX"], snippet: "Bonjour, je suis absent jusqu'au 2026-11-16, je reviens vers vous.", headers: { From: '"Max Absent" <max@smokeia.test>', To: "balthazar@example.test", Subject: "Re: SmokeGmail IA × Parcel" } });
  await control("messages", { labelIds: ["INBOX"], snippet: "Merci de ne plus me contacter.", headers: { From: '"Nina Stop" <nina@smokeia.test>', To: "balthazar@example.test", Subject: "Re: SmokeGmail IA × Parcel" } });
  await prisma.googleAccount.update({ where: { id: account.id }, data: { mailSyncedAt: new Date(Date.now() - 10 * 60_000), mailSyncStartedAt: null } });
  const served = await job("syncAllMailboxes");
  check(served.ok && served.result?.[owner0.name]?.replies === 2, "synchro Gmail lancée par le serveur (sans session) : les réponses sont traitées", JSON.stringify(served).slice(0, 400));
  const maxAfter = await prisma.calendarEntry.findUnique({ where: { id: maxTask.id } });
  check(maxAfter.status === "PLANNED" && maxAfter.date.toISOString().slice(0, 10) >= "2026-11-16", "IA : absent jusqu'au 16/11 → sa tâche passe à son retour, la séquence continue", JSON.stringify(maxAfter));
  const ninaAfter = await prisma.contact.findUnique({ where: { id: ninaC.id } });
  check(["EMAIL", "CALL", "LINKEDIN"].every((ch) => ninaAfter.stoppedChannels.includes(ch)), "IA : « ne plus me contacter » → tous les canaux arrêtés pour cette personne");
  const aiCalls = await fetch(`${fakeUrl}/__control/ai`).then((r) => r.json());
  const classify = aiCalls.find((c) => /Classe la réponse/.test(c.system ?? ""));
  check(classify?.model === "claude-opus-5-5" && classify.output_config?.format?.type === "json_schema" && classify.fallbacks === "default", "IA : réponse JSON imposée (sorties structurées), modèle de secours activé", JSON.stringify(classify).slice(0, 300));
  const brief = await job("generateCompanyBrief", aiCo2.id);
  check(brief.ok && brief.result.includes("SmokeGmail IA"), "brief IA de la fiche", JSON.stringify(brief).slice(0, 200));
  check(!(await get(`/companies/${aiCo2.id}`, admin)).html.includes("Brief IA"), "fiche entreprise : plus de bouton « Brief IA »", "fiche entreprise : bouton « Brief IA » encore affiché");

  // Envoi direct depuis le CRM : aperçu du modèle (liens Calendly et Shopify déjà dedans), envoi par Gmail, mail noté et relance planifiée.
  console.log("Envoi direct depuis le CRM (modèle avec liens)");
  await control("reset");
  await prisma.interaction.deleteMany({ where: { externalId: { startsWith: "gmail:" } } });
  const sendCo = await prisma.company.create({
    data: { name: "SmokeGmail Envoi", status: "TO_CONTACT", assignedToId: owner0.id, contacts: { create: [{ name: "Inès Envoi", email: "ines@smokeenvoi.test", isPrimary: true, isDecisionMaker: true }] } },
    include: { contacts: true },
  });
  const ines = sendCo.contacts[0];
  const sendTask = await prisma.calendarEntry.create({ data: { companyId: sendCo.id, contactId: ines.id, ownerId: owner0.id, type: "EMAIL", date: today9 } });
  const pv = await post("/api/mail/preview", { companyId: sendCo.id, contactId: ines.id, templateId: "tpl_premier_contact_liens" });
  check(
    pv.ok && pv.canSend && pv.subject === "SmokeGmail Envoi × Parcel" && pv.missing.length === 0 &&
      pv.body.includes("[Un échange de 10 minutes pour voir si le produit s'adapterait à SmokeGmail Envoi](https://calendly.com/vianney-parcel-ia/30min?month=2026-10&date=2026-10-15)") &&
      pv.body.includes("(https://apps.shopify.com/parcel?locale=fr)") && pv.body.startsWith("Bonjour Inès,"),
    "aperçu : modèle rempli, liens Calendly et Shopify déjà dedans, rien à compléter",
    JSON.stringify(pv).slice(0, 600)
  );
  const sent = await job("sendMailFromCrm", { companyId: sendCo.id, contactId: ines.id, templateId: "tpl_premier_contact_liens", subject: pv.subject, body: pv.body });
  const outbox = await fetch(`${fakeUrl}/__control/sent`).then((r) => r.json());
  const html = outbox[0]?.decoded.html ?? "";
  const text = (outbox[0]?.decoded.body ?? "").replace(/\r\n/g, "\n");
  check(sent.ok && sent.result?.ok && outbox.length === 1 && outbox[0].decoded.headers.to === "ines@smokeenvoi.test", "envoi direct : le mail part depuis le Gmail de l'utilisateur", JSON.stringify(sent).slice(0, 300));
  check(
    html.includes('<a href="https://calendly.com/vianney-parcel-ia/30min?month=2026-10&amp;date=2026-10-15">Un échange de 10 minutes pour voir si le produit s&#39;adapterait à SmokeGmail Envoi</a>') ||
      html.includes('<a href="https://calendly.com/vianney-parcel-ia/30min?month=2026-10&amp;date=2026-10-15">Un échange de 10 minutes pour voir si le produit s\'adapterait à SmokeGmail Envoi</a>'),
    "envoi direct : lien Calendly cliquable sur la phrase",
    html.slice(0, 900)
  );
  check(html.includes('<a href="https://apps.shopify.com/parcel?locale=fr">tester rapidement et gratuitement l’application sur un thème de test, sans engagement</a>') && html.includes("gmail_signature"), "envoi direct : lien Shopify cliquable sur la phrase, signature Gmail ajoutée");
  check(text.includes("sans engagement : https://apps.shopify.com/parcel?locale=fr ") && !text.includes("]("), "envoi direct : version texte lisible (« texte : adresse », adresse détachée)", text.slice(0, 600));
  // Sans Gmail (droits de brouillon absents) : la fenêtre de rédaction pré-remplie reçoit des liens utilisables, jamais « [texte](adresse) ».
  const scopeBefore = (await prisma.googleAccount.findUnique({ where: { id: account.id } })).scope;
  await prisma.googleAccount.update({ where: { id: account.id }, data: { scope: "https://www.googleapis.com/auth/userinfo.email" } });
  const composeOnly = await post("/api/mail/draft", { companyId: sendCo.id, contactId: ines.id, templateId: "tpl_premier_contact_liens" });
  await prisma.googleAccount.update({ where: { id: account.id }, data: { scope: scopeBefore } });
  const composeBody = composeOnly.url ? new URL(composeOnly.url).searchParams.get("body") ?? "" : "";
  check(
    composeOnly.mode === "compose" && composeBody.includes("sans engagement : https://apps.shopify.com/parcel?locale=fr ") && composeBody.includes("SmokeGmail Envoi : https://calendly.com/vianney-parcel-ia/30min?month=2026-10&date=2026-10-15 ") && !composeBody.includes("]("),
    "fenêtre de rédaction Gmail (sans brouillon) : liens détachés et cliquables, pas de « [texte](adresse) »",
    composeBody.slice(0, 700)
  );
  const taskAfter = await prisma.calendarEntry.findUnique({ where: { id: sendTask.id } });
  const relance = await prisma.calendarEntry.findFirst({ where: { companyId: sendCo.id, status: "PLANNED", type: { in: ["EMAIL", "FOLLOW_UP"] }, date: { gt: today9 } } });
  const noted = await prisma.interaction.findFirst({ where: { companyId: sendCo.id, externalId: `gmail:${outbox[0]?.id}` } });
  check(taskAfter.status === "DONE" && !!relance && !!noted, "envoi direct : tâche mail terminée, relance planifiée, mail noté dans l'historique", JSON.stringify([taskAfter.status, !!relance, !!noted]));
  await prisma.googleAccount.update({ where: { id: account.id }, data: { mailSyncedAt: new Date(Date.now() - 10 * 60_000), mailSyncStartedAt: null } });
  const again = await job("syncAllMailboxes");
  check(again.ok && !(again.result?.[owner0.name]?.sent > 0), "envoi direct : la synchro Gmail ne le compte pas une seconde fois", JSON.stringify(again).slice(0, 300));
  const blocked = await job("sendMailFromCrm", { companyId: sendCo.id, contactId: ines.id, subject: "Test", body: "Bonjour [Truc inconnu]," });
  check(blocked.ok && blocked.result?.ok === false && /À compléter/.test(blocked.result.error) && (await fetch(`${fakeUrl}/__control/sent`).then((r) => r.json())).length === 1, "envoi refusé tant qu'un [marqueur] n'est pas rempli", JSON.stringify(blocked));
  // Gras et italique écrits dans la fenêtre d'envoi : mis en forme dans le mail, retirés de la version texte.
  // Relance (un mail déjà envoyé) : l'objet choisi dans la fenêtre est celui qui part, dans le fil ou en nouveau mail.
  const pv2 = await post("/api/mail/preview", { companyId: sendCo.id, contactId: ines.id, templateId: "tpl_premier_contact_liens" });
  check(pv2.ok && pv2.threaded && pv2.subject === "Re: SmokeGmail Envoi × Parcel" && pv2.templateSubject === "SmokeGmail Envoi × Parcel", "relance : objet « Re: … » proposé dans le fil, objet du modèle disponible pour un nouveau mail", JSON.stringify(pv2).slice(0, 300));
  const fmt = await job("sendMailFromCrm", { companyId: sendCo.id, contactId: ines.id, thread: false, subject: pv2.templateSubject, body: "Bonjour Inès,\n\nUn **essai gratuit** et *sans engagement* : [le lien](https://apps.shopify.com/parcel?locale=fr)." });
  const out2 = (await fetch(`${fakeUrl}/__control/sent`).then((r) => r.json())).at(-1);
  check(fmt.ok && fmt.result?.ok && out2.decoded.html.includes("<b>essai gratuit</b>") && out2.decoded.html.includes("<i>sans engagement</i>") && !out2.decoded.body.includes("**") && out2.decoded.body.includes("Un essai gratuit et sans engagement"), "gras et italique : mis en forme dans le mail, version texte propre", JSON.stringify(out2?.decoded).slice(0, 500));
  check(out2.decoded.headers.subject === "SmokeGmail Envoi × Parcel" && !out2.decoded.headers["in-reply-to"], "nouveau mail (hors du fil) : l'objet du modèle part tel quel", JSON.stringify(out2.decoded.headers));
  await job("sendMailFromCrm", { companyId: sendCo.id, contactId: ines.id, thread: true, subject: "Mon objet à moi", body: "Bonjour Inès,\n\nPetite relance." });
  const out3 = (await fetch(`${fakeUrl}/__control/sent`).then((r) => r.json())).at(-1);
  check(out3.decoded.headers.subject === "Mon objet à moi", "objet modifié dans la fenêtre d'envoi : jamais remplacé, même dans le fil", JSON.stringify(out3.decoded.headers));
  // Signature du CRM avec image (intégrée au mail) et PDF joint ; modèle favori proposé par défaut.
  console.log("Signature avec image, PDF joint, modèle favori");
  const upload = async (kind, name, type, bytes) => {
    const fd = new FormData();
    fd.set("kind", kind);
    fd.set("file", new Blob([bytes], { type }), name);
    return fetch(`${BASE}/api/mail/assets`, { method: "POST", headers: { cookie: admin }, body: fd }).then((r) => r.json());
  };
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const pdfBytes = (size) => Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(Math.max(0, size - 9), 0x41)]);
  // Document lourd : dépôt direct dans le stockage (adresse signée), puis vérification par le CRM.
  const bigUpload = async (name, bytes) => {
    const start = await post("/api/mail/assets/upload", { step: "start", filename: name, size: bytes.length });
    if (!start.ok) return start;
    const put = await fetch(start.uploadUrl, { method: "PUT", headers: { "content-type": start.contentType }, body: bytes });
    if (!put.ok) return { ok: false, error: `PUT ${put.status}` };
    return post("/api/mail/assets/upload", { step: "done", path: start.path, filename: name });
  };
  for (const d of await prisma.mailAsset.findMany({ where: { userId: owner0.id } })) await job("removeMyMailFile", d.id);
  const upImg = await upload("SIGNATURE_IMAGE", "logo.png", "image/png", png);
  const small = await upload("PDF", "Plaquette Parcel.pdf", "application/pdf", pdfBytes(2000));
  const big = await bigUpload("Présentation complète.pdf", pdfBytes(6_000_000));
  const tooBig = await post("/api/mail/assets/upload", { step: "start", filename: "Enorme.pdf", size: 25_000_000 });
  const fakePdf = await bigUpload("faux.pdf", Buffer.from("pas un pdf du tout"));
  check(upImg.ok && small.ok && big.ok && big.size === 6_000_000, "documents : petit PDF et PDF de 6 Mo (déposé directement dans le stockage) enregistrés", JSON.stringify([upImg, small, big]).slice(0, 300));
  check(!tooBig.ok && /20 Mo/.test(tooBig.error) && !fakePdf.ok, "documents : plus de 20 Mo refusé, faux PDF refusé et retiré du stockage", JSON.stringify([tooBig, fakePdf]));
  // Signature comme celle de Gmail : logo à gauche, trait, texte à droite, nom en grand.
  await job("saveMySignature", { text: "Balthazar Barbry\n**Co-fondateur**\n3 rue Lulli, 75002 Paris\n[LinkedIn](https://www.linkedin.com/in/balthazar)\n[Parcel.com](https://parcel.com)", imageWidth: 110, enabled: true, layout: "side", bigName: true });
  const newDocs = await prisma.mailAsset.findMany({ where: { id: { in: [small.id, big.id] } } });
  check(newDocs.length === 2 && newDocs.every((d) => d.autoAttach), "documents : joints d'office à chaque mail dès leur ajout", JSON.stringify(newDocs.map((d) => [d.filename, d.autoAttach])));
  await job("setMyDocumentAuto", big.id, false);
  // Un coéquipier sans document à lui : la plaquette de l'équipe (jointe d'office) lui est proposée, cochée.
  const pvTeam = await fetch(`${BASE}/api/mail/preview`, { method: "POST", headers: { cookie: restricted, "content-type": "application/json" }, body: JSON.stringify({ companyId: sendCo.id, contactId: ines.id, thread: false }) }).then((r) => r.json());
  check(pvTeam.ok && pvTeam.attachments?.length === 1 && pvTeam.attachments[0].filename === "Plaquette Parcel.pdf" && pvTeam.attachments[0].auto, "coéquipier sans document : la plaquette de l'équipe jointe d'office", JSON.stringify(pvTeam).slice(0, 300));
  await control("reset");
  // Le faux Gmail repart de ses premiers numéros de message après une remise à zéro : on oublie les mails déjà notés.
  await prisma.interaction.deleteMany({ where: { externalId: { startsWith: "gmail:" } } });
  const pv3 = await post("/api/mail/preview", { companyId: sendCo.id, contactId: ines.id, thread: false });
  const autoIds = pv3.attachments?.filter((a) => a.auto).map((a) => a.id) ?? [];
  check(pv3.ok && pv3.signatureSource === "crm" && pv3.signaturePreview?.includes(`/api/mail/assets/${upImg.id}`) && pv3.attachments?.length === 2 && autoIds.length === 1 && autoIds[0] === small.id, "fenêtre d'envoi : signature du CRM, deux documents, le petit coché d'office", JSON.stringify(pv3).slice(0, 500));
  check(pv3.from?.includes("Balthazar") && pv3.senderName === "Balthazar", "aperçu du mail : expéditeur affiché", JSON.stringify([pv3.from, pv3.senderName]));
  await job("saveMySignature", { text: "Balthazar Barbry\n**Co-fondateur**\n3 rue Lulli, 75002 Paris\n[LinkedIn](https://www.linkedin.com/in/balthazar)\n[Parcel.com](https://parcel.com)", imageWidth: 110, enabled: false, layout: "side", bigName: true });
  const pvOff = await post("/api/mail/preview", { companyId: sendCo.id, contactId: ines.id, thread: false });
  check(pvOff.ok && pvOff.signatureSource === "crm", "signature enregistrée : ajoutée à tous les mails (l'ancienne case « utiliser » ne compte plus)", JSON.stringify(pvOff.signatureSource));
  await job("sendMailFromCrm", { companyId: sendCo.id, contactId: ines.id, thread: false, subject: "Avec signature", body: "Bonjour Inès,\n\nVoici notre plaquette." });
  const out4 = (await fetch(`${fakeUrl}/__control/sent`).then((r) => r.json())).at(-1);
  const files4 = out4?.decoded.files ?? [];
  const h4 = out4?.decoded.html ?? "";
  check(
    h4.includes('src="cid:parcel-signature-logo"') && h4.includes("border-left:1px solid #333") && /font-size:18px;font-weight:bold[^>]*>Balthazar Barbry/.test(h4) &&
      h4.includes("<b>Co-fondateur</b>") && h4.includes('<a href="https://parcel.com">Parcel.com</a>') &&
      files4.some((f) => f.disposition === "inline" && f.cid === "parcel-signature-logo" && f.type === "image/png"),
    "signature : logo intégré à gauche, trait, nom en grand, texte et liens à droite",
    h4.slice(-900)
  );
  check(files4.filter((f) => f.disposition === "attachment").length === 1 && files4.some((f) => f.filename === "Plaquette Parcel.pdf"), "document coché d'office joint (et seulement lui)", JSON.stringify(files4));
  check(out4?.decoded.body.replace(/\r\n/g, "\n").includes("-- \nBalthazar Barbry\nCo-fondateur\n3 rue Lulli, 75002 Paris"), "version texte : signature lisible", JSON.stringify(out4?.decoded.body.slice(-220)));
  const bigSend = await job("sendMailFromCrm", { companyId: sendCo.id, contactId: ines.id, thread: false, subject: "Gros document", body: "Bonjour Inès,\n\nLa présentation complète.", attachIds: [big.id] });
  const out5 = (await fetch(`${fakeUrl}/__control/sent`).then((r) => r.json())).at(-1);
  const bigFile = (out5?.decoded.files ?? []).find((f) => f.disposition === "attachment");
  check(bigSend.ok && bigSend.result?.ok && out5?.upload === true && bigFile?.filename === "Présentation complète.pdf" && bigFile.size === 6_000_000, "document de 6 Mo joint (envoi Gmail des gros messages)", JSON.stringify([bigSend, bigFile]).slice(0, 400));
  const big2 = await bigUpload("Deuxième gros.pdf", pdfBytes(15_000_000));
  const tooMuch = await job("sendMailFromCrm", { companyId: sendCo.id, contactId: ines.id, thread: false, subject: "Trop", body: "Bonjour Inès,\n\nTrop lourd.", attachIds: [big.id, big2.id] });
  check(big2.ok && tooMuch.ok && tooMuch.result?.ok === false && /trop lourdes/.test(tooMuch.result.error), "plus de 20 Mo de pièces jointes dans un mail : refusé avec l'explication", JSON.stringify(tooMuch.result));
  await job("sendMailFromCrm", { companyId: sendCo.id, contactId: ines.id, thread: false, subject: "Sans PJ", body: "Bonjour Inès,\n\nSans pièce jointe.", attachIds: [] });
  const out6 = (await fetch(`${fakeUrl}/__control/sent`).then((r) => r.json())).at(-1);
  check(!(out6?.decoded.files ?? []).some((f) => f.disposition === "attachment"), "cases « Joindre » décochées : aucun document");
  const opened = await fetch(`${BASE}/api/mail/assets/${big.id}`, { headers: { cookie: admin }, redirect: "manual" });
  check(opened.status === 302 && (opened.headers.get("location") ?? "").includes("/storage/v1/object/sign/"), "document lourd : ouvert depuis le stockage (lien signé), pas via le serveur");
  // Modèle favori : proposé par défaut pour un nouveau mail.
  const favCo = await prisma.company.create({ data: { name: "SmokeGmail Favori", status: "TO_CONTACT", assignedToId: owner0.id, contacts: { create: [{ name: "Hugo Favori", email: "hugo@smokefav.test", isPrimary: true }] } }, include: { contacts: true } });
  const fav = await prisma.emailTemplate.create({ data: { name: "Mon favori", channel: "EMAIL", subject: "Favori pour [Entreprise]", body: "Bonjour [Prénom],\n\nTest du favori." } });
  const star = await job("toggleFavoriteTemplate", fav.id);
  const pvFav = await post("/api/mail/preview", { companyId: favCo.id, contactId: favCo.contacts[0].id });
  check(star.ok && star.result.favorite === fav.id && pvFav.subject === "Favori pour SmokeGmail Favori", "modèle favori : proposé par défaut pour un nouveau mail", JSON.stringify([star, pvFav.subject]));
  // Le favori écrit pour un autre Tier n'est jamais proposé (pas plus que dans les menus déroulants de la fiche et du cockpit).
  await prisma.emailTemplate.update({ where: { id: fav.id }, data: { tiers: ["T1"] } });
  await prisma.company.update({ where: { id: favCo.id }, data: { tier: "T3", revenue: 500_000 } });
  const pvOther = await post("/api/mail/preview", { companyId: favCo.id, contactId: favCo.contacts[0].id });
  check(pvOther.subject !== "Favori pour SmokeGmail Favori", "modèle favori écrit pour le Tier 1 : pas proposé à une fiche Tier 3", pvOther.subject);
  const unstar = await job("toggleFavoriteTemplate", fav.id);
  check(unstar.ok && unstar.result.favorite === null, "modèle favori : re-cliquer le retire");
  await prisma.emailTemplate.delete({ where: { id: fav.id } });
  for (const d of await prisma.mailAsset.findMany({ where: { userId: owner0.id } })) await job("removeMyMailFile", d.id);
  const left = await fetch(`${fakeUrl}/__control/storage`).then((r) => r.json());
  check(!left.files.some((f) => f.key.includes(owner0.id)), "documents retirés : supprimés aussi du stockage", JSON.stringify(left.files));
  await job("saveMySignature", { text: "", imageWidth: 110, enabled: false });
  await prisma.emailTemplate.updateMany({ where: { id: "tpl_premier_contact_liens" }, data: { createdAt: new Date() } });

  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeGmail" } } });
  if (fakeServer) fakeServer.close();

  console.log("Écran « À faire maintenant » et recherche ⌘K");
  const home = await page("/", admin, [WEEKEND ? WEEKEND_NOTE : "À faire maintenant", 'aria-label="Rechercher"']);
  // Les compteurs de prospection (par canal, prospects et clients) ne sont plus sur Ma journée : ils se lancent depuis « Prospecter » et « Suivre ».
  check(!home.includes("Prospection du jour") && !home.includes("Démarrer les appels") && !home.includes("Clients (démo et après)"), "Ma journée : plus de compteurs de prospection par canal", "Ma journée : compteurs de prospection encore affichés");
  const search = async (q, cookie = admin) => (await fetch(`${BASE}/api/search?q=${encodeURIComponent(q)}`, { headers: { cookie } })).json();
  const byName = await search("rando");
  check(byName.companies.length > 0 && /^rando/i.test(byName.companies[0].name), "recherche : le nom qui commence par la saisie passe en premier", `recherche rando : ${JSON.stringify(byName.companies.map((c) => c.name))}`);
  check(typeof byName.companies[0]?.phone === "string" && typeof byName.companies[0]?.email === "string", "recherche : téléphone et email du meilleur contact fournis", "recherche : téléphone/email absents");
  const byContact = await search("Camille");
  check(byContact.contacts.length > 0 && byContact.contacts[0].companyId, "recherche : contacts trouvés avec leur entreprise", "recherche : aucun contact");
  check((await search("a")).companies.length === 0, "recherche : moins de 2 caractères → rien", "recherche : requête trop courte acceptée");
  const anon = await fetch(`${BASE}/api/search?q=rando`, { redirect: "manual" });
  check(anon.status === 401 || anon.status === 307 || anon.status === 302, "recherche : réservée aux utilisateurs connectés", `recherche anonyme : ${anon.status}`);

  console.log("Base à jour (migrations SQL)");
  const health = await (await fetch(`${BASE}/api/health`, { headers: { cookie: admin } })).json();
  check(health.ok === true && health.missing.length === 0, "toutes les colonnes attendues existent (API /api/health)", `colonnes manquantes : ${JSON.stringify(health.missing)}`);

  console.log("Tâches de Management dans le calendrier (entrées sans entreprise)");
  await prisma.assignedTask.deleteMany({ where: { title: { startsWith: "SmokeMgmt" } } });
  const alexisId = (await prisma.user.findUniqueOrThrow({ where: { name: "alexis" } })).id;
  const atTime = (offsetMinutes) => new Date(Date.now() + offsetMinutes * 60_000);
  const mgmtSoon = await prisma.assignedTask.create({ data: { title: "SmokeMgmt bientôt", volet: "SALES", ownerId: alexisId } });
  const mgmtToday = await prisma.assignedTask.create({ data: { title: "SmokeMgmt aujourd'hui", description: "Détail de la tâche", volet: "SALES", ownerId: alexisId } });
  const mgmtLater = await prisma.assignedTask.create({ data: { title: "SmokeMgmt plus tard", volet: "SALES", ownerId: alexisId } });
  const at9 = new Date();
  at9.setHours(23, 30, 0, 0);
  const tomorrow10 = new Date();
  tomorrow10.setDate(tomorrow10.getDate() + 1);
  tomorrow10.setHours(10, 0, 0, 0);
  const mk = (task, date) => prisma.calendarEntry.create({ data: { type: "OTHER", title: task.title, notes: task.description, date, volet: "SALES", ownerId: alexisId, assignedTaskId: task.id } });
  await mk(mgmtSoon, atTime(6));
  await mk(mgmtToday, at9);
  await mk(mgmtLater, tomorrow10);

  const mToday = await get("/today", restricted);
  if (WEEKEND) check(mToday.status === 200 && mToday.html.includes(WEEKEND_NOTE) && !mToday.html.includes("SmokeMgmt aujourd&#x27;hui"), "Aujourd'hui (week-end) : aucune tâche, l'annonce du week-end à la place", "Aujourd'hui (week-end) : des tâches sont affichées");
  else check(mToday.status === 200 && mToday.html.includes("SmokeMgmt aujourd&#x27;hui"), "Aujourd'hui : la tâche de Management du jour apparaît chez Alexis (sans entreprise)", "Aujourd'hui : tâche de Management absente");
  const mCal = await get("/calendar", restricted);
  check(mCal.status === 200 && !mCal.html.includes("Créer (C)") && !mCal.html.includes(">Agendas<"), "Calendrier d'Alexis : pas de création ni de choix de personne (lecture de son agenda)", "Calendrier d'Alexis : création ou choix de personne visibles");
  const mAdmin2 = await get("/admin", restricted);
  check(mAdmin2.status === 200 && mAdmin2.html.includes("Compta &amp; Finance"), "Admin : toujours accessible au profil restreint (sans Gestion)", `Admin Alexis : ${mAdmin2.status}`);
  const mMsg = await get("/messages", restricted);
  check(mMsg.status === 200 && mMsg.html.includes("Équipe"), "Messages : accessibles au profil restreint", `Messages Alexis : ${mMsg.status}`);
  check(mCal.status === 200 && mCal.html.includes("SmokeMgmt aujourd&#x27;hui") && mCal.html.includes("SmokeMgmt plus tard"), "Calendrier : les tâches de Management apparaissent chez Alexis", "Calendrier : tâches de Management absentes");
  const mHome = await get("/mon-suivi", restricted);
  check(mHome.status === 200 && mHome.html.includes("SmokeMgmt plus tard") && mHome.html.includes("first-letter:uppercase"), "Suivi d'Alexis : la date est affichée sur la tâche", "Suivi d'Alexis : date absente sur la tâche");
  const mAdmin = await get("/calendar?who=all", admin);
  check(mAdmin.status === 200 && mAdmin.html.includes("SmokeMgmt aujourd&#x27;hui"), "Calendrier (tout le monde) : la tâche de Management est visible", "Calendrier admin : tâche absente");
  const mGestion = await get("/gestion", admin);
  check(mGestion.status === 200 && mGestion.html.includes("À l&#x27;agenda"), "Management : la date de la tâche est affichée avec son bouton de modification", "Management : date absente");
  const mAdminHome = await get("/", admin);
  check(mAdminHome.status === 200, "Suivi (admin) : pas d'erreur avec des tâches sans entreprise", `Suivi admin : ${mAdminHome.status}`);
  const reminders = await (await fetch(`${BASE}/api/reminders`, { headers: { cookie: restricted } })).json();
  check(Array.isArray(reminders) && reminders.some((r) => r.title === "SmokeMgmt bientôt" && r.companyId === null), "rappels : une tâche sans entreprise est annoncée avec son titre", `rappels : ${JSON.stringify(reminders).slice(0, 200)}`);
  await prisma.assignedTask.deleteMany({ where: { title: { startsWith: "SmokeMgmt" } } });
  check((await prisma.calendarEntry.count({ where: { title: { startsWith: "SmokeMgmt" } } })) === 0, "supprimer la tâche de Management supprime ses dates du calendrier", "les dates du calendrier sont restées après suppression de la tâche");

  console.log("Session de prospection avec des entreprises choisies dans la liste");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeSess" } } });
  await prisma.setting.deleteMany({ where: { key: { startsWith: "prospectSession:" } } });
  const sessOwner = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  const mkSess = async (name) => {
    const c = await prisma.company.create({ data: { name, status: "TO_CALL", relevance: "VERY", contacts: { create: [{ name: "Contact Session", email: `${name.toLowerCase().replace(/\s/g, "")}@sess.test`, phone: "01 11 11 11 11", isPrimary: true }] } }, include: { contacts: true } });
    const d = new Date();
    d.setHours(9, 0, 0, 0);
    await prisma.calendarEntry.create({ data: { companyId: c.id, contactId: c.contacts[0].id, ownerId: sessOwner.id, type: "EMAIL", date: d } });
    return c;
  };
  const sA = await mkSess("SmokeSess Alpha");
  const sB = await mkSess("SmokeSess Beta");
  const sOut = await mkSess("SmokeSess Hors");
  const sessionId = "abcdef012345";
  await prisma.setting.create({
    data: {
      key: `prospectSession:${sessionId}`,
      value: JSON.stringify({ userId: sessOwner.id, channel: "EMAIL", companyIds: [sA.id, sB.id], skipped: [{ name: "SmokeSess Sans mail", reason: "aucun email" }], createdAt: Date.now() }),
    },
  });
  const inSession = await get(`/prospecter?canal=EMAIL&session=${sessionId}`, admin);
  check(inSession.html.includes("SmokeSess Alpha") && !inSession.html.includes("SmokeSess Hors"), "session : la file ne contient que les entreprises choisies", "session : la file contient des entreprises hors session");
  check(inSession.html.includes("Session sur") && inSession.html.includes("aucun email") && inSession.html.includes("Quitter la session"), "session : bandeau avec le nombre d'entreprises, les écartées et la sortie", "session : bandeau absent ou incomplet");
  check(inSession.html.includes(`session=${sessionId}`), "session : les onglets de canal restent dans la session", "session : onglets sans la session");
  const normalTab = await get("/prospecter?canal=EMAIL&focus=" + (await prisma.calendarEntry.findFirstOrThrow({ where: { companyId: sOut.id } })).id, admin);
  check(normalTab.html.includes("SmokeSess Hors") && !normalTab.html.includes("Session sur"), "sans session : la file normale reste inchangée", "sans session : bandeau de session inattendu");
  const bogus = await get("/prospecter?canal=EMAIL&session=ffffffffffff", admin);
  check(bogus.status === 200 && !bogus.html.includes("Session sur"), "session inconnue ou expirée : ignorée sans erreur", `session inconnue : ${bogus.status}`);
  const otherUser = await get(`/prospecter?canal=EMAIL&session=${sessionId}`, restricted);
  check(otherUser.status === 200 && !otherUser.html.includes("SmokeSess Alpha") && !otherUser.html.includes("Session sur"), "la session d'un utilisateur n'est pas visible par un autre", "la session fuit vers un autre utilisateur");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeSess" } } });
  await prisma.setting.deleteMany({ where: { key: { startsWith: "prospectSession:" } } });

  console.log("Création de fiche : remplissage automatique et tous les champs");
  await page("/companies/new", admin, ["Remplissage automatique", "Lien Pappers ou SIREN", "Informations de l&#x27;entreprise", "Premier contact", "Raison sociale", "Code NAF", "Nombre de produits", "Prix moyen", "Visites par mois", "Facebook", "Pertinence Parcel", "CMS e-commerce"]);
  let fakeWeb = null;
  const webUp = await fetch(`http://localhost:${FAKE_WEB_PORTS.shopify}/search?q=0`).then(() => true).catch(() => false);
  if (!webUp) fakeWeb = startFakeWeb();
  const lookup = (body, cookie = admin) => fetch(`${BASE}/api/company-lookup`, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeLookup" } } });
  const byPappers = await lookup({ pappers: "https://www.pappers.fr/entreprise/casambu-900315151" });
  check(byPappers.ok && byPappers.company.siren === "900315151" && byPappers.company.name === "Casambu" && byPappers.company.postalCode === "75002" && byPappers.company.revenue === "152000" && byPappers.company.revenueYear === "2023" && byPappers.company.size.startsWith("1-2"), "lien Pappers : SIREN lu, identité, adresse, effectif et chiffre d'affaires remplis", `Pappers : ${JSON.stringify(byPappers).slice(0, 200)}`);
  check(byPappers.people?.[0]?.name === "Oriana Peel" && byPappers.people[0].role === "Gérant", "lien Pappers : le dirigeant (personne physique) devient le premier contact", `Pappers : dirigeants ${JSON.stringify(byPappers.people)}`);
  const bare = await lookup({ pappers: "900 315 151" });
  check(bare.ok && bare.company.siren === "900315151", "SIREN collé tel quel accepté", "SIREN nu refusé");
  const badLink = await lookup({ pappers: "https://www.pappers.fr/recherche?q=casambu" });
  check(!badLink.ok && badLink.errors.length === 1, "lien Pappers non reconnu : message clair", `lien invalide : ${JSON.stringify(badLink.errors)}`);
  const shop = await lookup({ website: `http://localhost:${FAKE_WEB_PORTS.shopify}` });
  check(shop.ok && shop.site.cms === "SHOPIFY" && shop.site.productCount === 260 && Math.abs(shop.site.avgPrice - 20.77) < 0.01, "site Shopify : CMS détecté, 260 produits, prix moyen calculé sur tout le catalogue (2 pages)", `Shopify : ${JSON.stringify(shop.site)}`);
  check(shop.company.linkedin?.includes("linkedin.com/company/casambu") && shop.company.instagram?.includes("instagram.com/casambu") && shop.company.facebook?.includes("facebook.com/casambu") && !shop.company.facebook.includes("sharer"), "site : réseaux sociaux trouvés (liens de partage et profils personnels ignorés)", `réseaux : ${JSON.stringify(shop.company)}`);
  const woo = await lookup({ website: `localhost:${FAKE_WEB_PORTS.woo}/une/page` });
  check(woo.ok && woo.site.cms === "WOOCOMMERCE" && woo.site.productCount === 57 && woo.site.avgPrice === 25 && woo.company.website === `http://localhost:${FAKE_WEB_PORTS.woo}`, "site WooCommerce : 57 produits, prix moyen 25 €, adresse ramenée à l'accueil", `Woo : ${JSON.stringify(woo.site)} ${woo.company?.website}`);
  const presta = await lookup({ website: `http://localhost:${FAKE_WEB_PORTS.presta}` });
  check(presta.ok && presta.site.cms === "PRESTASHOP" && presta.site.productCount === 30 && presta.site.avgPrice === 24.5, "site PrestaShop : 30 produits d'après le plan de site, prix moyen sur un échantillon", `Presta : ${JSON.stringify(presta.site)}`);
  const internal = await lookup({ website: "http://127.0.0.1:3100/" });
  check(!internal.ok && internal.errors.join().includes("non autorisée"), "adresse interne refusée (protection contre les appels vers le réseau interne)", `SSRF : ${JSON.stringify(internal.errors)}`);
  const meta = await lookup({ website: "http://169.254.169.254/latest/meta-data/" });
  check(!meta.ok, "adresse de métadonnées cloud refusée", "SSRF : métadonnées accessibles");
  const down = await lookup({ website: "http://localhost:54335" });
  check(!down.ok && down.errors.join().includes("injoignable"), "site injoignable : message clair, aucun plantage", `injoignable : ${JSON.stringify(down.errors)}`);
  const dupBase = await prisma.company.create({ data: { name: "SmokeLookup Existante", siren: "900315151", website: `http://localhost:${FAKE_WEB_PORTS.presta}` } });
  const dup = await lookup({ pappers: "900315151", website: `http://localhost:${FAKE_WEB_PORTS.presta}` });
  check(dup.existing?.some((e) => e.id === dupBase.id), "doublon signalé (même SIREN ou même site) avant la création", `doublon : ${JSON.stringify(dup.existing)}`);
  // Enrichissement automatique (tâche planifiée) : une nouvelle fiche avec SIREN et site se complète seule, sans écraser la saisie.
  const fresh = await prisma.company.create({ data: { name: "SmokeLookup Auto", siren: "900315151", website: `http://localhost:${FAKE_WEB_PORTS.shopify}`, city: "Ville saisie" } });
  const enriched = await fetch(`${BASE}/api/test/action`, { method: "POST", headers: { cookie: admin, "content-type": "application/json" }, body: JSON.stringify({ action: "enrichPending", args: [] }) }).then((r) => r.json());
  const after = await prisma.company.findUnique({ where: { id: fresh.id }, include: { contacts: true } });
  check(
    enriched.ok && after.enrichedAt && after.cms === "SHOPIFY" && after.productCount === 260 && after.legalName && after.postalCode === "75002" && after.city === "Ville saisie" && after.contacts[0]?.name === "Oriana Peel",
    "enrichissement automatique : annuaire + site, dirigeant en premier contact, saisie conservée",
    JSON.stringify({ enriched, cms: after?.cms, city: after?.city, contacts: after?.contacts.map((c) => c.name) }).slice(0, 400)
  );
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeLookup" } } });
  const anonLookup = await fetch(`${BASE}/api/company-lookup`, { method: "POST", redirect: "manual", body: "{}" });
  check([307, 302, 401].includes(anonLookup.status), "remplissage automatique réservé aux utilisateurs connectés", `lookup anonyme : ${anonLookup.status}`);
  if (fakeWeb) fakeWeb.close();

  console.log("Fiche entreprise : boutons, blocs retirés, informations verrouillées");
  // Les boutons dépendent de l'étape : on prend une entreprise au tout début de la prospection, sans aucun historique.
  const ficheCompany = await prisma.company.findFirstOrThrow({
    where: { status: { in: ["TO_CONTACT", "TO_CALL"] }, interactions: { none: {} }, calendarEntries: { none: { status: "DONE" } } },
    orderBy: { createdAt: "asc" },
  });
  const fiche = await get(`/companies/${ficheCompany.id}`, admin);
  const flat = fiche.html.replace(/<!-- -->/g, "");
  check(/>Appel</.test(flat) && /aria-label="Envoyer un mail"[^>]*>[\s\S]{0,400}>Mail</.test(flat) && />Message</.test(flat), "fiche : boutons « Appel », « Mail », « Message » (avec icônes)", "fiche : libellés des boutons incorrects");
  check(!flat.includes("Action réalisée") && !flat.includes("Envoyer un email"), "fiche : blocs « Action réalisée » et « Envoyer un email » supprimés", "fiche : anciens blocs encore présents");
  check(flat.includes("Modifier les informations") && flat.includes("Informations verrouillées") && !flat.includes('name="legalName"') && !flat.includes('name="siren"'), "fiche : informations verrouillées (aucun champ modifiable) avec le bouton « Modifier les informations »", "fiche : informations modifiables sans verrou");

  console.log("Fiche en onglets, en-tête regroupé, note rapide, contacts enrichis ; Gestion en onglets ; saisie des coordonnées ; raccourcis d'heure");
  check(!/role="tablist"/.test(flat) && ["prochaine-action", "contacts", "taches", "historique", "infos"].every((id) => flat.includes(`id="${id}"`)), "fiche : tout est visible sans onglets (prochaine action, contacts, tâches, historique, informations)", "fiche : sections absentes ou encore en onglets");
  check(flat.includes('data-testid="quick-actions-sticky"') && flat.includes('id="quick-actions"'), "fiche : barre d'actions (Appel, Mail, Message) qui reste visible en descendant", "fiche : barre d'actions fixe absente");
  check(/aria-label="Plus d&#x27;actions"|aria-label="Plus d'actions"/.test(flat) && !/>Supprimer<\/button>\s*<\/form>\s*<\/div>\s*<\/div>\s*<div class="mt-3">/.test(flat), "fiche : « Supprimer » rangé dans le menu « … »", "fiche : menu « … » absent");
  check(flat.includes('data-testid="key-figures"') && flat.includes("Informations") && !/<h2[^>]*>Infos<\/h2>/.test(flat) && !flat.includes("Infos clés"), "fiche : chiffres clés et identité dans « Informations », sans doublon", "fiche : titres Infos / Informations encore en double");
  check(flat.includes('aria-label="Note rapide"'), "fiche : note rapide toujours visible (touche N)", "fiche : note rapide absente");
  check(!flat.includes("border-amber-300 bg-amber-50 px-5 py-4") && (flat.includes("Suivi de prospection") ? flat.includes("rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5") : true), "fiche : encadré « Suivi de prospection » compact", "fiche : encadré « Suivi de prospection » encore volumineux");
  check(flat.includes("Dernier échange") || flat.includes("Aucun échange pour le moment"), "fiche : contacts avec dernier échange et canal à privilégier", "fiche : contacts non enrichis");
  check(flat.includes("Fin de journée") && flat.includes(">14 h<"), "fiche : raccourcis d'heure (9 h, 11 h, 14 h, 16 h, fin de journée)", "fiche : raccourcis d'heure absents");
  const gestionTabs = (await get("/gestion", admin)).html.replace(/<!-- -->/g, "");
  check(/role="tablist"/.test(gestionTabs) && ["objectifs", "modeles", "variables", "repartition"].every((id) => gestionTabs.includes(`id="tab-${id}"`)), "Gestion : sections Objectifs, Modèles, Mes variables, Répartition", "Gestion : sections absentes");
  check(["Équipe", "Prospection", "Mon compte", "Administration"].every((g) => gestionTabs.includes(`>${g}</p>`)) && !gestionTabs.includes('overflow-x-auto border-b'), "Gestion : menu groupé en 4 rubriques, plus de bande d'onglets qui défile", "Gestion : menu non groupé");
  check(gestionTabs.includes("Enregistrer le modèle") && gestionTabs.includes("Mes variables"), "Gestion : formulaire de modèle et variables toujours présents", "Gestion : contenu manquant");
  const { parsePhone, parseEmail } = await import("../src/lib/contactInput.ts");
  const phoneCases = [["+33 (0)6 12 34 56 78", "06 12 34 56 78"], ["0612345678", "06 12 34 56 78"], ["Tél : 06-12-34-56-78 (direct)", "06 12 34 56 78"], ["0033612345678", "06 12 34 56 78"], ["01 23 45", null]];
  const phoneBad = phoneCases.filter(([raw, want]) => { const r = parsePhone(raw); return ("value" in r ? r.value : null) !== want; }).map(([raw]) => raw);
  const mailOk = parseEmail("Léa Martin <Lea.Martin@Maison-Lumiere.FR>").value === "lea.martin@maison-lumiere.fr" && "error" in parseEmail("pas un mail");
  check(phoneBad.length === 0 && mailOk, "saisie : numéros (+33, espaces, texte collé) et adresses (Nom <adresse>) reconnus et mis au même format", `saisie : ${phoneBad.join(", ")}`);

  console.log("Boutons Appel / Mail / Message adaptés à l'étape de la pipeline");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeStage" } } });
  const stageButtons = async (id) => {
    const html = (await get(`/companies/${id}`, admin)).html.replace(/<!-- -->/g, "");
    // Boutons des canaux (data-launch), dans l'ordre Appel, Mail, LinkedIn quel que soit le bouton principal, puis WhatsApp ;
    // « J'ai fait… » (noter une action déjà faite) est commun à toutes les étapes : vérifié à part.
    const label = (k) => html.match(new RegExp(`data-launch="${k}"[^>]*>(?:<span[^>]*>)?<svg[\\s\\S]*?<\\/svg>(?:<\\/span>)?([^<]*)`))?.[1]?.trim();
    return [...["CALL", "EMAIL", "LINKEDIN"].map(label).filter(Boolean), ...(html.includes('data-testid="quick-whatsapp"') ? ["WhatsApp"] : [])];
  };
  {
    const anyCo = await prisma.company.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
    const html = (await get(`/companies/${anyCo.id}`, admin)).html.replace(/<!-- -->/g, "");
    check(html.includes("J&#x27;ai fait…"), "fiche : bouton « J'ai fait… » pour noter une action déjà faite", "fiche : bouton « J'ai fait… » absent");
  }
  const stageExpect = {
    TO_CONTACT: ["Appel", "Mail", "Message"],
    TO_CALL: ["Appel", "Mail", "Message"],
    DEMO_SCHEDULED: ["Appel de confirmation", "Mail de confirmation", "Message de rappel"],
    AWAITING_TEST: ["Appel de lancement", "Mail de lancement", "Message de relance"],
    TESTING: ["Appel de suivi", "Mail de suivi", "Message de suivi"],
    PILOT_1: ["Point pilote", "Suivi du pilote", "Message de suivi"],
    PILOT_2: ["Point pilote", "Suivi du pilote", "Message de suivi"],
    DEPLOYMENT: ["Point de déploiement", "Suivi de déploiement", "Message de suivi"],
    LOST: ["Appel de réactivation", "Mail de réactivation", "Message de réactivation"],
  };
  for (const [status, labels] of Object.entries(stageExpect)) {
    const c = await prisma.company.create({
      data: { name: `SmokeStage ${status}`, status, contacts: { create: [{ name: "Test Étape", email: "etape@smokestage.test", phone: "06 88 88 88 88", isPrimary: true }] } },
    });
    const found = await stageButtons(c.id);
    // Le contact a un numéro : WhatsApp s'ajoute aux trois boutons de l'étape.
    const expected = [...labels, "WhatsApp"];
    check(JSON.stringify(found) === JSON.stringify(expected), `étape ${status} : « ${labels.join(" », « ")} » + WhatsApp (un portable existe)`, `étape ${status} : boutons ${JSON.stringify(found)} au lieu de ${JSON.stringify(expected)}`);
  }
  const relanceCo = await prisma.company.create({
    data: {
      name: "SmokeStage relance",
      status: "ON_HOLD",
      contacts: { create: [{ name: "Test Relance", email: "relance@smokestage.test", phone: "06 77 77 77 77", isPrimary: true }] },
      calendarEntries: { create: [{ type: "EMAIL", status: "DONE", date: new Date(Date.now() - 3 * 86400000), completedAt: new Date(Date.now() - 3 * 86400000) }] },
    },
  });
  const relanceFound = await stageButtons(relanceCo.id);
  check(JSON.stringify(relanceFound) === JSON.stringify(["Appel", "Relance mail", "Message", "WhatsApp"]), "prospection : « Relance mail » dès qu'un premier mail est parti (les autres canaux restent en premier contact)", `relance : ${JSON.stringify(relanceFound)}`);
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeStage" } } });

  console.log("Pertinence « Peu » hors pipeline, filtre « Non classifié », pipeline cliquable, page Tri");
  const flatHtml = (html) => html.replace(/<!-- -->/g, "");
  const relPanel = flatHtml((await get("/companies", admin)).html);
  check(/bg-red-500"[^>]*><\/span>Peu/.test(relPanel), "filtre de pertinence : « Peu » en rouge", "filtre : « Peu » pas en rouge");
  check(/bg-slate-400"[^>]*><\/span>Non classifié/.test(relPanel) && relPanel.includes("Dans la pipeline uniquement"), "filtre de pertinence : « Non classifié » en gris et « Dans la pipeline uniquement »", "filtre : « Non classifié » absent");
  const unrated = await prisma.company.count({ where: { relevance: null } });
  const unratedPage = await get("/companies?relevance=none", admin);
  check(resultCount(unratedPage.html) === unrated, `filtre « Non classifié » : ${unrated} entreprise(s) sans critère de pertinence`, `filtre « Non classifié » : ${resultCount(unratedPage.html)} au lieu de ${unrated}`);

  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokePeu" } } });
  const meUser = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  const peuCompany = (name, relevance) =>
    prisma.company.create({
      data: {
        name, status: "TO_CALL", relevance, assignedToId: meUser.id,
        contacts: { create: [{ name: "Test Peu", phone: "01 66 66 66 66", isPrimary: true }] },
        calendarEntries: { create: [{ type: "CALL", status: "PLANNED", date: new Date(Date.now() - 3600_000), ownerId: meUser.id }] },
      },
      include: { calendarEntries: true },
    });
  const peu = await peuCompany("SmokePeu Faible", "LOW");
  const peuOk = await peuCompany("SmokePeu Correcte", "MEDIUM");
  const queue = async (c) => flatHtml((await get(`/prospecter?canal=CALL&who=all&focus=${c.calendarEntries[0].id}`, admin)).html);
  check((await queue(peuOk)).includes("SmokePeu Correcte") && !(await queue(peu)).includes("SmokePeu Faible"), "« Peu » : absente de la file de prospection (la pertinence normale y est)", "« Peu » : présente dans la file de prospection");
  // « Tout afficher » : chaque rubrique d'Aujourd'hui est plafonnée, on vérifie ici la règle de visibilité sur la liste complète.
  const today = flatHtml((await get("/today?who=all&retard=tout", admin)).html);
  if (!WEEKEND) check(today.includes("SmokePeu Correcte") && !today.includes("SmokePeu Faible"), "« Peu » : absente de la page Aujourd'hui", "« Peu » : présente dans Aujourd'hui");
  const tile = (html) => Number(flatHtml(html).match(/>(\d+)<\/span><span[^>]*>À appeler(?: \((?:moi|équipe)\))?</)?.[1] ?? NaN);
  const withMedium = tile((await get("/", admin)).html);
  await prisma.company.update({ where: { id: peuOk.id }, data: { relevance: "LOW" } });
  const withLow = tile((await get("/", admin)).html);
  check(withMedium - withLow === 1, "« Peu » : sortie des chiffres du tableau de bord", `tableau de bord : ${withMedium} puis ${withLow} après passage en « Peu »`);
  const list = await get("/companies?q=SmokePeu", admin);
  const kanban = await get("/companies?view=pipeline&q=SmokePeu&status=TO_CALL", admin);
  check(list.html.includes("SmokePeu Faible") && !kanban.html.includes("SmokePeu Faible"), "« Peu » : toujours dans la liste des entreprises, hors des colonnes du pipeline", "« Peu » : liste / pipeline incorrects");
  const archivedColumn = flatHtml((await get("/companies?view=pipeline&q=SmokePeu", admin)).html);
  check(archivedColumn.includes("SmokePeu Faible") && archivedColumn.includes("hors pipeline"), "pipeline : colonne « Archivée » (lecture seule) avec les entreprises « Peu »", "pipeline : colonne « Archivée » absente");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokePeu" } } });

  console.log("Statut des prospects calculé (à contacter = email, à appeler = numéro, les deux, sans statut) et catégorie « Archivée »");
  const poolTile = (html, label) => Number(flatHtml(html).match(new RegExp(`>(\\d+)</span><span[^>]*>${label}(?: \\((?:moi|équipe)\\))?<`))?.[1] ?? NaN);
  const poolCounts = async () => {
    const { html } = await get("/", admin);
    return { contact: poolTile(html, "À contacter"), call: poolTile(html, "À appeler"), archivedTile: flatHtml(html).includes(">Archivées<") };
  };
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokePool" } } });
  const poolBefore = await poolCounts();
  check(!poolBefore.archivedTile, "frise de Suivi : plus de tuile « Archivées »", "frise : la tuile « Archivées » est encore là");
  const mkPool = (name, status, relevance, contact, extra = {}) =>
    prisma.company.create({ data: { name, status, relevance, assignedToId: meUser.id, contacts: { create: [{ name: "Test Pool", isPrimary: true, ...contact, ...extra }] } } });
  await mkPool("SmokePool A mail seul", "TO_CONTACT", null, { email: "a@smoke-pool.test" });
  await mkPool("SmokePool B tel seul en attente", "ON_HOLD", "VERY", { phone: "01 55 55 55 01" });
  await mkPool("SmokePool C demo", "DEMO_SCHEDULED", null, { email: "c@smoke-pool.test", phone: "01 55 55 55 02" });
  await mkPool("SmokePool D perdue", "LOST", null, { email: "d@smoke-pool.test", phone: "01 55 55 55 03" });
  await mkPool("SmokePool E archivee", "TO_CALL", "LOW", { email: "e@smoke-pool.test", phone: "01 55 55 55 04" });
  await mkPool("SmokePool F linkedin seul", "TO_CALL", null, { linkedin: "https://linkedin.com/in/smoke-pool" });
  await mkPool("SmokePool G mail et tel", "TO_CALL", "MEDIUM", { email: "g@smoke-pool.test", phone: "01 55 55 55 05" });
  await mkPool("SmokePool H mail vide", "TO_CONTACT", null, { email: "", phone: "01 55 55 55 06" });
  await mkPool("SmokePool I mail arrete", "TO_CONTACT", null, { email: "i@smoke-pool.test", phone: "01 55 55 55 07" }, { stoppedChannels: ["EMAIL"] });
  const poolAfter = await poolCounts();
  check(poolAfter.contact - poolBefore.contact === 2, "À contacter (moi) : +2 (mail seul, mail et tel) ; ni la démo, la perdue, l'archivée, l'adresse vide ni le canal arrêté", `À contacter : ${poolBefore.contact} → ${poolAfter.contact}`);
  check(poolAfter.call - poolBefore.call === 4, "À appeler (équipe) : +4 (tel seul en attente, mail et tel, mail vide, mail arrêté) ; ni la démo, la perdue, l'archivée, ni celle sans numéro", `À appeler : ${poolBefore.call} → ${poolAfter.call}`);
  const dash = flatHtml((await get("/", admin)).html);
  check(dash.includes("À contacter (moi)") && dash.includes("À appeler (équipe)"), "frise : « À contacter (moi) » et « À appeler (équipe) »", "frise : libellés du périmètre absents");
  const poolNames = (html) => [...flatHtml(html).matchAll(/SmokePool ([A-I])/g)].map((m) => m[1]);
  const poolList = async (q) => [...new Set(poolNames((await get(`/companies?q=SmokePool&${q}`, admin)).html))].sort().join("");
  check((await poolList("status=TO_CONTACT")) === "AG", "liste « À contacter » : A et G", `status=TO_CONTACT : ${await poolList("status=TO_CONTACT")}`);
  check((await poolList("status=TO_CALL")) === "BGHI", "liste « À appeler » : B, G, H et I", `status=TO_CALL : ${await poolList("status=TO_CALL")}`);
  check((await poolList("status=NONE")) === "F", "liste « À trier » : F (aucun email ni numéro)", `status=NONE : ${await poolList("status=NONE")}`);
  check((await poolList("status=ARCHIVED")) === "E", "liste « Archivée » : uniquement l'entreprise « Peu »", `status=ARCHIVED : ${await poolList("status=ARCHIVED")}`);
  check((await poolList("status=DEMO_SCHEDULED")) === "C", "liste « Call de démo planifié » : C (statut enregistré)", `status=DEMO_SCHEDULED : ${await poolList("status=DEMO_SCHEDULED")}`);
  const poolPanel = flatHtml((await get("/companies?q=SmokePool", admin)).html);
  check(/À trier[^<]*<span[^>]*tabular-nums[^>]*>1</.test(poolPanel) && /Archivée[^<]*<span[^>]*tabular-nums[^>]*>1</.test(poolPanel) && !/En attente(?! de test| de pilote| de production)/.test(poolPanel), "filtres : pastilles « Sans statut » et « Archivée » avec leur effectif, plus de « En attente » (prospect)", "filtres : pastilles de statut incorrectes");
  const rowOf = async (letter) => {
    const co = await prisma.company.findFirstOrThrow({ where: { name: { startsWith: `SmokePool ${letter}` } } });
    return { co, html: flatHtml((await get(`/companies?q=${encodeURIComponent(co.name)}`, admin)).html) };
  };
  const rowG = await rowOf("G");
  check(/bg-red-50 text-red-700">À contacter ·<\/span><span[^>]*bg-violet-50 text-violet-700">à appeler</.test(rowG.html), "liste : pastille « À contacter · à appeler » (moitiés rouge et violette) pour un prospect avec email et numéro", "liste : pastille coupée en deux absente");
  const rowF = await rowOf("F");
  check(rowF.html.includes(">À trier<"), "liste : « À trier » quand il n'y a ni email ni numéro", "liste : « À trier » absent");
  const rowE = await rowOf("E");
  check(rowE.html.includes("Statut : archivée") && rowE.html.includes("Archivée"), "liste : « Archivée » à la place du statut", "liste : « Archivée » absent");
  const rowA = await rowOf("A");
  check(/bg-red-50 text-red-700[^"]*"[^>]*>À contacter</.test(rowA.html) && !/>à appeler</.test(rowA.html), "liste : prospect avec un email seul = « À contacter » (rouge)", "liste : pastille « À contacter » incorrecte");
  check(/<select[^>]*aria-label="Statut"[^>]*>[\s\S]*?Prospect \(selon email et numéro\)[\s\S]*?Call de démo planifié[\s\S]*?Perdu/.test(rowA.html) && !/<option[^>]*>(À contacter|À appeler|En attente)</.test(rowA.html), "menu de statut : Prospect, les étapes et Perdu (plus de choix À contacter / À appeler / En attente)", "menu de statut : options incorrectes");
  const searchOf = async (q) => fetch(`${BASE}/api/search?q=${encodeURIComponent(q)}`, { headers: { cookie: admin } }).then((r) => r.json());
  check((await searchOf("SmokePool E")).companies?.[0]?.status === "ARCHIVED" && (await searchOf("SmokePool G")).companies?.[0]?.status === "BOTH" && (await searchOf("SmokePool F")).companies?.[0]?.status === "NONE", "recherche : Archivée, les deux, sans statut", "recherche : statuts incorrects");
  const ficheE = flatHtml((await get(`/companies/${rowE.co.id}`, admin)).html);
  const ficheG = flatHtml((await get(`/companies/${rowG.co.id}`, admin)).html);
  check(ficheE.includes("Statut : archivée") && ficheG.includes(">À contacter ·<") && ficheG.includes(">à appeler<") && ficheG.includes("Détail par canal"), "fiche : « Archivée », pastille coupée en deux, « Détail par canal » pour un prospect", "fiche : statut incorrect");
  const kanbanPool = flatHtml((await get("/companies?view=pipeline&q=SmokePool", admin)).html);
  const gAnchors = kanbanPool.split(`href="/companies/${rowG.co.id}"`).length - 1;
  check(gAnchors === 1 && kanbanPool.includes(">À trier<") && kanbanPool.includes(">À prospecter<") && kanbanPool.includes("hors pipeline"), "pipeline : une entreprise à contacter et à appeler une seule fois, dans « À prospecter » ; colonnes « À trier » et « Archivée »", `pipeline : G dans ${gAnchors} colonne(s)`);
  const triNone = flatHtml((await get("/tri?mode=autres&status=NONE", admin)).html);
  check(triNone.includes("SmokePool F") && !triNone.includes("SmokePool A ") && triNone.includes("À trier"), "Tri : filtre « À trier » (les entreprises sans email ni numéro)", "Tri : filtre « À trier » incorrect");
  await prisma.company.update({ where: { id: rowE.co.id }, data: { relevance: "MEDIUM" } });
  const poolRestored = await poolCounts();
  check(poolRestored.contact - poolAfter.contact === 1 && poolRestored.call - poolAfter.call === 1, "pertinence « Peu » retirée : l'entreprise revient dans À contacter et À appeler", `retour : ${JSON.stringify(poolRestored)} après ${JSON.stringify(poolAfter)}`);
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokePool" } } });

  console.log("File de mails : adresses personnelles en premier (d'après la structure de l'adresse)");
  const { mailRank } = await import("../src/lib/mailKind.ts");
  const rankCases = [
    ["jean.dupont@boutique.fr", {}, 2], ["j.dupont@boutique.fr", {}, 2], ["contact@boutique.fr", {}, 0], ["info@x.fr", {}, 0], ["hello@x.fr", {}, 0],
    ["service-client@x.fr", {}, 0], ["commercial@x.fr", {}, 0], ["parcel@parcel.fr", {}, 0], ["jdupont@x.fr", { contactName: "Jean Dupont" }, 3],
    ["jean@x.fr", { contactName: "Jean Dupont" }, 3], ["jean@x.fr", {}, 1], ["abc123@x.fr", {}, 1], ["", {}, 1],
  ];
  const rankBad = rankCases.filter(([email, opts, want]) => mailRank(email, opts) !== want).map(([email]) => email);
  check(rankBad.length === 0, `adresses : ${rankCases.length} cas reconnus (personnelle, générique, nom du contact, entreprise)`, `adresses mal classées : ${rankBad.join(", ")}`);
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeMail" } } });
  const mkMail = (name, relevance, contactName, email, daysAgo) =>
    prisma.company.create({
      data: {
        name, status: "TO_CONTACT", relevance, assignedToId: meUser.id,
        contacts: { create: [{ name: contactName, email, isPrimary: true }] },
        calendarEntries: { create: [{ type: "EMAIL", status: "PLANNED", date: new Date(Date.now() - daysAgo * 86400_000 - 3600_000), ownerId: meUser.id }] },
      },
    });
  // La boîte générique est « Extrêmement » pertinente et en retard : sans la règle des adresses personnelles, elle passerait en premier.
  await mkMail("SmokeMail Generique", "EXTREMELY", "Marie Martin", "contact@smokemail.test", 3);
  await mkMail("SmokeMail Neutre", "VERY", "Paul Test", "abc123@smokemail.test", 2);
  // Même niveau (A) pour les trois : un niveau B passerait après les A, quelle que soit son adresse.
  await mkMail("SmokeMail Perso", "VERY", "Jean Dupont", "jean.dupont@smokemail.test", 0);
  const mailQueue = flatHtml((await get("/prospecter?canal=EMAIL&who=all", admin)).html);
  // La fiche ouverte (focus) montre l'étiquette de son adresse.
  const persoTask = await prisma.calendarEntry.findFirst({ where: { company: { name: "SmokeMail Perso" }, status: "PLANNED" } });
  const persoPage = flatHtml((await get(`/prospecter?canal=EMAIL&who=all&focus=${persoTask?.id}`, admin)).html);
  const at = (n) => mailQueue.indexOf(`SmokeMail ${n}`);
  check(at("Perso") > -1 && at("Perso") < at("Neutre") && at("Neutre") < at("Generique"), "file de mails : adresse personnelle, puis indéterminée, puis boîte générique (même si celle-ci est plus pertinente et en retard)", `file de mails : ordre ${at("Perso")} / ${at("Neutre")} / ${at("Generique")}`);
  check(persoPage.includes("adresse perso"), "cockpit : étiquette « adresse perso » à côté de l'adresse", "cockpit : étiquette « adresse perso » absente");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeMail" } } });

  const kanbanAll = flatHtml((await get("/companies?view=pipeline", admin)).html);
  check(/<a[^>]*draggable="true"[^>]*href="\/companies\/[^"]+"/.test(kanbanAll) || /<a[^>]*href="\/companies\/[^"]+"[^>]*draggable="true"/.test(kanbanAll), "pipeline : toute la carte de l'entreprise est un lien vers la fiche", "pipeline : les cartes ne sont pas des liens");

  const nav = flatHtml((await get("/", admin)).html);
  const railHtml = nav.match(/<nav[^>]*data-testid="rail"[\s\S]*?<\/nav>/)?.[0] ?? "";
  check(railHtml.includes('aria-label="Prospecter"') && railHtml.indexOf('aria-label="Prospecter"') < railHtml.indexOf('aria-label="Tri"'), "barre d'icônes : Prospecter puis Tri", "barre d'icônes : Prospecter ou Tri absent");
  // Onglets Shopify / PrestaShop / Autres (affiché s'il y en a) : leurs chiffres se recoupent avec le nombre de fiches sans pertinence.
  const triTabs = flatHtml((await get("/tri", admin)).html);
  const tabN = (label) => Number(triTabs.match(new RegExp(`${label}<span[^>]*>([\\d\\s\u202f\u00a0]+)<`))?.[1]?.replace(/[\s\u202f\u00a0]/g, "") ?? 0);
  const triCount = tabN("Shopify") + tabN("PrestaShop") + tabN("Autres");
  check(triCount === unrated, `Tri : Shopify + PrestaShop + Autres = ${unrated} fiche(s) sans critère de pertinence`, `Tri : onglets ${triCount} au lieu de ${unrated}`);
  // Entreprises : filtre par plateforme (CMS), combinable avec les autres filtres, avec ses effectifs dans le panneau.
  const cmsPanel = flatHtml((await get("/companies", admin)).html);
  check(cmsPanel.includes("Plateforme (CMS)") && cmsPanel.includes("Shopify") && cmsPanel.includes("PrestaShop") && cmsPanel.includes("Non renseignée"), "Entreprises : section « Plateforme (CMS) » dans le panneau de filtres", "Entreprises : section « Plateforme (CMS) » absente");
  for (const [param, where] of [["SHOPIFY", { cms: "SHOPIFY" }], ["PRESTASHOP", { cms: "PRESTASHOP" }], ["none", { cms: null }], ["SHOPIFY&relevance=none", { cms: "SHOPIFY", relevance: null }]]) {
    const expected = await prisma.company.count({ where });
    const got = resultCount((await get(`/companies?cms=${param}`, admin)).html);
    check(got === expected, `Entreprises : filtre plateforme ${param} = ${expected} résultat(s)`, `Entreprises : filtre plateforme ${param} : ${got} au lieu de ${expected}`);
  }
  await page("/companies?cms=SHOPIFY", admin, ["Plateforme : Shopify"]);
  // Tableau de bord : chaque chiffre est celui de la liste qu'il ouvre (onglets du Tri, pastilles de statut et de pertinence, plateformes).
  const dashPage = flatHtml((await get("/tableau-de-bord", admin)).html);
  const stat = (k) => { const m = dashPage.match(new RegExp(`data-stat="${k}"[^>]*>([\\d\\s\u202f\u00a0]+)<`)); return m ? Number(m[1].replace(/[\s\u202f\u00a0]/g, "")) : NaN; };
  check(dashPage.includes(">Qualité des fiches</h1>") && dashPage.includes("À traiter") && dashPage.includes("Statuts") && dashPage.includes("Pertinence") && dashPage.includes("Plateformes") && dashPage.includes("Activité des 14 derniers jours"), "tableau de bord : sections À traiter, Statuts, Pertinence, Plateformes, Activité", "tableau de bord : sections manquantes");
  const dashTriSum = (stat("tri-shopify") || 0) + (stat("tri-presta") || 0) + (stat("tri-autres") || 0);
  check(dashTriSum === unrated && stat("to-sort") === unrated, `tableau de bord : fiches à trier = ${unrated} (Shopify + PrestaShop + autres)`, `tableau de bord : ${dashTriSum} / ${stat("to-sort")} au lieu de ${unrated}`);
  for (const st of ["TO_CONTACT", "TO_CALL", "NONE", "DEMO_SCHEDULED", "LOST", "ARCHIVED"]) {
    const listed = resultCount((await get(`/companies?status=${st}`, admin)).html);
    check(stat(`status-${st}`) === listed, `tableau de bord : statut ${st} = ${listed} (comme la liste des entreprises)`, `tableau de bord : statut ${st} : ${stat(`status-${st}`)} au lieu de ${listed}`);
  }
  for (const r of ["EXTREMELY", "none"]) {
    const listed = resultCount((await get(`/companies?relevance=${r}`, admin)).html);
    check(stat(`relevance-${r}`) === listed, `tableau de bord : pertinence ${r} = ${listed} (comme la liste)`, `tableau de bord : pertinence ${r} : ${stat(`relevance-${r}`)} au lieu de ${listed}`);
  }
  check(["Vue d'ensemble", "Dans la pipeline", "En cours de traitement", "En « Peu »", "Ce qui manque"].every((t) => dashPage.includes(t)) && dashPage.includes("Supprimer les"), "tableau de bord : pipeline, en cours de traitement, « Peu » et bouton de suppression groupée (administrateur)", "tableau de bord : blocs pipeline / en cours / Peu absents");
  const dashRestricted = flatHtml((await get("/tableau-de-bord", restricted)).html);
  check(dashRestricted.includes("En « Peu »") && !dashRestricted.includes("Oui, tout supprimer") && !/Supprimer les [\d\s\u202f\u00a0]+ fiche/.test(dashRestricted), "tableau de bord : pas de suppression groupée pour un profil restreint", "tableau de bord : suppression groupée visible pour Alexis");
  await page("/tableau-de-bord", restricted, ["À traiter"]);
  await page("/tri?mode=contacts&gap=phone", admin, ["Ce qui manque", "Mobile 06/07"]);
  await page("/tri", restricted, ["Tri", "Shopify", "PrestaShop", "À contacter"]);
  const triAdmin = flatHtml((await get("/tri", admin)).html);
  const triRestricted = flatHtml((await get("/tri", restricted)).html);
  check(triAdmin.includes("Supprimer (site inexistant)") && !triRestricted.includes("Supprimer (site inexistant)"), "Tri : bouton rouge « Supprimer (site inexistant) » (supprime la fiche) pour les profils complets, absent pour Alexis", "Tri : bouton « Site inexistant » incorrect");
  await page("/tri?mode=contacts&status=TO_CALL", restricted, ["Ce qui manque"]);

  console.log("Liste : colonnes « Dernier contact » et « Prochaine action » avec sélecteur ; panneau de filtres repliable avec recherche de secteur");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeCol" } } });
  const colOwner = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  await prisma.company.create({
    data: {
      name: "SmokeCol Test", status: "TO_CALL", assignedToId: colOwner.id,
      contacts: { create: [{ name: "Col Test", phone: "06 12 34 56 78", isPrimary: true }] },
      interactions: { create: [{ type: "CALL", content: "Pas de réponse", date: new Date(Date.now() - 3 * 86400_000) }, { type: "NOTE", content: "simple note", date: new Date(Date.now() - 86400_000) }] },
      calendarEntries: { create: [{ type: "EMAIL", status: "PLANNED", date: new Date(Date.now() + 86400_000), ownerId: colOwner.id }] },
    },
  });
  const colList = (await get("/companies?q=SmokeCol", admin)).html.replace(/<!-- -->/g, "");
  check(colList.includes(">Dernier contact<") && colList.includes(">Prochaine action<") && colList.includes(">Colonnes"), "liste : colonnes « Dernier contact » et « Prochaine action », bouton « Colonnes »", "liste : colonnes absentes");
  check(/Appel<\/span><span[^>]*>il y a 3 jours/.test(colList) && !colList.includes("simple note"), "liste : dernier contact = l'appel d'il y a 3 jours (une simple note ne compte pas)", "liste : dernier contact incorrect");
  check(/Email<span[^>]*>[^<]*\d{2}\/\d{2}/.test(colList), "liste : prochaine action = le mail prévu demain", "liste : prochaine action incorrecte");
  const filterHtml = (await get("/companies", admin)).html.replace(/<!-- -->/g, "");
  check(filterHtml.includes('aria-label="Rechercher un secteur"') && filterHtml.includes("aria-expanded") && filterHtml.includes("Coordonnées"), "filtres : blocs repliables, recherche dans les secteurs, coordonnées regroupées", "filtres : panneau non repliable");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeCol" } } });

  console.log("Liste des entreprises : site, initiales, menus de pertinence et de statut ; secteurs standardisés");
  const listHtml = flatHtml((await get("/companies", admin)).html);
  check(/href="https?:\/\/[^"]+"[^>]*>www\.[a-z0-9.-]+\.[a-z]{2,}</.test(listHtml), "liste : site affiché sous la forme www.exemple.fr", "liste : colonne du site absente");
  check(/aria-label="Assigné à Balthazar"[^>]*>B</.test(listHtml), "liste : « B » pour Balthazar (initiale à la place du nom)", "liste : initiale du responsable absente");
  check(/<select[^>]*aria-label="Pertinence"/.test(listHtml) && /<select[^>]*aria-label="Statut"/.test(listHtml), "liste : menus déroulants pour changer la pertinence et le statut", "liste : menus déroulants absents");
  check(/Ouvrir dans Chrome/.test(listHtml) === false, "liste : le bloc « Ouvrir dans Chrome » n'apparaît que sur sélection", "liste : bloc affiché sans sélection");
  const newForm = flatHtml((await get("/companies/new", admin)).html);
  const sectorMenu = newForm.match(/<select[^>]*name="sector"[^>]*>([\s\S]*?)<\/select>/)?.[1] ?? "";
  check(sectorMenu.includes("Sport &amp; outdoor") && sectorMenu.includes("Mode &amp; accessoires") && !/<input[^>]*name="sector"/.test(newForm), "création : le secteur est un menu déroulant standardisé", "création : menu déroulant des secteurs absent");
  await page("/companies/secteurs", admin, ["Secteurs", "Liste des secteurs"]);
  const secteursAlexis = await get("/companies/secteurs", restricted);
  check(secteursAlexis.status === 307 || secteursAlexis.status === 303, "page Secteurs réservée aux administrateurs", `Secteurs : ${secteursAlexis.status} pour Alexis`);
  const nettoyageAlexis = await get("/companies/nettoyage", restricted);
  check(nettoyageAlexis.status === 307 || nettoyageAlexis.status === 303, "page Nettoyage réservée aux administrateurs", `Nettoyage : ${nettoyageAlexis.status} pour Alexis`);
  const sectorRows = await prisma.company.groupBy({ by: ["sector"], where: { sector: { not: null } } });
  const norm = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const duplicates = Object.values(sectorRows.reduce((acc, r) => ((acc[norm(r.sector)] ??= []).push(r.sector), acc), {})).filter((v) => v.length > 1);
  check(duplicates.length === 0, "secteurs : aucun doublon (casse, accents, « & »)", `secteurs en double : ${JSON.stringify(duplicates)}`);

  console.log("Suivre (clients en démo et après), Tri (ordre, note, concurrent), modèles modifiables");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeSuivi" } } });
  const suivi = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  const dueEntry = (companyId) => ({ companyId, ownerId: suivi.id, type: "CALL", status: "PLANNED", date: new Date(Date.now() - 3600_000) });
  const follow = await prisma.company.create({ data: { name: "SmokeSuivi Client", status: "DEMO_SCHEDULED", assignedToId: suivi.id, contacts: { create: [{ name: "Test Suivi", phone: "01 55 55 55 55", isPrimary: true }] } } });
  const prospect = await prisma.company.create({ data: { name: "SmokeSuivi Prospect", status: "TO_CALL", assignedToId: suivi.id, contacts: { create: [{ name: "Test Prospect", phone: "01 44 44 44 44", isPrimary: true }] } } });
  const followTask = await prisma.calendarEntry.create({ data: dueEntry(follow.id) });
  const prospectTask = await prisma.calendarEntry.create({ data: dueEntry(prospect.id) });
  const inProspecter = flatHtml((await get(`/prospecter?canal=CALL&who=all&focus=${followTask.id}`, admin)).html);
  const prospectQueue = flatHtml((await get(`/prospecter?canal=CALL&who=all&focus=${prospectTask.id}`, admin)).html);
  check(!inProspecter.includes("SmokeSuivi Client") && prospectQueue.includes("SmokeSuivi Prospect"), "client en démo : disparaît de Prospecter (le prospect y reste)", "client en démo encore dans Prospecter");
  const inSuivre = flatHtml((await get(`/suivre?canal=CALL&who=all&focus=${followTask.id}`, admin)).html);
  check(inSuivre.includes("SmokeSuivi Client") && !inSuivre.includes("SmokeSuivi Prospect") && inSuivre.includes(">Clients<"), "client en démo : apparaît dans Clients (pas le prospect)", "client en démo absent de Suivre");
  const overview = flatHtml((await get("/suivre?vue=etapes", admin)).html);
  check(overview.includes("SmokeSuivi Client") && !overview.includes("SmokeSuivi Prospect") && overview.includes("Call de démo planifié"), "Suivre : affiche directement tous les clients par étape", "Suivre : vue d'ensemble incorrecte");
  check(!/Appels\s*<span/.test(overview) && !overview.includes("Ma file") && !overview.includes("Toute l&#x27;équipe") && !overview.includes("Mes clients"), "Suivre : ni files Appels / Mails / LinkedIn, ni « ma file / équipe »", "Suivre : files ou choix ma file / équipe encore affichés");
  check(!/Appels\s*<span/.test(inSuivre) && !inSuivre.includes("Ma file") && inSuivre.includes("Tous les clients"), "Clients (cockpit d'une action) : sans onglets ni choix d'équipe, avec retour aux clients", "Suivre : cockpit avec onglets");
  // Barre d'icônes flottante (maquette « verre fumé ») : les espaces dans l'ordre ; la barre d'outils (recherche, notifications…) en haut du panneau.
  const navHtml = flatHtml((await get("/", admin)).html);
  const rail = navHtml.match(/<nav[^>]*data-testid="rail"[\s\S]*?<\/nav>/)?.[0] ?? "";
  const railOrder = ["Ma journée", "Listes", "Prospecter", "Tri", "Clients", "Relations", "Agenda", "Pilotage", "Gestion"].map((t) => rail.indexOf(`aria-label="${t}"`));
  check(
    railOrder.every((x, i) => x > -1 && (i === 0 || x > railOrder[i - 1])) && /href="\/suivre[^"]*"/.test(rail) && !rail.includes("Entreprises") && navHtml.includes('data-testid="tools-bar"') && navHtml.includes('aria-label="Rechercher"'),
    "barre d'icônes : Ma journée, Listes, Prospecter, Tri, Clients, Relations, Agenda, Pilotage, Gestion ; outils en haut du panneau",
    "barre d'icônes : ordre des espaces ou barre d'outils incorrects"
  );
  check(navHtml.includes('data-testid="history-link"') && !rail.includes("Historique") && !navHtml.includes('aria-label="Raccourcis clavier"'), "Historique : bouton dans la barre du haut, à côté de la sonnette ; plus de bouton raccourcis", "Historique : bouton mal placé");
  await page("/suivre", restricted, ["Clients"]);

  // Aujourd'hui : « Démarrer » ouvre le cockpit de prospection ; les clients en suivi ont leur propre carte (un jour de semaine)
  const todayHtml = flatHtml((await get("/today?who=all", admin)).html);
  if (!WEEKEND) check(/href="\/prospecter\?canal=CALL&(amp;)?jour=\d{4}-\d{2}-\d{2}/.test(todayHtml), "Aujourd'hui : « Lancer la session » ouvre le cockpit de prospection (même écran que Prospecter)", "Aujourd'hui : « Lancer la session » ne mène pas au cockpit");
  const followCard = todayHtml.slice(todayHtml.indexOf("Voir les clients"));
  if (!WEEKEND) check(todayHtml.includes("Voir les clients") && followCard.includes("SmokeSuivi Client") && !todayHtml.slice(0, todayHtml.indexOf("Voir les clients")).includes("SmokeSuivi Client"), "Aujourd'hui : le client en suivi est dans sa carte « Suivi des clients », pas dans les sessions", "Aujourd'hui : client en suivi mal placé");
  const futureDay = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const jourHtml = flatHtml((await get(`/prospecter?canal=CALL&who=all&jour=${futureDay}`, admin)).html);
  check(
    jourHtml.includes('data-testid="later-day"') && !jourHtml.includes("Tâches jusqu"),
    "session d'un jour à venir : ses étapes ne s'ouvrent que ce jour-là (le cycle ne s'avance jamais), la file reste celle d'aujourd'hui",
    "session d'un jour à venir : indication absente ou étapes avancées"
  );
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeSuivi" } } });

  // Dates : raccourcis Demain / Après-demain / La semaine prochaine, et aucune date de serveur figée dans les formulaires
  const calHtml = flatHtml((await get("/calendar", admin)).html);
  check(["Demain", "Après-demain", "La semaine prochaine"].every((l) => calHtml.includes(l)) && !/<input[^>]*type="date"[^>]*value="\d{4}-/.test(calHtml), "calendrier : raccourcis de date, date du jour calculée dans le navigateur", "calendrier : raccourcis absents ou date de serveur figée");

  // Concurrents : Zip Chat et Doofinder proposés, et le concurrent est dans la fiche
  const triCompetitors = flatHtml((await get("/tri", admin)).html);
  check(triCompetitors.includes("Zip Chat") && triCompetitors.includes("Doofinder"), "concurrents : Zip Chat et Doofinder proposés", "concurrents : Zip Chat / Doofinder absents");

  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeOrdre" } } });
  const ordre = async (name, relevance, contacts) =>
    prisma.company.create({ data: { name, relevance, status: "TO_CONTACT", contacts: { create: contacts.map((n, i) => ({ name: n, phone: `01 20 00 00 0${i}`, isPrimary: i === 0 })) } } });
  await ordre("SmokeOrdre B Tres un contact", "VERY", ["Un"]);
  await ordre("SmokeOrdre A Tres sans contact", "VERY", []);
  await ordre("SmokeOrdre C Extreme deux contacts", "EXTREMELY", ["Un", "Deux"]);
  const tri = flatHtml((await get("/tri?mode=contacts", admin)).html);
  const pos = ["SmokeOrdre C Extreme", "SmokeOrdre A Tres", "SmokeOrdre B Tres"].map((n) => tri.indexOf(n));
  const items = tri.match(/"name":"SmokeOrdre [^"]+"/g) ?? [];
  check(items.join("|") === '"name":"SmokeOrdre C Extreme deux contacts"|"name":"SmokeOrdre A Tres sans contact"|"name":"SmokeOrdre B Tres un contact"' || (pos.every((x) => x > -1) && pos[0] < pos[1] && pos[1] < pos[2]), "Tri : pertinence d'abord, puis le moins de contacts", `Tri : ordre incorrect (${items.join(" | ")} / ${pos.join(",")})`);
  check(tri.includes("Ouvrir la fiche complète") && tri.includes("Utilise un concurrent") && tri.includes(">Note<"), "Tri : titre cliquable, case « concurrent » et bouton « Note »", "Tri : titre cliquable / concurrent / note absents");
  const orderCompany = await prisma.company.findFirstOrThrow({ where: { name: "SmokeOrdre A Tres sans contact" } });
  await prisma.company.update({ where: { id: orderCompany.id }, data: { tags: ["concurrent:iAdvize"] } });
  const ficheConcurrent = flatHtml((await get(`/companies/${orderCompany.id}`, admin)).html);
  const listConcurrent = flatHtml((await get("/companies?q=SmokeOrdre", admin)).html);
  check(ficheConcurrent.includes("Concurrent : iAdvize") && listConcurrent.includes("Concurrent : iAdvize"), "concurrent : affiché sur la fiche et dans la liste", "concurrent : non affiché");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeOrdre" } } });

  const gestionHtml = flatHtml((await get("/gestion", admin)).html);
  check(gestionHtml.includes(">Modifier<"), "Gestion : bouton « Modifier » sur les modèles", "Gestion : pas de bouton « Modifier »");

  console.log("Filtres Entreprises : nouveau panneau");
  const panel = await page("/companies?status=TO_CALL&relevance=EXTREMELY", admin, ["Filtres", "Tout effacer", "Filtres actifs", "Statut : À appeler", "Pertinence : Extrêmement", "Pertinence Parcel", "Premier numéro de téléphone", "Adresse email", "Assigné à"]);
  check(/À appeler[\s\S]{0,120}tabular-nums/.test(panel.replace(/<!-- -->/g, "")), "filtres : effectifs affichés sur les pastilles de statut", "filtres : effectifs absents");
  await page("/companies?view=pipeline&status=TO_CALL&phonePrefix=06-07&email=yes", admin, ["Pipeline", "Filtres actifs"]);
  const cleared = await get("/companies", admin);
  check(!cleared.html.includes("Filtres actifs"), "sans filtre : pas de barre de filtres actifs", "filtres actifs affichés sans filtre");

  console.log("Prospecter : un appel ne vise jamais un contact sans numéro");
  {
    const co = await prisma.company.create({
      data: {
        name: "SmokeJoignable",
        status: "TO_CALL",
        relevance: "VERY",
        contacts: { create: [{ name: "Sans Numero", email: "sans@joignable.test", isPrimary: true }, { name: "Avec Numero", phone: "06 12 34 56 78" }] },
      },
      include: { contacts: true },
    });
    const noPhone = co.contacts.find((c) => c.name === "Sans Numero");
    const entry = await prisma.calendarEntry.create({ data: { companyId: co.id, contactId: noPhone.id, type: "CALL", date: new Date() } });
    const html = flatHtml((await get(`/prospecter?canal=CALL&who=all&focus=${entry.id}`, admin)).html);
    const after = await prisma.calendarEntry.findUniqueOrThrow({ where: { id: entry.id }, include: { contact: true } });
    check(after.contact?.name === "Avec Numero" && html.includes("06 12 34 56 78"), "la tâche bascule sur le contact qui a un numéro (écran et base)", `contact visé : ${after.contact?.name}`);
    await prisma.company.delete({ where: { id: co.id } });
  }

  console.log("Profil restreint");
  const landing = await get("/", restricted);
  check(landing.status === 307 || landing.status === 308, "profil restreint : « / » ouvre les Listes (Prospection)", `« / » → ${landing.status}`);
  await page("/listes", restricted, ["À prospecter", "Pipeline", "Entreprises"]);
  await page("/cycle", restricted, ["Cycle de vente", "Meeting booké"]);
  await page("/mon-suivi", restricted, ["Ma journée", WEEKEND ? WEEKEND_NOTE : "À faire maintenant"]);
  await page("/prospecter", restricted, ["Prospecter"]);
  const restrictedReport = await get("/semaine/rapport", restricted);
  const restrictedPdf = await get("/semaine/rapport/pdf", restricted);
  check(restrictedReport.status === 307 && restrictedPdf.status === 403, "profil restreint : pas de compte rendu de la semaine (réservé aux administrateurs)", `${restrictedReport.status} / ${restrictedPdf.status}`);
  await page(`/companies/${company.id}`, restricted, ["Pertinence", "CMS"]);
  const g = await get("/gestion", restricted);
  if (g.status === 307 || g.status === 303 || g.html.includes("NEXT_REDIRECT") || !g.html.includes("Management")) ok("/gestion inaccessible au profil restreint");
  else fail("/gestion accessible au profil restreint");

  console.log("Règles de chargement du profil restreint (Calendrier, Entreprises, Aujourd'hui)");
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeLoad" } } });
  const alexisUser = await prisma.user.findUniqueOrThrow({ where: { name: "alexis" } });
  const balthazarUser = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
  const loadCompany = (name, extra = {}) => prisma.company.create({ data: { name, status: "TO_CALL", relevance: "VERY", contacts: { create: [{ name: "Test Charge", phone: "01 99 99 99 99", isPrimary: true }] }, ...extra } });
  const cMine = await loadCompany("SmokeLoad Mine");
  const cUnowned = await loadCompany("SmokeLoad Unowned");
  const cOther = await loadCompany("SmokeLoad Autre");
  const cLate = await loadCompany("SmokeLoad Retard");
  const entryAt = (companyId, ownerId, offset) =>
    ({ companyId, ownerId, type: "CALL", date: (() => { const d = new Date(); d.setDate(d.getDate() + offset); d.setHours(9, 0, 0, 0); return d; })() });
  await prisma.calendarEntry.createMany({
    data: [
      entryAt(cMine.id, alexisUser.id, 0),
      entryAt(cUnowned.id, null, 0),
      entryAt(cOther.id, balthazarUser.id, 0),
      ...Array.from({ length: 45 }, (_, i) => entryAt(cLate.id, alexisUser.id, -(i + 1))),
    ],
  });
  const count = (html, needle) => (html.match(new RegExp(needle, "g")) ?? []).length;
  const timed = async (path, cookie) => {
    const t = Date.now();
    const r = await get(path, cookie);
    return { ...r, ms: Date.now() - t };
  };

  const aToday = await timed("/today", restricted);
  if (WEEKEND) check(aToday.html.includes(WEEKEND_NOTE) && !aToday.html.includes("SmokeLoad"), "Aujourd'hui (week-end) : aucune tâche pour Alexis", "Aujourd'hui (week-end) : tâches affichées");
  else check(aToday.html.includes("SmokeLoad Mine") && !aToday.html.includes("SmokeLoad Unowned") && !aToday.html.includes("SmokeLoad Autre"), "Aujourd'hui : Alexis ne voit que ses propres tâches (ni sans responsable, ni celles des autres)", "Aujourd'hui : mauvaises tâches chez Alexis");
  const lateShown = count(aToday.html, "SmokeLoad Retard");
  const aAll = await get("/today?retard=tout", restricted);
  const lateAll = count(aAll.html, "SmokeLoad Retard");
  if (!WEEKEND) check(lateShown > 0 && lateShown < lateAll && aToday.html.includes("non affichée"), `Aujourd'hui : retards plafonnés (${lateShown} occurrences contre ${lateAll} en « tout afficher », avec l'explication)`, `Aujourd'hui : retards non plafonnés (${lateShown} / ${lateAll})`);
  if (!WEEKEND) check(lateAll >= 45, "Aujourd'hui : « Tout afficher » montre tous les retards", "Aujourd'hui : retards incomplets avec retard=tout");
  const bToday = await get("/today?retard=tout", admin);
  if (!WEEKEND) check(bToday.html.includes("SmokeLoad Unowned") && bToday.html.includes("SmokeLoad Autre") && !bToday.html.includes("SmokeLoad Mine"), "Aujourd'hui : un administrateur (vue « moi ») garde les tâches sans responsable", "Aujourd'hui : vue administrateur modifiée");
  // L'agenda ne montre plus la prospection du jour (elle est dans Prospecter) : on y vérifie les rendez-vous à heure fixe de chacun.
  await prisma.calendarEntry.createMany({
    data: [cMine.id, cUnowned.id, cOther.id].map((companyId, i) => ({ ...entryAt(companyId, [alexisUser.id, null, balthazarUser.id][i], 0), type: "DEMO" })),
  });
  // Date explicite : le week-end, l'agenda s'ouvre sur la semaine qui vient, sans les tâches du jour.
  const calDay = new Date().toLocaleDateString("sv-SE");
  const aCal = await timed(`/calendar?date=${calDay}`, restricted);
  const aCalAll = await get(`/calendar?who=all&date=${calDay}`, restricted);
  check(aCal.html.includes("SmokeLoad Mine") && !aCal.html.includes("SmokeLoad Unowned") && !aCal.html.includes("SmokeLoad Autre") && !aCalAll.html.includes("SmokeLoad Autre"), "Calendrier : Alexis ne voit que ses tâches (même avec ?who=all)", "Calendrier : tâches d'autres personnes visibles chez Alexis");
  const aCockpit = await get("/prospecter?canal=CALL", restricted);
  check(aCockpit.html.includes("SmokeLoad Mine") && !aCockpit.html.includes("SmokeLoad Unowned"), "Prospecter : Alexis ne voit que ses tâches", "Prospecter : tâches sans responsable chez Alexis");
  const aSession = await fetch(`${BASE}/today/session/call?who=all`, { headers: { cookie: restricted }, redirect: "follow" }).then((r) => r.text());
  check(aSession.includes("SmokeLoad Mine") && !aSession.includes("SmokeLoad Unowned") && !aSession.includes("SmokeLoad Autre"), "Session d'appels lancée depuis Aujourd'hui : Alexis ne voit que ses tâches", "Session : mauvaises tâches chez Alexis");

  // Lecture seule pour Alexis : consulter la liste des entreprises n'écrit rien en base.
  const cSync = await prisma.company.create({ data: { name: "SmokeLoad Sync", status: "TO_CONTACT", contacts: { create: [{ name: "Tel Charge", phone: "06 88 88 88 88", isPrimary: true }] } } });
  const aCompanies = await timed("/companies", restricted);
  check((await prisma.company.findUniqueOrThrow({ where: { id: cSync.id } })).status === "TO_CONTACT", "Entreprises : la consultation par Alexis n'écrit rien en base", "Entreprises : Alexis a déclenché une écriture de statuts");
  check(Math.max(aToday.ms, aCal.ms, aCompanies.ms) < 5000, `chargement d'Alexis : Aujourd'hui ${aToday.ms} ms, Calendrier ${aCal.ms} ms, Entreprises ${aCompanies.ms} ms`, `chargement d'Alexis trop lent : ${aToday.ms}/${aCal.ms}/${aCompanies.ms} ms`);
  await prisma.company.deleteMany({ where: { name: { startsWith: "SmokeLoad" } } });

  await prisma.company.deleteMany({ where: { name: "SmokeDue Cockpit" } });
  console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert");
  process.exitCode = failures ? 1 : 0;
}

main().finally(() => prisma.$disconnect());

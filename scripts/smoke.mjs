// Test de non-régression : parcourt les pages clés du CRM de test (port 3100) avec une session valide
// et vérifie qu'elles répondent sans erreur, et que chaque filtre Entreprises réduit bien les résultats.
// Prérequis : node scripts/testdb.mjs + scripts/dev-test.sh en cours d'exécution.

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
  const m = html.match(/([\d\s  ]+)<!-- --> résultat\(s\)|([\d\s  ]+) résultat\(s\)/);
  const raw = (m?.[1] ?? m?.[2] ?? "").replace(/[\s  ]/g, "");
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
  await page("/", admin, ["Tableau de bord"]);
  const all = await page("/companies", admin, ["Entreprises"]);
  await page("/companies?view=pipeline", admin, ["Pipeline"]);
  await page(`/companies/${company.id}`, admin, [company.name, "Décideur"]);
  await page("/today", admin);
  await page("/today/session/call", admin);
  await page("/today/session/mail", admin);
  await page("/today/session/linkedin", admin);
  await page("/calendar", admin, ["Calendrier"]);
  await page("/produits", admin, ["Produits"]);
  await page("/admin", admin);
  await page("/gestion", admin, ["Gestion"]);
  await page("/companies/duplicates", admin);
  await page("/companies/new", admin);
  await page("/prospecter", admin, ["Prospecter", "Résultat"]);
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

  console.log("Filtres actifs en vert foncé");
  const noFilter = await get("/companies", admin);
  if (noFilter.html.includes("bg-emerald-800")) fail("un filtre est en vert alors qu'aucun n'est activé");
  else ok("aucun filtre actif : rien en vert");
  for (const q of ["status=TO_CALL", "relevance=EXTREMELY", "phonePrefix=06", "email=no"]) {
    const { html } = await get(`/companies?${q}`, admin);
    if (html.includes("bg-emerald-800")) ok(`${q} : filtre en vert foncé`);
    else fail(`${q} : filtre activé mais pas en vert foncé`);
  }

  console.log("Résultats LinkedIn (ordre et couleurs)");
  const li = await page("/prospecter?canal=LINKEDIN&who=all", admin);
  const order = ["À contacter quand demande acceptée", "Message envoyé", "En attente d&#x27;acceptation", "Répondu, intéressé", "Pas intéressé", "Profil introuvable"];
  const positions = order.map((label) => li.indexOf(label.replace("&#x27;", "'")) === -1 ? li.indexOf(label) : li.indexOf(label.replace("&#x27;", "'")));
  if (positions.some((x) => x === -1)) fail(`résultats LinkedIn manquants (${positions.join(",")})`);
  else if (positions.some((x, i) => i > 0 && x < positions[i - 1])) fail(`ordre LinkedIn incorrect (${positions.join(",")})`);
  else ok("ordre : à contacter quand acceptée, message envoyé, en attente, répondu, refus, introuvable");
  if (li.includes("bg-blue-50") && li.includes("bg-slate-100") && li.includes("bg-emerald-50")) ok("couleurs bleu / gris / vert présentes");
  else fail("couleurs des résultats LinkedIn manquantes");

  console.log("Statuts de prospection automatiques (À appeler / En attente)");
  const owner = await prisma.user.findUniqueOrThrow({ where: { name: "balthazar" } });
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
  const cases = [
    { name: "[SMOKE] téléphone", status: "TO_CONTACT", phone: "01 02 03 04 05", entries: [], expect: "TO_CALL" },
    { name: "[SMOKE] sans téléphone", status: "TO_CONTACT", phone: "  ", entries: [], expect: "TO_CONTACT" },
    { name: "[SMOKE] contacté, relance dans 2 jours", status: "TO_CALL", phone: "01 02 03 04 05", entries: [["CALL", -1, "DONE"], ["EMAIL", 2]], expect: "ON_HOLD" },
    { name: "[SMOKE] jamais contacté, appel dans 3 jours", status: "TO_CALL", phone: "01 02 03 04 05", entries: [["CALL", 3]], expect: "TO_CALL" },
    { name: "[SMOKE] relance due aujourd'hui", status: "ON_HOLD", phone: "01 02 03 04 05", entries: [["EMAIL", -2, "DONE"], ["LINKEDIN", 0]], expect: "TO_CALL" },
    { name: "[SMOKE] relance en retard", status: "TO_CALL", phone: "01 02 03 04 05", entries: [["EMAIL", -3, "DONE"], ["EMAIL", -1]], expect: "TO_CALL" },
    { name: "[SMOKE] déjà signé", status: "WON", phone: "01 02 03 04 05", entries: [["CALL", -3, "DONE"], ["CALL", 4]], expect: "WON" },
  ];
  for (const t of cases) {
    const c = await mkCompany(t.name, t.status, t.phone, t.entries);
    await page(`/companies/${c.id}`, admin);
    const now = (await prisma.company.findUniqueOrThrow({ where: { id: c.id } })).status;
    if (now === t.expect) ok(`${t.name} → ${now}`);
    else fail(`${t.name} : ${now} au lieu de ${t.expect}`);
  }
  await prisma.company.deleteMany({ where: { name: { startsWith: "[SMOKE]" } } });

  console.log("Profil restreint");
  await page("/", restricted, ["Tableau de bord"]);
  await page("/prospecter", restricted, ["Prospecter"]);
  await page(`/companies/${company.id}`, restricted, ["Pertinence", "CMS"]);
  const g = await get("/gestion", restricted);
  if (g.status === 307 || g.status === 303 || g.html.includes("NEXT_REDIRECT") || !g.html.includes("Management")) ok("/gestion inaccessible au profil restreint");
  else fail("/gestion accessible au profil restreint");

  console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert");
  process.exitCode = failures ? 1 : 0;
}

main().finally(() => prisma.$disconnect());

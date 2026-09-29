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

  console.log("Profil restreint");
  await page("/", restricted, ["Tableau de bord"]);
  await page("/prospecter", restricted, ["Prospecter"]);
  const g = await get("/gestion", restricted);
  if (g.status === 307 || g.status === 303 || g.html.includes("NEXT_REDIRECT") || !g.html.includes("Management")) ok("/gestion inaccessible au profil restreint");
  else fail("/gestion accessible au profil restreint");

  console.log(failures ? `\n${failures} échec(s)` : "\nTout est vert");
  process.exitCode = failures ? 1 : 0;
}

main().finally(() => prisma.$disconnect());

import { safeFetchText } from "@/lib/safeFetch";
import { normalizeName } from "@/lib/dedupe";

/**
 * Retrouve le SIREN d'une boutique en ligne qu'on ne connaît que par son site :
 * 1. ses mentions légales (obligatoires en France : SIREN, SIRET ou RCS), la source la plus sûre ; jamais celui de l'hébergeur ou de l'agence,
 *    ni celui d'une plateforme (réseau social, place de marché) ; CGV, coordonnées, confidentialité, contact et plan du site sont lus aussi ;
 * 2. sinon une recherche par nom : Pappers si PAPPERS_API_KEY est configurée, sinon l'annuaire officiel (gratuit), limitée au département
 *    de la fiche quand on le connaît. Seul un nom identique (une fois normalisé) est accepté, et seulement s'il est le seul :
 *    mieux vaut pas de SIREN qu'un SIREN d'une autre entreprise.
 */
const ENTREPRISES_API = process.env.ENTREPRISES_API_BASE || "https://recherche-entreprises.api.gouv.fr";
const PAPPERS_API = process.env.PAPPERS_API_BASE || "https://api.pappers.fr/v2";

/** Clé de contrôle d'un SIREN (algorithme de Luhn) : écarte les numéros de téléphone ou de commande pris pour un SIREN. */
export function validSiren(siren: string) {
  if (!/^\d{9}$/.test(siren)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let d = Number(siren[8 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
}

/** Texte qui annonce un tiers juste avant un email, un numéro ou un SIREN (hébergeur, agence qui a fait le site…) : ce ne sont pas ceux de la boutique. */
export const THIRD_PARTY = /h[ée]berg|hosting|cnil|m[ée]diat|webmaster de l'agence|r[ée]alis[ée] par|con[çc]u par|conception|d[ée]velopp[ée] par/i;
/** Texte qui annonce la boutique elle-même : après lui, un tiers cité plus haut ne compte plus. */
const OWNER = /[ée]dit(eur|rice|[ée] par)|propri[ée]taire|exploit[ée]|vendeur/i;
const lastAt = (re: RegExp, s: string) => [...s.matchAll(new RegExp(re.source, "gi"))].pop()?.index ?? -1;

const ENTITIES: Record<string, string> = { nbsp: " ", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", rsquo: "'", apos: "'", amp: "&", quot: '"' };
const decode = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, e: string) => ENTITIES[e.toLowerCase()] ?? m);

/**
 * SIREN cité dans une page : près de « SIREN », « SIRET », « RCS », « RM », « immatriculée », « numéro d'entreprise »… chiffres séparés par des espaces
 * (même insécables, entités HTML comprises), des points ou des tirets ; sinon dans le numéro de TVA intracommunautaire (FR + clé de 2 caractères + SIREN).
 * Celui d'un tiers (hébergeur, agence, médiateur) est écarté, sauf si l'éditeur est annoncé entre les deux.
 */
export function sirenInText(html: string): string | null {
  const text = decode(html);
  const own = (index = 0) => {
    const before = text.slice(Math.max(0, index - 160), index);
    const third = lastAt(THIRD_PARTY, before);
    return third < 0 || lastAt(OWNER, before) > third;
  };
  const near = /(s\.?i\.?r\.?e\.?[nt]|r\.?\s?c\.?\s?s\.?|\brm\b|\brne\b|r[ée]pertoire des m[ée]tiers|immatricul\w*|n(?:um[ée]ro|°)\s*d'entreprise|registration|tax\s?id)[^0-9]{0,80}((?:\d[\s.-]?){9,14})/gi;
  for (const m of text.matchAll(near)) {
    const siren = m[2].replace(/\D/g, "").slice(0, 9);
    if (validSiren(siren) && own(m.index)) return siren;
  }
  for (const m of text.matchAll(/\bFR\s?[0-9A-Z]{2}\s?((?:\d[\s.]?){9})(?!\d)/g)) {
    const siren = m[1].replace(/\D/g, "");
    if (validSiren(siren) && own(m.index)) return siren;
  }
  return null;
}

/** Sites de plateformes (réseaux sociaux, places de marché, annuaires) : leurs mentions légales sont celles de la plateforme, jamais celles de la boutique. */
const PLATFORM = /(^|\.)(facebook|instagram|linkedin|tiktok|twitter|x|youtube|linktr|etsy|amazon|ebay|leboncoin|vinted|cdiscount|fnac|rakuten|manomano|ankorstore|google|pinterest|pagesjaunes|societe|pappers|bit|beacons)\.[a-z.]+$/i;
export const onPlatform = (url: string) => {
  try {
    return PLATFORM.test(new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname);
  } catch {
    return false;
  }
};

/** Pages qui citent l'éditeur du site, les plus sûres d'abord : mentions légales, coordonnées (Shopify), CGV / CGU, puis confidentialité, contact, à propos. */
const PAGE_KINDS = [/mention|l[ée]gal|imprint|impressum/i, /contact-information|coordonn/i, /cgv|cgu|conditions|terms/i, /confidential|privacy|rgpd|donn[ée]es|propos|qui-sommes|about|contact|policies/i];
const kindOf = (s: string) => {
  const i = PAGE_KINDS.findIndex((re) => re.test(s));
  return i < 0 ? null : i;
};

/** Liens d'une page vers ces pages, sur le même site (pas les PDF ni les images). */
function editorLinks(origin: string, html: string) {
  const out: { url: string; rank: number }[] = [];
  for (const [, href, label] of html.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const rank = kindOf(`${href} ${label.replace(/<[^>]+>/g, " ")}`);
    if (rank === null || /\.(pdf|jpe?g|png|gif|webp|zip)(\?|$)/i.test(href)) continue;
    try {
      const url = new URL(href, origin);
      if (url.origin === origin) out.push({ url: url.toString(), rank });
    } catch {}
  }
  return out;
}

const byRank = (pages: { url: string; rank: number }[]) => [...new Set(pages.sort((a, b) => a.rank - b.rank).map((p) => p.url))];

/** Adresses habituelles Shopify, PrestaShop (pages CMS par défaut, avec ou sans /fr), WordPress. */
const USUAL = [
  "/policies/legal-notice",
  "/pages/mentions-legales",
  "/mentions-legales",
  "/mentions-legales/",
  "/fr/mentions-legales",
  "/content/2-mentions-legales",
  "/fr/content/2-mentions-legales",
  "/policies/contact-information",
  "/policies/terms-of-service",
  "/cgv",
  "/pages/cgv",
  "/conditions-generales-de-vente",
  "/content/3-conditions-utilisation",
  "/fr/content/3-conditions-utilisation",
  "/policies/privacy-policy",
  "/politique-de-confidentialite",
];

/** Pages où se trouvent les mentions légales, les CGV et les coordonnées de l'éditeur (liens du site, puis adresses habituelles), les plus sûres d'abord. */
export function legalPages(origin: string, homeHtml: string, max = 12): string[] {
  return byRank([...editorLinks(origin, homeHtml), ...USUAL.map((p) => ({ url: `${origin}${p}`, rank: kindOf(p)! }))]).slice(0, max);
}

/** Pages de l'éditeur listées dans le plan du site (sitemap.xml, et ses sous-plans de pages : Shopify, WordPress). */
async function sitemapPages(origin: string): Promise<{ url: string; rank: number }[]> {
  const locs = async (url: string) => {
    const r = await safeFetchText(url, { timeoutMs: 6000, accept: "application/xml,text/xml;q=0.9,*/*;q=0.8" }).catch(() => null);
    return r && r.status < 400 ? [...r.text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&")) : [];
  };
  const top = await locs(`${origin}/sitemap.xml`);
  const sub = await Promise.all(top.filter((u) => /\.xml/i.test(u) && /page|cms/i.test(u)).slice(0, 3).map(locs));
  return [...top, ...sub.flat()].filter((u) => !/\.xml/i.test(u) && u.startsWith(origin)).flatMap((url) => (kindOf(url) === null ? [] : [{ url, rank: kindOf(url)! }]));
}

/** Page d'accueil : l'adresse de la fiche, sinon avec « www. », sinon en http. */
async function homePage(website: string) {
  let start: URL;
  try {
    start = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
  } catch {
    return null;
  }
  const host = start.host;
  const tries = [start.origin, ...(host.startsWith("www.") ? [] : [`https://www.${host}`]), `http://${host}`];
  for (const url of [...new Set(tries)]) {
    const page = await safeFetchText(url, { timeoutMs: 8000 }).catch(() => null);
    if (page && page.status < 400) return page;
  }
  return null;
}

/**
 * SIREN des pages de l'éditeur du site, en profondeur : page d'accueil, mentions légales, coordonnées, CGV / CGU, confidentialité, contact
 * (liens du site et adresses habituelles), puis les pages du plan du site et celles liées depuis les pages déjà lues ; 6 pages à la fois, 25 s au plus.
 */
async function fromSite(website: string): Promise<string | null> {
  if (onPlatform(website)) return null;
  const home = await homePage(website);
  if (!home || onPlatform(home.url)) return null;
  const onHome = sirenInText(home.text);
  if (onHome) return onHome;
  const origin = new URL(home.url).origin;
  const until = Date.now() + 25_000;
  const tried = new Set([home.url]);
  const read: string[] = [];
  const search = async (urls: string[]) => {
    const todo = urls.filter((u) => !tried.has(u));
    for (let i = 0; i < todo.length && Date.now() < until; i += 6) {
      const chunk = todo.slice(i, i + 6);
      chunk.forEach((u) => tried.add(u));
      const pages = await Promise.all(chunk.map((u) => safeFetchText(u, { timeoutMs: 6000 }).catch(() => null)));
      for (const p of pages) {
        if (!p || p.status >= 400) continue;
        const found = sirenInText(p.text);
        if (found) return found;
        read.push(p.text);
      }
    }
    return null;
  };
  return (await search(legalPages(origin, home.text, 16))) ?? (await search(byRank([...read.flatMap((h) => editorLinks(origin, h)), ...(await sitemapPages(origin))]).slice(0, 12)));
}

/** Un seul résultat dont le nom est exactement celui cherché. */
const exactMatch = (names: string[], candidates: { siren: string; names: (string | null | undefined)[] }[]) => {
  const wanted = new Set(names.map(normalizeName).filter((n) => n.length >= 3));
  const hits = candidates.filter((c) => c.names.some((n) => wanted.has(normalizeName(n))));
  return hits.length === 1 && validSiren(hits[0].siren) ? hits[0].siren : null;
};

/** Trop de requêtes : on s'arrête (rien n'est noté « cherché »), au lieu de conclure à tort qu'il n'y a pas de SIREN. */
const tooMany = (r: Response | null) => {
  if (r?.status === 429) throw new Error("Trop de recherches d'entreprises d'affilée : nouvel essai plus tard");
};
/** Filtre de département des recherches par nom (`&departement=75`) ; vide quand on ne le connaît pas (ou « 20 », la Corse sans 2A / 2B). */
const inDepartment = (department: string | null) => (department ? `&departement=${department}` : "");

async function fromPappers(names: string[], department: string | null): Promise<string | null> {
  const key = process.env.PAPPERS_API_KEY;
  if (!key) return null;
  for (const name of names) {
    const r = await fetch(`${PAPPERS_API}/recherche?api_token=${encodeURIComponent(key)}&q=${encodeURIComponent(name)}&par_page=5${inDepartment(department)}`, { signal: AbortSignal.timeout(9000) }).catch(() => null);
    tooMany(r);
    if (!r?.ok) continue;
    const data = (await r.json().catch(() => null)) as { resultats?: { siren: string; nom_entreprise?: string; denomination?: string; nom_commercial?: string }[] } | null;
    const found = exactMatch(names, (data?.resultats ?? []).map((x) => ({ siren: x.siren, names: [x.nom_entreprise, x.denomination, x.nom_commercial] })));
    if (found) return found;
  }
  return null;
}

async function fromDirectory(names: string[], department: string | null): Promise<string | null> {
  for (const name of names) {
    const r = await fetch(`${ENTREPRISES_API}/search?q=${encodeURIComponent(name)}&per_page=10${inDepartment(department)}`, { signal: AbortSignal.timeout(9000), headers: { accept: "application/json" } }).catch(() => null);
    tooMany(r);
    if (!r?.ok) continue;
    const data = (await r.json().catch(() => null)) as { results?: { siren: string; nom_complet?: string; nom_raison_sociale?: string; siege?: { liste_enseignes?: string[] | null } }[] } | null;
    const found = exactMatch(names, (data?.results ?? []).map((x) => ({ siren: x.siren, names: [x.nom_complet, x.nom_raison_sociale, ...(x.siege?.liste_enseignes ?? [])] })));
    if (found) return found;
  }
  return null;
}

/**
 * SIREN de la boutique et d'où il vient, ou null. `names` : nom de la fiche et nom affiché par le site.
 * `department` : département de la fiche ; la recherche par nom s'y limite (un seul nom identique dans ce département).
 */
export async function findSiren(website: string | null, names: string[], department?: string | null): Promise<{ siren: string; via: "site" | "pappers" | "annuaire" } | null> {
  const fromLegal = website ? await fromSite(website) : null;
  if (fromLegal) return { siren: fromLegal, via: "site" };
  const clean = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 3))].slice(0, 2);
  if (!clean.length) return null;
  const dept = department && /^(0[1-9]|[1-8]\d|9[0-5]|2[AB]|97[1-6])$/.test(department.trim()) ? department.trim() : null;
  const pappers = await fromPappers(clean, dept);
  if (pappers) return { siren: pappers, via: "pappers" };
  const dir = await fromDirectory(clean, dept);
  return dir ? { siren: dir, via: "annuaire" } : null;
}

import { safeFetchText } from "@/lib/safeFetch";
import { normalizeName } from "@/lib/dedupe";

/**
 * Retrouve le SIREN d'une boutique en ligne qu'on ne connaît que par son site :
 * 1. ses mentions légales (obligatoires en France : SIREN, SIRET ou RCS), la source la plus sûre ;
 * 2. sinon une recherche par nom : Pappers si PAPPERS_API_KEY est configurée, sinon l'annuaire officiel (gratuit).
 *    Seul un nom identique (une fois normalisé) est accepté : mieux vaut pas de SIREN qu'un SIREN d'une autre entreprise.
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

/**
 * SIREN cité dans une page : près de « SIREN », « SIRET », « RCS » ou « immatriculée », chiffres séparés par des espaces (même insécables),
 * des points ou des tirets ; sinon dans le numéro de TVA intracommunautaire (FR + clé de 2 caractères + SIREN).
 */
export function sirenInText(html: string): string | null {
  const text = html.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ");
  for (const m of text.matchAll(/(siren|siret|r\.?\s?c\.?\s?s\.?|immatricul\w*)[^0-9]{0,80}((?:\d[\s.\u00a0-]?){9,14})/gi)) {
    const siren = m[2].replace(/\D/g, "").slice(0, 9);
    if (validSiren(siren)) return siren;
  }
  for (const m of text.matchAll(/\bFR\s?[0-9A-Z]{2}\s?((?:\d[\s.\u00a0]?){9})(?!\d)/g)) {
    const siren = m[1].replace(/\D/g, "");
    if (validSiren(siren)) return siren;
  }
  return null;
}

/** Pages où se trouvent les mentions légales et les CGV (liens du site, puis adresses habituelles Shopify, PrestaShop, WordPress). */
export function legalPages(origin: string, homeHtml: string): string[] {
  const linked = [...homeHtml.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
    .filter(([, href, label]) => /mention|legal|l[ée]gal|cgv|conditions/i.test(`${href} ${label}`))
    .map(([, href]) => {
      try {
        return new URL(href, origin).toString();
      } catch {
        return null;
      }
    })
    .filter((u): u is string => !!u && u.startsWith(origin));
  const usual = [
    "/policies/legal-notice",
    "/pages/mentions-legales",
    "/mentions-legales",
    "/mentions-legales/",
    // PrestaShop : pages CMS livrées par défaut (2 = mentions légales, 3 = conditions d'utilisation).
    "/content/2-mentions-legales",
    "/content/3-conditions-utilisation",
    "/policies/terms-of-service",
    "/cgv",
  ].map((p) => `${origin}${p}`);
  return [...new Set([...linked, ...usual])].slice(0, 8);
}

async function fromSite(website: string): Promise<string | null> {
  const origin = (() => {
    try {
      return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).origin;
    } catch {
      return null;
    }
  })();
  if (!origin) return null;
  const home = await safeFetchText(origin, { timeoutMs: 8000 }).catch(() => null);
  if (!home || home.status >= 400) return null;
  const onHome = sirenInText(home.text);
  if (onHome) return onHome;
  for (const url of legalPages(new URL(home.url).origin, home.text)) {
    const page = await safeFetchText(url, { timeoutMs: 6000 }).catch(() => null);
    const found = page && page.status < 400 ? sirenInText(page.text) : null;
    if (found) return found;
  }
  return null;
}

/** Un seul résultat dont le nom est exactement celui cherché. */
const exactMatch = (names: string[], candidates: { siren: string; names: (string | null | undefined)[] }[]) => {
  const wanted = new Set(names.map(normalizeName).filter((n) => n.length >= 3));
  const hits = candidates.filter((c) => c.names.some((n) => wanted.has(normalizeName(n))));
  return hits.length === 1 && validSiren(hits[0].siren) ? hits[0].siren : null;
};

async function fromPappers(names: string[]): Promise<string | null> {
  const key = process.env.PAPPERS_API_KEY;
  if (!key) return null;
  for (const name of names) {
    const r = await fetch(`${PAPPERS_API}/recherche?api_token=${encodeURIComponent(key)}&q=${encodeURIComponent(name)}&par_page=5`, { signal: AbortSignal.timeout(9000) }).catch(() => null);
    if (!r?.ok) continue;
    const data = (await r.json().catch(() => null)) as { resultats?: { siren: string; nom_entreprise?: string; denomination?: string; nom_commercial?: string }[] } | null;
    const found = exactMatch(names, (data?.resultats ?? []).map((x) => ({ siren: x.siren, names: [x.nom_entreprise, x.denomination, x.nom_commercial] })));
    if (found) return found;
  }
  return null;
}

async function fromDirectory(names: string[]): Promise<string | null> {
  for (const name of names) {
    const r = await fetch(`${ENTREPRISES_API}/search?q=${encodeURIComponent(name)}&per_page=10`, { signal: AbortSignal.timeout(9000), headers: { accept: "application/json" } }).catch(() => null);
    if (!r?.ok) continue;
    const data = (await r.json().catch(() => null)) as { results?: { siren: string; nom_complet?: string; nom_raison_sociale?: string; siege?: { liste_enseignes?: string[] | null } }[] } | null;
    const found = exactMatch(names, (data?.results ?? []).map((x) => ({ siren: x.siren, names: [x.nom_complet, x.nom_raison_sociale, ...(x.siege?.liste_enseignes ?? [])] })));
    if (found) return found;
  }
  return null;
}

/** SIREN de la boutique et d'où il vient, ou null. `names` : nom de la fiche et nom affiché par le site. */
export async function findSiren(website: string | null, names: string[]): Promise<{ siren: string; via: "site" | "pappers" | "annuaire" } | null> {
  const fromLegal = website ? await fromSite(website) : null;
  if (fromLegal) return { siren: fromLegal, via: "site" };
  const clean = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 3))].slice(0, 2);
  if (!clean.length) return null;
  const pappers = await fromPappers(clean);
  if (pappers) return { siren: pappers, via: "pappers" };
  const dir = await fromDirectory(clean);
  return dir ? { siren: dir, via: "annuaire" } : null;
}

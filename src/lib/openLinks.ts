import { cleanHref } from "@/lib/format";

/** Ouverture groupée des pages web des entreprises cochées (sites, pages LinkedIn) : sélection des liens et commande pour Chrome. */
export type OpenKind = "website" | "linkedin";
export type OpenLink = { id: string; name: string; url: string; /** Pas de page LinkedIn enregistrée : c'est la recherche LinkedIn qui s'ouvre. */ fallback: boolean };
export type LinkSource = { id: string; name: string; website: string | null; linkedin: string | null };

/** Nombre maximum d'onglets ouverts d'un coup : au-delà, on ouvre la suite d'un nouveau clic. */
export const MAX_TABS = 40;

const isHttp = (u: string) => /^https?:\/\//i.test(u);

export function linkFor(c: LinkSource, kind: OpenKind): OpenLink | null {
  if (kind === "website") {
    if (!c.website?.trim()) return null;
    const url = cleanHref(c.website);
    return isHttp(url) ? { id: c.id, name: c.name, url, fallback: false } : null;
  }
  const own = c.linkedin?.trim();
  if (own) {
    const url = cleanHref(own);
    if (isHttp(url)) return { id: c.id, name: c.name, url, fallback: false };
  }
  return { id: c.id, name: c.name, url: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(c.name)}`, fallback: true };
}

export function buildLinks(companies: LinkSource[], kind: OpenKind) {
  const links: OpenLink[] = [];
  let missing = 0;
  for (const c of companies) {
    const l = linkFor(c, kind);
    if (l) links.push(l);
    else missing++;
  }
  return { links, missing };
}

/** Chrome (et pas Safari) : les autres navigateurs à base de Chromium se reconnaissent à leur propre marque. */
export const isChromeBrowser = (userAgent: string) => /Chrome\//.test(userAgent) && !/Edg\/|OPR\/|SamsungBrowser\//.test(userAgent);

const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** Commande Terminal (macOS) qui ouvre tous les liens dans Google Chrome, quel que soit le navigateur par défaut. */
export const chromeCommand = (urls: string[]) => `open -a "Google Chrome" ${urls.map(shellQuote).join(" ")}`;

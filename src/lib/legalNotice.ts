import { safeFetchText } from "@/lib/safeFetch";
import { legalPages, sirenInText } from "@/lib/sirenFinder";
import { isMobileNumber } from "@/lib/contactPlan";

/**
 * Mentions légales d'un site (page d'accueil en dernier recours) : email et téléphone de l'éditeur, et son SIREN.
 * Ce qui concerne l'hébergeur, la CNIL ou le médiateur est écarté (texte juste avant, ou domaine connu), comme les adresses d'images.
 * Adresses du domaine du site d'abord, mobiles d'abord ; 2 de chaque au plus.
 */
export type LegalNotice = { siren: string | null; emails: string[]; phones: string[]; source: "mentions légales" | "page d'accueil" | null };

/** Domaines d'hébergeurs, de plateformes et d'organismes cités dans les mentions légales, jamais ceux de la boutique. */
const FOREIGN = /(^|\.)(ovh\.(com|net|fr)|ovhcloud\.com|o2switch\.fr|ionos\.(fr|com)|1and1\.fr|gandi\.net|hostinger\.(fr|com)|planethoster\.(com|net)|infomaniak\.(com|ch)|lws\.fr|scaleway\.com|godaddy\.com|shopify\.com|wix\.com|wixpress\.com|squarespace\.com|amazon\.(com|fr)|amazonaws\.com|google\.com|sentry\.io|cnil\.fr|prestashop\.com|wordpress\.(com|org)|woocommerce\.com|example\.(com|fr)|domain\.com|email\.com)$/i;
/** Texte qui annonce un tiers juste avant un email ou un numéro. */
const THIRD_PARTY = /h[ée]berg|hosting|cnil|m[ée]diat|webmaster de l'agence|r[ée]alis[ée] par/i;

const decodeCfEmail = (hex: string) => {
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
};

const toText = (html: string) =>
  html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#64;|&commat;/g, "@")
    .replace(/\s+/g, " ");

const originOf = (website: string) => {
  try {
    return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).origin;
  } catch {
    return null;
  }
};

/** « 06 12 34 56 78 » quel que soit le format trouvé (+33 6…, 0033 6…, 06.12…). */
function frenchPhone(raw: string): string | null {
  let d = raw.replace(/\(0\)/, "").replace(/\D/g, "");
  if (d.startsWith("0033")) d = `0${d.slice(4)}`;
  else if (d.startsWith("33") && d.length === 11) d = `0${d.slice(2)}`;
  return /^0[1-9]\d{8}$/.test(d) ? d.replace(/(\d{2})(?=\d)/g, "$1 ") : null;
}

/** Emails et numéros d'une page, sans ceux d'un tiers (hébergeur…). */
export function contactsIn(html: string, siteHost: string) {
  const text = toText(html)
    .replace(/\s*[[(]\s*(at|arobase)\s*[\])]\s*/gi, "@")
    .replace(/\s*[[(]\s*(dot|point)\s*[\])]\s*/gi, ".");
  const thirdParty = (index: number) => THIRD_PARTY.test(text.slice(Math.max(0, index - 160), index));
  const emails = new Set<string>();
  const addEmail = (e: string, index: number | null) => {
    const v = e.trim().toLowerCase().replace(/[.,;:]+$/, "");
    if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(v) || /\.(png|jpe?g|gif|svg|webp)$/.test(v) || FOREIGN.test(v.split("@")[1])) return;
    if (index !== null && thirdParty(index)) return;
    emails.add(v);
  };
  // Adresses masquées par Cloudflare, liens mailto: (sans contexte : on garde), puis le texte.
  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"|email-protection#([0-9a-f]+)/gi)) addEmail(decodeCfEmail(m[1] ?? m[2]), null);
  for (const m of html.matchAll(/mailto:([^"'?\s>]+)/gi)) addEmail(decodeURIComponent(m[1]), null);
  for (const m of text.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)) addEmail(m[0], m.index ?? 0);

  const phones = new Set<string>();
  for (const m of html.matchAll(/href=["']tel:([^"']+)/gi)) {
    const p = frenchPhone(m[1]);
    if (p) phones.add(p);
  }
  for (const m of text.matchAll(/(?:\+33\s?(?:\(0\)\s?)?|0033\s?|\b0)[1-9](?:[\s.-]?\d{2}){4}\b/g)) {
    const p = frenchPhone(m[0]);
    if (p && !thirdParty(m.index ?? 0)) phones.add(p);
  }
  const own = (e: string) => !!siteHost && e.endsWith(`@${siteHost}`);
  return {
    emails: [...emails].sort((a, b) => Number(own(b)) - Number(own(a))),
    phones: [...phones].sort((a, b) => Number(isMobileNumber(b)) - Number(isMobileNumber(a))),
  };
}

export async function readLegalNotice(website: string): Promise<LegalNotice> {
  const none: LegalNotice = { siren: null, emails: [], phones: [], source: null };
  const start = originOf(website);
  if (!start) return none;
  const home = await safeFetchText(start, { timeoutMs: 8000 }).catch(() => null);
  if (!home || home.status >= 400) return none;
  const origin = new URL(home.url).origin;
  const host = new URL(origin).hostname.replace(/^www\./, "");
  const pages = await Promise.all(legalPages(origin, home.text).map((u) => safeFetchText(u, { timeoutMs: 6000 }).catch(() => null)));
  const legal = pages.filter((p) => p && p.status < 400 && p.url !== home.url).map((p) => p!.text);
  const fromLegal = contactsIn(legal.join("\n"), host);
  const found = fromLegal.emails.length || fromLegal.phones.length ? { ...fromLegal, source: "mentions légales" as const } : { ...contactsIn(home.text, host), source: "page d'accueil" as const };
  return {
    siren: legal.map(sirenInText).find(Boolean) ?? sirenInText(home.text),
    emails: found.emails.slice(0, 2),
    phones: found.phones.slice(0, 2),
    source: found.emails.length || found.phones.length ? found.source : null,
  };
}

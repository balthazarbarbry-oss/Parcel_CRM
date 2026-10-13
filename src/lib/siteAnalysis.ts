import { BlockedUrlError, safeFetchText, type FetchedPage } from "@/lib/safeFetch";
import type { PageText } from "@/lib/shopCategory";
import type { CompanyCms } from "@/generated/prisma";

export type SiteAnalysis = {
  ok: boolean;
  error?: string;
  /** Adresse du site à enregistrer (après redirections, sans chemin). */
  website: string;
  name: string | null;
  cms: CompanyCms | null;
  socials: { linkedin?: string; instagram?: string; facebook?: string };
  catalogue: { productCount: number | null; avgPrice: number | null; source: string; priced: number } | null;
  notes: string[];
  /** Texte de la page d'accueil (titre, descriptions, menus) : sert à deviner la catégorie de la boutique. */
  page?: PageText;
};

const CMS_MARKERS: [CompanyCms, RegExp][] = [
  ["SHOPIFY", /cdn\.shopify\.com|myshopify\.com|Shopify\.(theme|shop|routes)|name="shopify-/i],
  ["WOOCOMMERCE", /woocommerce|wp-content\/plugins\/woo/i],
  ["PRESTASHOP", /name="generator"[^>]*prestashop|content="PrestaShop"|\/modules\/ps_|prestashop\.(com|net)|var prestashop\b/i],
  ["MAGENTO", /Magento_|\/static\/version\d+\/frontend|mage\/cookies|data-mage-init|Mage\.Cookies/i],
  ["BIGCOMMERCE", /cdn\d*\.bigcommerce\.com|bigcommerce\.com\/s-/i],
  ["WIX", /static\.wixstatic\.com|wix\.com\/|X-Wix|_wixCIDX|wixstores/i],
  ["SQUARESPACE", /static1\.squarespace\.com|squarespace-cdn|Squarespace\./i],
];

const CMS_LABELS: Record<CompanyCms, string> = {
  SHOPIFY: "Shopify", PRESTASHOP: "PrestaShop", WOOCOMMERCE: "WooCommerce", MAGENTO: "Magento",
  BIGCOMMERCE: "BigCommerce", WIX: "Wix", SQUARESPACE: "Squarespace", OTHER: "Autre",
};
export const cmsLabel = (c: CompanyCms) => CMS_LABELS[c];

function detectCms(html: string, headers: Headers): CompanyCms | null {
  const headerText = [...headers.entries()].map(([k, v]) => `${k}: ${v}`).join("\n");
  if (/x-shopid|x-shopify/i.test(headerText)) return "SHOPIFY";
  if (/x-wix-/i.test(headerText)) return "WIX";
  for (const [cms, re] of CMS_MARKERS) if (re.test(html)) return cms;
  return null;
}

const meta = (html: string, prop: string) =>
  html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, "i"))?.[1] ??
  html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, "i"))?.[1] ??
  null;

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ").trim();

function siteName(html: string): string | null {
  const og = meta(html, "og:site_name");
  if (og) return decode(og);
  const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  if (!title) return null;
  const parts = decode(title).split(/\s+[|–—·-]\s+/).map((p) => p.trim()).filter(Boolean);
  // « Accueil | Casambu » : on garde le morceau qui ressemble à une marque (le plus court non générique).
  const brand = parts.filter((p) => !/^(accueil|home|boutique|shop|bienvenue|welcome)$/i.test(p)).sort((a, b) => a.length - b.length)[0];
  return brand ?? null;
}

function socialLinks(html: string) {
  const out: SiteAnalysis["socials"] = {};
  for (const m of html.matchAll(/href=["'](https?:\/\/(?:[a-z]{2,3}\.)?(?:www\.)?(linkedin|instagram|facebook)\.com\/[^"'#?\s]+)[^"']*["']/gi)) {
    const [, url, network] = m;
    const path = url.split(".com/")[1] ?? "";
    if (/^(sharer|share|intent|plugins|dialog|p\/|reel|explore|tr|login|policies|legal|help|hashtag)/i.test(path)) continue;
    const key = network.toLowerCase() as "linkedin" | "instagram" | "facebook";
    if (key === "linkedin" && !/^(company|school)\//i.test(path)) continue;
    if (!out[key]) out[key] = url.replace(/^http:/, "https:").replace(/\/$/, "");
  }
  return out;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round2 = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);

async function shopifyCatalogue(origin: string) {
  const prices: number[] = [];
  let count = 0;
  for (let page = 1; page <= 6; page++) {
    const r = await safeFetchText(`${origin}/products.json?limit=250&page=${page}`, { timeoutMs: 7000, maxBytes: 6_000_000, accept: "application/json" }).catch(() => null);
    if (!r || r.status !== 200) break;
    let products: { variants?: { price?: string }[] }[] = [];
    try {
      products = (JSON.parse(r.text) as { products?: typeof products }).products ?? [];
    } catch {
      break;
    }
    count += products.length;
    for (const p of products) {
      const price = Number(p.variants?.[0]?.price);
      if (Number.isFinite(price) && price > 0) prices.push(price);
    }
    if (products.length < 250) break;
  }
  return count ? { productCount: count, avgPrice: round2(mean(prices)), source: "Shopify", priced: prices.length } : null;
}

async function wooCatalogue(origin: string) {
  const r = await safeFetchText(`${origin}/wp-json/wc/store/v1/products?per_page=100&page=1`, { timeoutMs: 7000, maxBytes: 4_000_000, accept: "application/json" }).catch(() => null);
  if (!r || r.status !== 200) return null;
  let products: { prices?: { price?: string; currency_minor_unit?: number } }[] = [];
  try {
    products = JSON.parse(r.text);
  } catch {
    return null;
  }
  const total = Number(r.headers.get("x-wp-total")) || products.length;
  const prices = products
    .map((p) => Number(p.prices?.price) / 10 ** (p.prices?.currency_minor_unit ?? 2))
    .filter((n) => Number.isFinite(n) && n > 0);
  return total ? { productCount: total, avgPrice: round2(mean(prices)), source: "WooCommerce", priced: prices.length } : null;
}

const locs = (xml: string) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => decode(m[1]));

/** Prix lu sur une fiche produit : données structurées (JSON-LD, microdonnées) ou balises Open Graph. */
function priceFromProductPage(html: string): number | null {
  const candidates = [
    ...html.matchAll(/"@type"\s*:\s*"Product"[\s\S]{0,4000}?"price"\s*:\s*"?(\d+(?:[.,]\d+)?)"?/gi),
    ...html.matchAll(/(?:product:price:amount|og:price:amount)["'][^>]*content=["'](\d+(?:[.,]\d+)?)/gi),
    ...html.matchAll(/itemprop=["']price["'][^>]*content=["'](\d+(?:[.,]\d+)?)/gi),
  ];
  for (const m of candidates) {
    const n = Number(m[1].replace(",", "."));
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

/** Catalogue d'un site quelconque (PrestaShop, Magento…) : nombre de produits d'après les plans de site, prix d'après un échantillon de fiches. */
async function sitemapCatalogue(origin: string) {
  const root = await safeFetchText(`${origin}/sitemap.xml`, { timeoutMs: 7000, maxBytes: 3_000_000, accept: "application/xml,text/xml,*/*" }).catch(() => null);
  if (!root || root.status !== 200 || !/<(urlset|sitemapindex)/i.test(root.text)) return null;
  let urls: string[] = [];
  if (/<sitemapindex/i.test(root.text)) {
    const children = locs(root.text).filter((u) => /product|produit|catalog|shop|boutique/i.test(u) && !/categor|collection|blog|page|image|cms/i.test(u)).slice(0, 5);
    const parts = await Promise.all(children.map((u) => safeFetchText(u, { timeoutMs: 7000, maxBytes: 4_000_000, accept: "application/xml,text/xml,*/*" }).catch(() => null)));
    for (const p of parts) if (p && p.status === 200) urls.push(...locs(p.text).filter((u) => !/\.(jpe?g|png|webp|gif)(\?|$)/i.test(u)));
  } else {
    urls = locs(root.text).filter((u) => /product|produit|\/p\/|-p\d+/i.test(u));
  }
  if (!urls.length) return null;
  const step = Math.max(1, Math.floor(urls.length / 10));
  const sample = urls.filter((_, i) => i % step === 0).slice(0, 10);
  const pages = await Promise.all(sample.map((u) => safeFetchText(u, { timeoutMs: 6000, maxBytes: 700_000 }).catch(() => null)));
  const prices = pages.map((p) => (p && p.status === 200 ? priceFromProductPage(p.text) : null)).filter((n): n is number => n != null);
  return { productCount: urls.length, avgPrice: prices.length >= 3 ? round2(mean(prices)) : null, source: "plan de site", priced: prices.length };
}

const entity = (s: string) =>
  decode(s.replace(/&([a-z])(?:acute|grave|circ|cedil|uml|tilde|ring);/gi, "$1").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))));

/** Ce que la page d'accueil dit du catalogue : titre et descriptions (head), puis intitulés de menu et de titres (body). Pied de page, scripts et styles sont écartés. */
export function pageText(html: string): PageText {
  const strip = (x: string) => entity(x.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const head = [html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1], meta(html, "description"), meta(html, "keywords"), meta(html, "og:title"), meta(html, "og:description")]
    .filter(Boolean)
    .map((t) => entity(t!))
    .join(" ");
  const clean = html.replace(/<(script|style|noscript|footer|svg|template)\b[\s\S]*?<\/\1>/gi, " ");
  const body = [...clean.matchAll(/<(a|h1|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map((m) => strip(m[2]))
    .filter((t) => t.length > 2 && t.length < 60)
    .slice(0, 150)
    .join(" ");
  return { head, body };
}

/** Page d'accueil d'un site : https puis http quand l'adresse est collée sans protocole. */
async function fetchHome(input: string): Promise<{ home: FetchedPage; start: URL } | { error: string; website: string }> {
  const typed = input.trim();
  const candidates = /^https?:\/\//i.test(typed) ? [typed] : [`https://${typed}`, `http://${typed}`];
  let start: URL | null = null;
  for (const candidate of candidates) {
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      return { error: "Lien de site invalide", website: input };
    }
    start = url;
    try {
      return { home: await safeFetchText(url.origin, { timeoutMs: 9000 }), start: url };
    } catch (e) {
      if (e instanceof BlockedUrlError) return { error: e.message, website: url.origin };
    }
  }
  return { error: "Site injoignable", website: start?.origin ?? input };
}

/** Texte de la page d'accueil seul (pas de catalogue, une seule requête) ; null si le site ne répond pas. */
export async function readSitePage(input: string): Promise<PageText | null> {
  const got = await fetchHome(input);
  return "error" in got || got.home.status >= 400 ? null : pageText(got.home.text);
}

/**
 * Analyse un site e-commerce : nom de la marque, CMS, réseaux sociaux et catalogue (nombre de produits, prix moyen).
 * Ne lit que des pages publiques, avec des délais courts ; ne plante jamais (renvoie ok: false avec la raison).
 */
export async function analyzeSite(input: string): Promise<SiteAnalysis> {
  const empty = (error: string, website = input): SiteAnalysis => ({ ok: false, error, website, name: null, cms: null, socials: {}, catalogue: null, notes: [] });
  const got = await fetchHome(input);
  if ("error" in got) return empty(got.error, got.website);
  const { home, start } = got;
  if (home.status >= 400) return empty(`Le site répond avec une erreur (${home.status})`, start.origin);

  const origin = new URL(home.url).origin;
  const cms = detectCms(home.text, home.headers);
  const notes: string[] = [];
  let catalogue: SiteAnalysis["catalogue"] = null;
  try {
    if (cms === "SHOPIFY") catalogue = await shopifyCatalogue(origin);
    else if (cms === "WOOCOMMERCE") catalogue = await wooCatalogue(origin);
    if (!catalogue) catalogue = await sitemapCatalogue(origin);
  } catch (e) {
    notes.push(e instanceof Error ? e.message : "Catalogue illisible");
  }
  if (!catalogue) notes.push("Catalogue non lisible automatiquement (à renseigner à la main).");
  else if (catalogue.avgPrice == null) notes.push("Nombre de produits trouvé, mais aucun prix lisible : prix moyen à renseigner.");

  return { ok: true, website: origin, name: siteName(home.text), cms, socials: socialLinks(home.text), catalogue, notes, page: pageText(home.text) };
}

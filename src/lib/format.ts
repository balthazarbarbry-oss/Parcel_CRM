/** Adresse lisible : sans protocole, « www », paramètres de suivi ni barre finale (misterchrono.com/?srsltid=… → misterchrono.com). */
export function shortUrl(u: string): string {
  return u.trim().replace(/^https?:\/\/(www\.)?/i, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
}

const TRACKING_PARAM = /^(utm_|srsltid$|gclid$|fbclid$|msclkid$|mc_|_hs)/i;

/** Lien à ouvrir : protocole ajouté s'il manque, paramètres de suivi (utm_, srsltid, gclid…) retirés. */
export function cleanHref(u: string): string {
  const raw = u.trim();
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    for (const key of [...url.searchParams.keys()]) if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return withScheme;
  }
}

/** Numéro français lisible (06 12 34 56 78, +33 6 12 34 56 78) ; tout autre format est laissé tel quel. */
export function formatPhone(phone: string): string {
  const raw = phone.trim();
  if (/[^\d\s.+()-]/.test(raw)) return raw;
  const d = raw.replace(/[^\d+]/g, "");
  if (/^0\d{9}$/.test(d)) return d.replace(/(\d{2})(?=\d)/g, "$1 ");
  if (/^\+33\d{9}$/.test(d)) return `+33 ${d[3]} ${d.slice(4).replace(/(\d{2})(?=\d)/g, "$1 ")}`;
  return raw;
}

export const euros = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;

export const shortRevenue = (n: number): string =>
  n < 0 ? `−${shortRevenue(-n)}` : n >= 1e6 ? `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M€` : n >= 1e3 ? `${Math.round(n / 1e3)} k€` : euros(n);

/** Adresse d'un site sous la forme « www.exemple.fr » (sans protocole, chemin ni paramètres de suivi). */
export function wwwHost(u: string): string {
  try {
    return `www.${new URL(cleanHref(u)).hostname.replace(/^www\./i, "")}`;
  } catch {
    return shortUrl(u);
  }
}

/** Message d'une erreur attrapée : en production, Next.js remplace celui d'une action serveur par un texte anglais générique. */
export function errorText(e: unknown, fallback: string) {
  const message = e instanceof Error ? e.message : "";
  return !message || /Server Components|Minified React error/.test(message) ? fallback : message;
}

/** Chiffre d'affaires et résultat net de la fiche (ceux qui sont connus) : intitulé et montant court avec l'année. */
export function moneyFacts(c: { revenue: number | null; revenueYear?: string | null; netIncome?: number | null; netIncomeYear?: string | null }): [string, string][] {
  const out: [string, string][] = [];
  if (c.revenue != null) out.push(["Chiffre d'affaires", `${shortRevenue(c.revenue)}${c.revenueYear ? ` (${c.revenueYear})` : ""}`]);
  if (c.netIncome != null) out.push(["Résultat net", `${shortRevenue(c.netIncome)}${c.netIncomeYear ? ` (${c.netIncomeYear})` : ""}`]);
  return out;
}

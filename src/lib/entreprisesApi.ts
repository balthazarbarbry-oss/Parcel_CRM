/**
 * Fiche d'une entreprise française à partir de son SIREN, via l'API publique « Recherche d'entreprises » (data.gouv.fr, gratuite, sans clé) ;
 * si elle n'a rien pour ce SIREN, ou pas de CA, via l'API Pappers quand la clé PAPPERS_API_KEY est configurée.
 */
const API_BASE = process.env.ENTREPRISES_API_BASE || "https://recherche-entreprises.api.gouv.fr";
const PAPPERS_API = process.env.PAPPERS_API_BASE || "https://api.pappers.fr/v2";

/** Commissaire aux comptes (titulaire, suppléant) : l'annuaire et Pappers le listent parmi les dirigeants, mais ce n'est pas un interlocuteur. */
const AUDITOR_ROLE = /commissaires?\s+aux?\s+comptes?/i;

type PappersCompany = {
  siren?: string;
  nom_entreprise?: string;
  denomination?: string;
  code_naf?: string;
  tranche_effectif?: string;
  siege?: { adresse_ligne_1?: string; code_postal?: string; ville?: string };
  finances?: { annee?: number; chiffre_affaires?: number | null; resultat?: number | null }[];
  representants?: { nom?: string; prenom?: string; nom_complet?: string; qualite?: string; personne_morale?: boolean }[];
};

/** La même fiche lue sur Pappers (entreprise absente de l'annuaire officiel, ou annuaire en panne) ; null sans clé ou sans résultat. */
async function lookupPappers(siren: string): Promise<SirenLookup | null> {
  const key = process.env.PAPPERS_API_KEY;
  if (!key) return null;
  const res = await fetch(`${PAPPERS_API}/entreprise?api_token=${encodeURIComponent(key)}&siren=${siren}`, { signal: AbortSignal.timeout(9000) }).catch(() => null);
  if (!res?.ok) return null;
  const p = (await res.json().catch(() => null)) as PappersCompany | null;
  if (!p?.siren) return null;
  const naf = (p.code_naf ?? "").trim();
  const years = [...(p.finances ?? [])].filter((f) => f.annee).sort((a, b) => (b.annee ?? 0) - (a.annee ?? 0));
  const ca = years.find((f) => typeof f.chiffre_affaires === "number");
  const net = years.find((f) => typeof f.resultat === "number");
  const fields: SirenLookup["fields"] = {
    name: tidy(p.nom_entreprise ?? p.denomination),
    legalName: tidy(p.denomination ?? p.nom_entreprise),
    siren: p.siren,
    naf,
    sector: sectorOfNaf(naf),
    size: (p.tranche_effectif ?? "").trim(),
    address: tidy(p.siege?.adresse_ligne_1),
    postalCode: p.siege?.code_postal ?? "",
    city: tidy(p.siege?.ville),
    revenue: ca ? String(ca.chiffre_affaires) : "",
    revenueYear: ca ? String(ca.annee) : "",
    netIncome: net ? String(net.resultat) : "",
    netIncomeYear: net ? String(net.annee) : "",
  };
  const people = (p.representants ?? [])
    .sort((a, b) => Number(!b.personne_morale) - Number(!a.personne_morale))
    .map((r) => ({ name: tidy(r.personne_morale ? (r.nom_complet ?? r.nom) : `${(r.prenom ?? "").split(/[\s,]+/)[0]} ${r.nom ?? ""}`), role: (r.qualite ?? "").trim(), physical: !r.personne_morale }))
    .filter((x) => x.name && !AUDITOR_ROLE.test(x.role));
  return { siren: p.siren, fields: Object.fromEntries(Object.entries(fields).filter(([, v]) => v)) as SirenLookup["fields"], people };
}

/** SIREN contenu dans un lien Pappers (…/entreprise/nom-900315151), un lien d'annuaire, ou collé tel quel (SIREN ou SIRET). */
export function extractSiren(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const digitsOnly = raw.replace(/[\s.]/g, "");
  if (/^\d{9}$/.test(digitsOnly)) return digitsOnly;
  if (/^\d{14}$/.test(digitsOnly)) return digitsOnly.slice(0, 9);
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const path = decodeURIComponent(url.pathname).replace(/\.html?$/i, "").replace(/\/$/, "");
    const m = path.match(/(\d{14}|\d{9})$/);
    if (m) return m[1].slice(0, 9);
  } catch {}
  return null;
}

const SIZES: Record<string, string> = {
  "00": "0 salarié", "01": "1-2", "02": "3-5", "03": "6-9", "11": "10-19", "12": "20-49", "21": "50-99", "22": "100-199",
  "31": "200-249", "32": "250-499", "41": "500-999", "42": "1 000-1 999", "51": "2 000-4 999", "52": "5 000-9 999", "53": "10 000+",
};

/**
 * Secteurs standard du CRM déduits du code NAF : commerce de détail, mais aussi fabrication et commerce de gros (marques qui vendent en ligne).
 * 47.91 (vente à distance) ne dit rien des produits : le secteur se déduit alors du site.
 */
const NAF_SECTORS: [RegExp, string][] = [
  [/^(47\.7[12]|14\.|15\.|46\.4[12]|46\.16)/, "Mode & accessoires"],
  [/^(47\.77|32\.1[23]|26\.52|46\.48)/, "Bijoux & montres"],
  [/^(47\.64|32\.30|30\.92)/, "Sport & outdoor"],
  [/^(47\.5[39]|31\.0|13\.92|23\.41|46\.4[47]|46\.15)/, "Maison & déco"],
  [/^(47\.52|46\.7[34])/, "Bricolage & jardin"],
  [/^(47\.75|20\.42|46\.45|96\.02)/, "Beauté & cosmétique"],
  [/^(47\.4|26\.[1-4]|27\.5|46\.43|46\.5[12])/, "High-tech & électronique"],
  [/^(47\.(2|11)|10\.|11\.|01\.2[1-8]|46\.3)/, "Alimentation & boissons"],
  [/^(47\.6[1235]|32\.[24]0|58\.11)/, "Culture, jeux & loisirs"],
  [/^(47\.7[34]|21\.|32\.50|46\.46)/, "Santé & bien-être"],
];

/** Secteur standard d'un code NAF (« 14.13Z » → « Mode & accessoires ») ; vide quand le code ne dit rien des produits. */
export const sectorOfNaf = (naf: string | null | undefined) => NAF_SECTORS.find(([re]) => re.test((naf ?? "").trim()))?.[1] ?? "";

/** Met en forme un nom écrit tout en majuscules (« CASAMBU » → « Casambu »). */
function tidy(s: string | null | undefined): string {
  const v = (s ?? "").trim();
  if (!v) return "";
  if (v !== v.toUpperCase()) return v;
  return v.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

export type SirenLookup = {
  siren: string;
  /** netIncome / netIncomeYear : résultat net de la dernière année publiée (avec ou sans chiffre d'affaires publié). */
  fields: Partial<Record<"name" | "legalName" | "siren" | "naf" | "sector" | "size" | "address" | "postalCode" | "city" | "revenue" | "revenueYear" | "netIncome" | "netIncomeYear", string>>;
  /** Dirigeants (personnes physiques d'abord), pour préremplir le premier contact. */
  people: { name: string; role: string; /** Personne physique (pas une société dirigeante). */ physical: boolean }[];
};

type ApiResult = {
  siren: string;
  nom_complet?: string;
  nom_raison_sociale?: string;
  activite_principale?: string;
  tranche_effectif_salarie?: string;
  categorie_entreprise?: string;
  siege?: {
    numero_voie?: string; type_voie?: string; libelle_voie?: string; complement_adresse?: string;
    adresse?: string; code_postal?: string; libelle_commune?: string; activite_principale?: string;
  };
  dirigeants?: { nom?: string; prenoms?: string; qualite?: string; type_dirigeant?: string; denomination?: string }[];
  finances?: Record<string, { ca?: number | null; resultat_net?: number | null }>;
};

export async function lookupSiren(siren: string): Promise<SirenLookup | null> {
  const res = await fetch(`${API_BASE}/search?q=${encodeURIComponent(siren)}&per_page=1`, { signal: AbortSignal.timeout(9000), headers: { accept: "application/json" } }).catch(() => null);
  if (!res?.ok) {
    // Annuaire en panne : Pappers prend le relais ; sans lui, l'erreur remonte (la recherche repassera plus tard).
    const viaPappers = await lookupPappers(siren);
    if (viaPappers) return viaPappers;
    throw new Error(`L'annuaire des entreprises ne répond pas (${res?.status ?? "injoignable"})`);
  }
  const data = (await res.json()) as { results?: ApiResult[] };
  const r = data.results?.find((x) => x.siren === siren);
  // Absente de l'annuaire officiel (entreprise non diffusible, très récente…) : on demande à Pappers.
  if (!r) return lookupPappers(siren);

  const siege = r.siege ?? {};
  const street = [siege.numero_voie, siege.type_voie, siege.libelle_voie].filter(Boolean).join(" ");
  const address = tidy(street || (siege.adresse ?? "").replace(new RegExp(`\\s*${siege.code_postal ?? ""}\\s*${siege.libelle_commune ?? ""}\\s*$`, "i"), ""));
  const naf = r.activite_principale ?? siege.activite_principale ?? "";
  const latest = (key: "ca" | "resultat_net") => Object.entries(r.finances ?? {}).filter(([, v]) => typeof v?.[key] === "number").sort(([a], [b]) => Number(b) - Number(a))[0];
  const years = latest("ca");
  const net = latest("resultat_net");
  const size = SIZES[r.tranche_effectif_salarie ?? ""];
  const fields: SirenLookup["fields"] = {
    name: tidy(r.nom_complet ?? r.nom_raison_sociale),
    legalName: tidy(r.nom_raison_sociale ?? r.nom_complet),
    siren: r.siren,
    naf,
    sector: sectorOfNaf(naf),
    size: size ? `${size}${r.categorie_entreprise ? ` · ${r.categorie_entreprise}` : ""}` : "",
    address,
    postalCode: siege.code_postal ?? "",
    city: tidy(siege.libelle_commune),
    revenue: years ? String(years[1].ca) : "",
    revenueYear: years ? years[0] : "",
    netIncome: net ? String(net[1].resultat_net) : "",
    netIncomeYear: net ? net[0] : "",
  };
  // Pas de CA dans l'annuaire : Pappers (clé configurée) l'a parfois. Son CA prime, avec son résultat net (même année) ; sinon son résultat net, si l'annuaire n'en a pas.
  if (!years) {
    const p = (await lookupPappers(r.siren))?.fields;
    if (p?.revenue) Object.assign(fields, { revenue: p.revenue, revenueYear: p.revenueYear, ...(p.netIncome ? { netIncome: p.netIncome, netIncomeYear: p.netIncomeYear } : {}) });
    else if (!net && p?.netIncome) Object.assign(fields, { netIncome: p.netIncome, netIncomeYear: p.netIncomeYear });
  }
  const people = (r.dirigeants ?? [])
    .filter((d) => d.nom || d.denomination)
    .sort((a, b) => Number(b.type_dirigeant === "personne physique") - Number(a.type_dirigeant === "personne physique"))
    .map((d) => ({
      name: d.type_dirigeant === "personne physique" ? tidy(`${(d.prenoms ?? "").split(/[\s,]+/)[0] ?? ""} ${d.nom ?? ""}`) : tidy(d.denomination),
      role: (d.qualite ?? "").trim(),
      physical: d.type_dirigeant === "personne physique",
    }))
    .filter((p) => p.name && !AUDITOR_ROLE.test(p.role));
  return { siren: r.siren, fields: Object.fromEntries(Object.entries(fields).filter(([, v]) => v)) as SirenLookup["fields"], people };
}

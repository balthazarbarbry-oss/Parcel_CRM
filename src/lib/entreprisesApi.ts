/**
 * Fiche d'une entreprise française à partir de son SIREN, via l'API publique « Recherche d'entreprises » (data.gouv.fr, gratuite, sans clé).
 * Le lien Pappers sert uniquement à retrouver le SIREN : Pappers lui-même n'est jamais interrogé.
 */
const API_BASE = process.env.ENTREPRISES_API_BASE || "https://recherche-entreprises.api.gouv.fr";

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

/** Secteurs standard du CRM déduits du code NAF du commerce de détail (suggestion, à corriger si besoin). */
const NAF_SECTORS: [RegExp, string][] = [
  [/^47\.7[12]/, "Mode & accessoires"],
  [/^47\.77/, "Bijoux & montres"],
  [/^47\.64/, "Sport & outdoor"],
  [/^47\.5[39]/, "Maison & déco"],
  [/^47\.52/, "Bricolage & jardin"],
  [/^47\.75/, "Beauté & cosmétique"],
  [/^47\.4/, "High-tech & électronique"],
  [/^47\.(2|11)/, "Alimentation & boissons"],
  [/^47\.6[1235]/, "Culture, jeux & loisirs"],
  [/^47\.74/, "Santé & bien-être"],
];

/** Met en forme un nom écrit tout en majuscules (« CASAMBU » → « Casambu »). */
function tidy(s: string | null | undefined): string {
  const v = (s ?? "").trim();
  if (!v) return "";
  if (v !== v.toUpperCase()) return v;
  return v.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

export type SirenLookup = {
  siren: string;
  /** netIncome / netIncomeYear : résultat net de la dernière année publiée, seulement quand aucun chiffre d'affaires n'est publié. */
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
  const res = await fetch(`${API_BASE}/search?q=${encodeURIComponent(siren)}&per_page=1`, { signal: AbortSignal.timeout(9000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`L'annuaire des entreprises ne répond pas (${res.status})`);
  const data = (await res.json()) as { results?: ApiResult[] };
  const r = data.results?.find((x) => x.siren === siren);
  if (!r) return null;

  const siege = r.siege ?? {};
  const street = [siege.numero_voie, siege.type_voie, siege.libelle_voie].filter(Boolean).join(" ");
  const address = tidy(street || (siege.adresse ?? "").replace(new RegExp(`\\s*${siege.code_postal ?? ""}\\s*${siege.libelle_commune ?? ""}\\s*$`, "i"), ""));
  const naf = r.activite_principale ?? siege.activite_principale ?? "";
  const latest = (key: "ca" | "resultat_net") => Object.entries(r.finances ?? {}).filter(([, v]) => typeof v?.[key] === "number").sort(([a], [b]) => Number(b) - Number(a))[0];
  const years = latest("ca");
  // Pas de chiffre d'affaires publié : le résultat net, sinon rien.
  const net = years ? undefined : latest("resultat_net");
  const size = SIZES[r.tranche_effectif_salarie ?? ""];
  const fields: SirenLookup["fields"] = {
    name: tidy(r.nom_complet ?? r.nom_raison_sociale),
    legalName: tidy(r.nom_raison_sociale ?? r.nom_complet),
    siren: r.siren,
    naf,
    sector: NAF_SECTORS.find(([re]) => re.test(naf))?.[1] ?? "",
    size: size ? `${size}${r.categorie_entreprise ? ` · ${r.categorie_entreprise}` : ""}` : "",
    address,
    postalCode: siege.code_postal ?? "",
    city: tidy(siege.libelle_commune),
    revenue: years ? String(years[1].ca) : "",
    revenueYear: years ? years[0] : "",
    netIncome: net ? String(net[1].resultat_net) : "",
    netIncomeYear: net ? net[0] : "",
  };
  const people = (r.dirigeants ?? [])
    .filter((d) => d.nom || d.denomination)
    .sort((a, b) => Number(b.type_dirigeant === "personne physique") - Number(a.type_dirigeant === "personne physique"))
    .map((d) => ({
      name: d.type_dirigeant === "personne physique" ? tidy(`${(d.prenoms ?? "").split(/[\s,]+/)[0] ?? ""} ${d.nom ?? ""}`) : tidy(d.denomination),
      role: (d.qualite ?? "").trim(),
      physical: d.type_dirigeant === "personne physique",
    }))
    .filter((p) => p.name);
  return { siren: r.siren, fields: Object.fromEntries(Object.entries(fields).filter(([, v]) => v)) as SirenLookup["fields"], people };
}

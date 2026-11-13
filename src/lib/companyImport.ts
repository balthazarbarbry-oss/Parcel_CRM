import ExcelJS from "exceljs";
import { parseCsv } from "@/lib/csv";
import { pipelineStatusLabels } from "@/lib/labels";
import { looksLikeUrl, nameFromDomain } from "@/lib/dedupe";

/**
 * Lecture d'un fichier d'entreprises à importer (Excel .xlsx ou CSV) : les en-têtes usuels, en français comme en anglais
 * (« Entreprise », « Site web », « Email »…, ou ceux de l'export du CRM), sont ramenés aux colonnes de l'import.
 */

const norm = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const ALIASES: Record<string, string[]> = {
  name: ["entreprise", "nom", "nom entreprise", "nom de l entreprise", "societe", "company", "company name", "marque", "boutique", "enseigne"],
  legal_name: ["raison sociale", "denomination", "legal name"],
  sector: ["secteur", "secteur d activite", "activite", "industrie", "industry", "categorie", "category", "categories"],
  website: ["site", "site web", "site internet", "url", "web", "domaine", "website"],
  size: ["effectif", "effectifs", "taille", "salaries", "employes", "employees"],
  city: ["ville", "commune", "city"],
  score: ["score"],
  siren: ["siren", "numero siren", "n siren"],
  naf: ["naf", "code naf", "ape", "code ape"],
  revenue: ["ca", "chiffre d affaires", "chiffre d affaires ht", "revenue", "turnover"],
  revenue_year: ["annee ca", "annee du ca", "revenue year"],
  address: ["adresse", "address", "rue"],
  postal_code: ["code postal", "cp", "postal code", "zip"],
  linkedin: ["linkedin", "page linkedin"],
  instagram: ["instagram"],
  facebook: ["facebook"],
  status: ["statut", "etape", "status"],
  notes: ["notes", "note", "commentaire", "commentaires", "remarques"],
  source: ["source", "origine"],
  // Pastilles de la fiche, séparées par des virgules (ex. « Harvey » pour les boutiques trouvées par l'agent de prospection).
  tags: ["tag", "pastille", "pastilles", "etiquette", "etiquettes"],
  contact_name: ["contact", "nom contact", "nom du contact", "interlocuteur", "contact name"],
  contact_email: ["email", "e mail", "mail", "email contact", "adresse email", "adresse mail", "contact email"],
  contact_phone: ["telephone", "tel", "phone", "telephone contact", "portable", "mobile", "contact phone"],
  contact_role: ["fonction", "poste", "fonction contact", "role", "titre", "contact role"],
  // Exports de listes de boutiques (StoreLeads, BuiltWith…) : volume et plateforme, pour cibler les gros potentiels dès l'import.
  product_count: ["produits", "nombre de produits", "nb produits", "product count", "products", "products count", "number of products"],
  avg_price: ["prix moyen", "panier moyen produit", "average price", "avg price", "average product price"],
  monthly_visits: ["visites", "visites par mois", "visites mois", "trafic", "trafic mensuel", "monthly visits", "estimated monthly visits", "estimated visits", "visits", "traffic"],
  traffic_rank: ["classement", "rang", "rank", "global rank", "tranco rank"],
  platform: ["plateforme", "platform", "cms", "solution e commerce", "ecommerce platform"],
};

const HEADER_TO_KEY = new Map<string, string>();
for (const [key, aliases] of Object.entries(ALIASES)) {
  for (const a of [key, ...aliases]) HEADER_TO_KEY.set(norm(a), key);
}

const STATUS_BY_LABEL = new Map<string, string>(
  Object.entries(pipelineStatusLabels).flatMap(([key, label]) => [
    [norm(label), key],
    [norm(key), key],
  ])
);

/** Ramène des lignes aux colonnes de l'import ; les colonnes inconnues sont ignorées. */
export function mapCompanyRows(raw: Record<string, string>[]) {
  const recognized = new Set<string>();
  const rows = raw.map((r) => {
    const out: Record<string, string> = {};
    for (const [header, value] of Object.entries(r)) {
      const key = HEADER_TO_KEY.get(norm(header));
      if (!key) continue;
      recognized.add(key);
      const v = String(value ?? "").trim();
      if (v && !out[key]) out[key] = v;
    }
    if (out.status) out.status = STATUS_BY_LABEL.get(norm(out.status)) ?? out.status;
    return out;
  });
  return { rows, recognized: [...recognized] };
}

/** « 1 234 567,50 € » → 1234567.5 ; null si ce n'est pas un nombre. */
export function toNumber(value: string | undefined) {
  const s = value?.replace(/[\s €$]/g, "").replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

async function readXlsx(file: File) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as ArrayBuffer);
  const sheet = wb.worksheets.find((s) => s.actualRowCount > 0);
  if (!sheet) return [];
  const lines: string[][] = [];
  sheet.eachRow((row) => {
    const cells: string[] = [];
    // eachCell saute les cases vides : on garde la position de chaque colonne.
    row.eachCell({ includeEmpty: true }, (cell, col) => (cells[col - 1] = cell.text?.trim() ?? ""));
    if (cells.some(Boolean)) lines.push(Array.from(cells, (c) => c ?? ""));
  });
  const [header, ...body] = lines;
  if (!header) return [];
  return body.map((line) => Object.fromEntries(header.map((h, i) => [h, line[i] ?? ""])));
}

const looksLikeSite = (v: string) => /^(https?:\/\/)?(www\.)?([a-z0-9-]+(\.[a-z0-9-]+)+|localhost)(:\d+)?(\/\S*)?$/i.test(v.trim());

/** Lignes d'un fichier Excel (.xlsx) ou CSV, en-tête → valeur. */
export async function readTable(file: File) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".xls")) throw new Error("Ancien format Excel (.xls) non pris en charge : enregistre le fichier en .xlsx ou en CSV.");
  return name.endsWith(".xlsx") ? readXlsx(file) : parseCsv(await file.text());
}

export async function readCompanyFile(file: File) {
  let raw = await readTable(file);
  // Simple liste de sites sans en-tête : la première ligne est déjà un site.
  const firstHeader = Object.keys(raw[0] ?? {})[0] ?? "";
  if (raw.length && Object.keys(raw[0]).length === 1 && looksLikeSite(firstHeader)) {
    raw = [{ site: firstHeader }, ...raw.map((r) => ({ site: Object.values(r)[0] ?? "" }))];
  }
  const mapped = mapCompanyRows(raw);
  if (!mapped.recognized.includes("name") && !mapped.recognized.includes("website")) {
    throw new Error("Colonne du nom de l'entreprise ou du site introuvable : la première ligne doit contenir un en-tête comme « Entreprise », « Nom » ou « Site ».");
  }
  // Ligne avec un site mais sans nom (liste de sites e-commerce) : nom tiré du domaine en attendant le vrai (mentions légales, annuaire).
  for (const r of mapped.rows) {
    // Adresse du site rangée dans la colonne du nom (en-tête « Nom », « Boutique »…) : c'est le site.
    if (!r.website && r.name && looksLikeUrl(r.name)) [r.website, r.name] = [r.name.trim(), ""];
    if (r.website && !r.name) r.name = nameFromDomain(r.website);
  }
  return mapped;
}

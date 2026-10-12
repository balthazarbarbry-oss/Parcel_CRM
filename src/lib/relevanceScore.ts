/**
 * Score de pertinence Parcel (0 à 100) d'un site e-commerce, et le niveau de pertinence qu'il suggère.
 * Parcel est un vendeur IA : il sert quand l'achat demande du conseil, et seulement s'il y a assez de catalogue et de visiteurs pour que ça rapporte.
 *
 *   Secteur (0-40) + Catalogue (0-25 : taille 0-15, prix moyen 0-10) + Trafic (0-25) + Maturité (0-10), puis des garde-fous.
 *
 * Fonction pure, sans dépendance (testable seule). Le secteur attendu est le nom standard de la liste du CRM (sectors.ts) : voir relevanceScoreRow.ts.
 */
export type SuggestedLevel = "EXTREMELY" | "VERY" | "MEDIUM" | "LOW";
export type Confidence = "high" | "medium" | "low";

export type ScoreInput = {
  /** Nom standard du secteur (« Sport & outdoor »…), ou un texte libre. */
  sector: string | null;
  productCount: number | null;
  avgPrice: number | null;
  monthlyVisits: number | null;
  cms: string | null;
  revenue: number | null;
  size: string | null;
  /** Nom, tags et site : cherchés pour les mots-clés (vélo, matelas, bague…). */
  name?: string | null;
  tags?: string[] | null;
  website?: string | null;
};

export type Suggestion = {
  score: number;
  level: SuggestedLevel;
  confidence: Confidence;
  /** Points de chaque bloc, avec leur maximum. */
  parts: { sector: number; catalogue: number; traffic: number; maturity: number };
  /** Ce qui a modifié le score (plancher, plafond, mot-clé…), en français. */
  notes: string[];
  /** Données qui manquent (le bloc correspondant prend alors une valeur neutre). */
  missing: string[];
  /** Confiance faible et niveau « Peu » : à vérifier à la main, jamais présélectionné. */
  reviewOnly: boolean;
};

export const SCORE_MAX = { sector: 40, catalogue: 25, traffic: 25, maturity: 10 } as const;
export const LEVEL_THRESHOLDS: { level: SuggestedLevel; min: number }[] = [
  { level: "EXTREMELY", min: 75 },
  { level: "VERY", min: 55 },
  { level: "MEDIUM", min: 35 },
  { level: "LOW", min: 0 },
];
export const levelOf = (score: number): SuggestedLevel => LEVEL_THRESHOLDS.find((t) => score >= t.min)!.level;

/** Besoin de conseil du secteur (points sur 40). */
const SECTOR_POINTS: Record<string, number> = {
  "Sport & outdoor": 40,
  "High-tech & électronique": 40,
  "Bricolage & jardin": 40,
  "Beauté & cosmétique": 40,
  "Bébé & enfant": 36,
  Animaux: 36,
  "Santé & bien-être": 30,
  "Auto & moto": 24,
  "Alimentation & boissons": 14, // épicerie courante ; vin, café, thé… remontent à 24 par mots-clés
  "Culture, jeux & loisirs": 18,
  "Services & B2B": 16,
  "Voyage & tourisme": 14,
  "Maison & déco": 12,
  "Mode & accessoires": 8,
  "Bijoux & montres": 6,
};
const SECTOR_UNKNOWN = 15;
/** Secteurs où un produit est complexe en lui-même : un petit catalogue de produits chers y demande quand même du conseil (vélos, ordinateurs, outillage). */
const EXPERT_SECTORS = ["Sport & outdoor", "High-tech & électronique", "Bricolage & jardin"];
/** Secteurs où le goût esthétique pèse le plus (sauf produits techniques : matelas, électroménager, chaussures de sport…). */
const AESTHETIC_SECTORS = ["Mode & accessoires", "Bijoux & montres", "Maison & déco"];

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

type KeywordRule = { label: string; words: string[]; delta: number; only?: string[] };
const KEYWORDS: KeywordRule[] = [
  {
    label: "produits techniques",
    delta: 8,
    words: ["velo", "vtt", "trail", "running", "randonnee", "escalade", "alpinisme", "ski", "surf", "kayak", "tente", "bivouac", "matelas", "literie", "sommier", "electromenager", "perceuse", "outillage", "ordinateur", "smartphone", "drone", "hifi", "serum", "dermo", "parapharmacie", "poussette", "croquettes", "pneu", "moto"],
  },
  { label: "vin, café ou thé", delta: 10, only: ["Alimentation & boissons"], words: ["vin", "cave", "cafe", "the", "whisky", "spiritueux", "champagne", "chocolat"] },
  { label: "produits d'esthétique", delta: -8, words: ["robe", "bijou", "collier", "bague", "bracelet", "deco", "decoration", "luminaire", "vase", "tapis", "mariage", "maroquinerie"] },
];
const hit = (tokens: string[], padded: string, word: string) => (word.includes(" ") ? padded.includes(` ${word} `) : tokens.some((t) => t === word || (word.length >= 4 && t.startsWith(word))));

const tailleCatalogue = (n: number) => (n < 20 ? 0 : n < 50 ? 3 : n < 200 ? 6 : n < 1000 ? 10 : n < 5000 ? 13 : 15);
const prixMoyen = (p: number) => (p < 15 ? 0 : p < 40 ? 3 : p < 100 ? 6 : p < 300 ? 9 : 10);
const trafic = (v: number) => (v < 1000 ? 0 : v < 5000 ? 5 : v < 20000 ? 11 : v < 50000 ? 17 : v < 200000 ? 22 : 25);
/** Valeurs neutres quand une donnée manque : ni bonne ni mauvaise nouvelle. */
const NEUTRAL = { taille: 6, prix: 5, trafic: 8 };

/** Premier nombre d'un effectif (« 100-199 », « 10 à 19 salariés », « 1 000+ »). */
const headcount = (size: string | null) => {
  const m = (size ?? "").match(/\d[\d\s]*/);
  return m ? Number(m[0].replace(/\s/g, "")) : null;
};

export function scoreCompany(input: ScoreInput): Suggestion {
  const notes: string[] = [];
  const missing: string[] = [];
  const known = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

  // --- Secteur
  const sector = input.sector?.trim() || null;
  const sectorKnown = !!sector && sector in SECTOR_POINTS;
  if (!sectorKnown) missing.push("secteur");
  let sectorPoints = sectorKnown ? SECTOR_POINTS[sector!] : SECTOR_UNKNOWN;
  // Le nom du secteur standard ne sert pas de mot-clé (« Maison & déco » contient « déco ») : seulement un secteur saisi en texte libre.
  const text = norm([input.name, sectorKnown ? null : sector, ...(input.tags ?? []), input.website?.replace(/^https?:\/\//, "").split("/")[0]].filter(Boolean).join(" "));
  const tokens = text.split(" ");
  const padded = ` ${text} `;
  let technical = false;
  let delta = 0;
  for (const rule of KEYWORDS) {
    if (rule.only && !(sector && rule.only.includes(sector))) continue;
    const found = rule.words.find((w) => hit(tokens, padded, w));
    if (!found) continue;
    if (rule.delta > 0) technical = true;
    delta += rule.delta;
    notes.push(`Mot-clé « ${found} » (${rule.label}) : ${rule.delta > 0 ? "+" : ""}${rule.delta}`);
  }
  sectorPoints = Math.max(0, Math.min(SCORE_MAX.sector, sectorPoints + Math.max(-8, delta > 0 ? Math.min(delta, 10) : delta)));
  const aesthetic = !!sector && AESTHETIC_SECTORS.includes(sector) && !technical;

  // --- Catalogue
  const products = known(input.productCount) ? input.productCount : null;
  const price = known(input.avgPrice) ? input.avgPrice : null;
  if (products == null) missing.push("nombre de produits");
  if (price == null) missing.push("prix moyen");
  let taille = products == null ? NEUTRAL.taille : tailleCatalogue(products);
  const expert = !!sector && EXPERT_SECTORS.includes(sector);
  if (expert && price != null && price >= 150) {
    const floor = price >= 500 ? 12 : 10;
    if (taille < floor) {
      taille = floor;
      notes.push(`Petit catalogue mais produits chers et complexes (${Math.round(price).toLocaleString("fr-FR")} € en moyenne) : taille comptée ${floor}/15`);
    }
  }
  const catalogue = taille + (price == null ? NEUTRAL.prix : prixMoyen(price));

  // --- Trafic
  const visits = known(input.monthlyVisits) ? input.monthlyVisits : null;
  if (visits == null) missing.push("visites par mois");
  const traffic = visits == null ? NEUTRAL.trafic : trafic(visits);

  // --- Maturité
  const cms = (input.cms ?? "").toUpperCase();
  let maturity = cms === "SHOPIFY" ? 5 : cms === "PRESTASHOP" ? 4 : ["WOOCOMMERCE", "MAGENTO", "BIGCOMMERCE"].includes(cms) ? 2 : 0;
  if (known(input.revenue) && input.revenue > 1_000_000) maturity += 3;
  const people = headcount(input.size);
  if (people != null && people >= 10) maturity += 2;
  maturity = Math.min(SCORE_MAX.maturity, maturity);

  let score = sectorPoints + catalogue + traffic + maturity;

  // --- Garde-fous
  if (aesthetic && ((products != null && products < 500) || (visits != null && visits < 20_000))) {
    score -= 10;
    notes.push("Secteur où l'esthétique pèse, petit catalogue ou trafic modeste : −10");
  }
  const cap = (max: number, why: string) => {
    if (score > max) {
      score = max;
      notes.push(why);
    }
  };
  if (visits != null && visits < 1000) cap(29, "Moins de 1 000 visites par mois : plafonné à « Peu »");
  if (products != null && products < 20 && visits != null && visits < 10_000 && !(expert && price != null && price >= 150)) {
    cap(29, "Moins de 20 produits et moins de 10 000 visites : plafonné à « Peu »");
  }
  if (aesthetic) cap(54, "Secteur où l'esthétique pèse : plafonné à « Moyennement »");
  if (visits == null || visits < 20_000) cap(74, visits == null ? "Visites inconnues : pas d'« Extrêmement » sans les connaître" : "Moins de 20 000 visites par mois : pas d'« Extrêmement »");
  score = Math.max(0, Math.min(100, Math.round(score)));

  const level = levelOf(score);
  const knownCount = [sectorKnown, products != null, price != null, visits != null].filter(Boolean).length;
  const confidence: Confidence = knownCount === 4 ? "high" : knownCount === 3 ? "medium" : "low";
  return {
    score,
    level,
    confidence,
    parts: { sector: sectorPoints, catalogue, traffic, maturity },
    notes,
    missing,
    reviewOnly: confidence === "low" && level === "LOW",
  };
}

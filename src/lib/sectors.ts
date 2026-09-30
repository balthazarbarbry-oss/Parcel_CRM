/**
 * Secteurs standardisés du CRM : une liste unique, pour éviter les doublons (« Sport », « Sport & outdoor », « sport outdoor »…).
 * Chaque secteur a des mots-clés : un texte libre (import, ancienne saisie, code NAF) est rattaché au premier secteur dont un mot-clé apparaît.
 * Les secteurs ajoutés à la main (page « Secteurs ») complètent cette liste.
 */
export const OTHER_SECTOR = "Autre";

export const STANDARD_SECTORS: { name: string; keywords: string[] }[] = [
  { name: "Mode & accessoires", keywords: ["mode", "pret a porter", "vetement", "habillement", "textile", "chaussure", "maroquinerie", "accessoire", "lingerie", "fashion", "sac", "streetwear"] },
  { name: "Bijoux & montres", keywords: ["bijou", "montre", "joaillerie", "horlogerie"] },
  { name: "Beauté & cosmétique", keywords: ["beaute", "cosmetique", "soin", "maquillage", "parfum", "skincare", "coiffure", "hygiene"] },
  { name: "Santé & bien-être", keywords: ["sante", "bien etre", "pharmacie", "parapharmacie", "nutrition", "complement", "optique", "naturopathie"] },
  { name: "Sport & outdoor", keywords: ["sport", "outdoor", "running", "randonnee", "fitness", "velo", "cyclisme", "montagne", "plein air", "camping", "ski", "surf", "golf", "trail", "nautique"] },
  { name: "Maison & déco", keywords: ["maison", "deco", "decoration", "mobilier", "meuble", "linge de maison", "art de la table", "luminaire", "cuisine", "literie", "ameublement"] },
  { name: "Bricolage & jardin", keywords: ["bricolage", "jardin", "outillage", "piscine", "quincaillerie", "jardinage"] },
  { name: "High-tech & électronique", keywords: ["high tech", "hightech", "tech", "electronique", "informatique", "telephonie", "audio", "gaming", "electromenager", "photo", "hifi"] },
  { name: "Alimentation & boissons", keywords: ["alimentation", "epicerie", "gastronomie", "boisson", "vin", "cave", "cafe", "the", "chocolat", "fromage", "bio", "food", "traiteur", "biscuit", "spiritueux", "biere", "boulangerie"] },
  { name: "Bébé & enfant", keywords: ["bebe", "enfant", "puericulture", "kids"] },
  { name: "Culture, jeux & loisirs", keywords: ["culture", "loisir", "livre", "librairie", "musique", "jeu", "jeux", "jouet", "papeterie", "creatif", "hobby", "instrument"] },
  { name: "Animaux", keywords: ["animaux", "animalerie", "animal", "pet", "chien", "chat"] },
  { name: "Auto & moto", keywords: ["auto", "moto", "automobile", "vehicule", "pneu", "scooter"] },
  { name: "Voyage & tourisme", keywords: ["voyage", "tourisme", "hotel", "hebergement"] },
  { name: "Services & B2B", keywords: ["service", "b2b", "conseil", "agence", "logiciel", "saas"] },
  { name: OTHER_SECTOR, keywords: [] },
];

/** Minuscules, sans accents, ponctuation remplacée par des espaces (« Prêt-à-porter » → « pret a porter »). */
export const normalizeText = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Tous les secteurs proposés : la liste standard, puis ceux ajoutés à la main. */
export const sectorNames = (extras: string[] = []) => [...STANDARD_SECTORS.map((s) => s.name), ...extras.filter((e) => !STANDARD_SECTORS.some((s) => s.name === e))];

/** Le secteur de la liste qui correspond exactement (sans tenir compte de la casse, des accents ni des « & »). */
export function exactSector(raw: string | null | undefined, extras: string[] = []): string | null {
  const key = normalizeText(raw ?? "");
  if (!key) return null;
  return sectorNames(extras).find((s) => normalizeText(s) === key) ?? null;
}

const wordMatches = (token: string, keyword: string) => token === keyword || (keyword.length >= 4 && token.startsWith(keyword));

/**
 * Secteur standard suggéré pour un texte libre : le secteur exact, sinon le premier dont un mot-clé apparaît.
 * Renvoie null quand rien ne correspond (c'est alors à toi de choisir).
 */
export function suggestSector(raw: string | null | undefined, extras: string[] = []): string | null {
  const exact = exactSector(raw, extras);
  if (exact) return exact;
  const text = normalizeText(raw ?? "");
  if (!text) return null;
  const tokens = text.split(" ");
  const padded = ` ${text} `;
  for (const s of STANDARD_SECTORS) {
    for (const k of s.keywords) {
      const hit = k.includes(" ") ? padded.includes(` ${k} `) : tokens.some((t) => wordMatches(t, k));
      if (hit) return s.name;
    }
  }
  return null;
}

/** Valeur à enregistrer : le secteur standard reconnu, sinon le texte tel quel (jamais perdu). */
export const standardizeSector = (raw: string | null | undefined, extras: string[] = []): string | null => {
  const v = (raw ?? "").trim();
  if (!v) return null;
  return suggestSector(v, extras) ?? v;
};

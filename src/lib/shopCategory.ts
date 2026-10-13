import { OTHER_SECTOR, normalizeText, sectorNames, standardizeSector } from "@/lib/sectors";

/**
 * Catégorie d'une boutique : son secteur quand il est renseigné, sinon celle lue sur la page d'accueil de son site, sinon une suggestion déduite de son nom,
 * de son adresse web et de ses tags (la plupart des boutiques importées n'ont pas de secteur), sinon « Généraliste & divers » : aucune boutique n'est sans catégorie. Sert au tri des boutiques PrestaShop : filtre et effectifs par catégorie.
 * Simple repérage de mots (sans accents, au singulier) : c'est une aide au tri, pas une vérité ; la catégorie reste à confirmer sur le site.
 */
const WORDS: [string, string[]][] = [
  ["Sport & outdoor", ["sport", "velo", "vtt", "cyclisme", "cycliste", "running", "trail", "randonnee", "rando", "escalade", "alpinisme", "camping", "bivouac", "outdoor", "snowboard", "ski", "surf", "kayak", "canoe", "peche", "chasse", "golf", "tennis", "padel", "football", "rugby", "basket", "fitness", "musculation", "crossfit", "yoga", "natation", "plongee", "equitation", "cavalier", "boxe", "judo", "karate", "skate", "trottinette", "airsoft", "paintball", "nautique", "voile", "kitesurf", "parapente", "badminton", "pickleball"]],
  ["Animaux", ["animaux", "animal", "chien", "chat", "canin", "felin", "croquette", "aquarium", "aquariophilie", "reptile", "terrarium", "vivarium", "oiseau", "rongeur", "cheval", "equin", "veterinaire", "pet", "gamelle", "litiere", "laisse"]],
  ["Santé & bien-être", ["complement", "nutrition", "proteine", "whey", "vitamine", "creatine", "dietetique", "parapharmacie", "pharmacie", "naturopathie", "phytotherapie", "aromatherapie", "huile essentielle", "cbd", "tisane", "bien etre", "bienetre", "massage", "orthopedie", "optique", "audioprothese", "sante", "herboristerie", "probiotique", "collagene"]],
  ["Maison & déco", ["matelas", "literie", "sommier", "oreiller", "couette", "canape", "meuble", "mobilier", "deco", "decoration", "luminaire", "lampe", "tapis", "rideau", "vaisselle", "linge", "bougie", "cadre", "miroir", "vase", "ameublement", "rangement", "fauteuil", "table", "chaise", "lit", "armoire", "commode", "tabouret", "cuisine"]],
  ["Mode & accessoires", ["mode", "vetement", "pret a porter", "robe", "chaussure", "sac", "maroquinerie", "lingerie", "jean", "chemise", "pull", "manteau", "costume", "chapeau", "echarpe", "accessoire", "streetwear", "fashion", "tshirt", "sweat", "veste", "pantalon", "jupe", "bonnet", "gant", "ceinture", "cravate", "sneaker", "mariage", "mariee", "couture", "tricot"]],
  ["Bijoux & montres", ["bijou", "joaillerie", "bague", "collier", "bracelet", "diamant", "horlogerie", "montre", "perle", "alliance", "gourmette", "pendentif"]],
  ["Beauté & cosmétique", ["beaute", "cosmetique", "parfum", "maquillage", "soin", "skincare", "creme", "coiffure", "cheveux", "ongle", "vernis", "rasage", "barbe", "savon", "epilation", "serum", "dermo", "manucure", "visage", "shampoing"]],
  ["Bricolage & jardin", ["bricolage", "jardin", "outillage", "outil", "piscine", "quincaillerie", "plante", "semence", "graine", "potager", "tondeuse", "abri", "cloture", "peinture", "carrelage", "sanitaire", "plomberie", "electricite", "serrure", "visserie", "terrasse", "pergola"]],
  ["High-tech & électronique", ["informatique", "ordinateur", "smartphone", "telephone", "tablette", "electronique", "audio", "hifi", "casque", "gaming", "console", "drone", "camera", "photo", "imprimante", "cartouche", "cable", "connecteur", "domotique", "electromenager", "pc", "tv", "ecran", "clavier", "souris", "reseau", "wifi", "batterie", "chargeur", "enceinte", "projecteur"]],
  ["Alimentation & boissons", ["vin", "cave", "champagne", "whisky", "spiritueux", "biere", "cafe", "the", "chocolat", "fromage", "epicerie", "gastronomie", "traiteur", "miel", "biscuit", "bonbon", "confiserie", "pain", "boulangerie", "terroir", "foie gras", "charcuterie", "huile", "olive", "gourmand", "saveur", "saucisson", "conserve", "rhum", "gin", "liqueur", "cidre", "sirop", "confiture", "pates"]],
  ["Bébé & enfant", ["bebe", "enfant", "puericulture", "poussette", "naissance", "layette", "kids", "maternite", "grossesse", "biberon", "doudou", "landau", "berceau"]],
  ["Culture, jeux & loisirs", ["livre", "librairie", "jeu", "jouet", "puzzle", "figurine", "musique", "instrument", "guitare", "papeterie", "creatif", "loisir", "carte", "manga", "hobby", "modelisme", "collection", "bd", "vinyle", "piano", "dessin", "scrapbooking", "broderie"]],
  ["Auto & moto", ["auto", "moto", "automobile", "voiture", "pneu", "piece detachee", "scooter", "camion", "remorque", "autoradio", "carrosserie", "quad", "vehicule", "caravane"]],
  ["Voyage & tourisme", ["voyage", "tourisme", "hotel", "sejour", "bagage", "valise", "vacances", "gite", "croisiere"]],
  ["Services & B2B", ["service", "b2b", "professionnel", "industrie", "packaging", "emballage", "imprimerie", "signaletique", "fourniture", "bureau", "conseil", "agence", "logiciel", "saas"]],
];
// Secteur ajouté à la main (« Cadeaux » par exemple) : ses mots ne servent que s'il existe dans la liste des secteurs.
const GIFT_WORDS = ["cadeau", "gift", "personnalise", "souvenir", "surprise", "coffret"];

/** Catégorie par défaut : boutique multi-produits, ou dont rien ne laisse deviner le catalogue. */
export const GENERAL_CATEGORY = "Généraliste & divers";

/** Sans le « s » ou « x » final, pour comparer « velos » à « velo ». */
const stem = (w: string) => w.replace(/[sx]$/, "");

export type CategoryInput = { name: string; website: string | null; tags: string[]; sector: string | null; shopCategory?: string | null };

/** Texte de la page d'accueil d'un site : `head` = titre et descriptions (pèsent double), `body` = intitulés de menu et de titres. */
export type PageText = { head: string; body: string };

// Formules présentes sur toutes les boutiques (paiement, service client…) : elles ne disent rien du catalogue (« carte » ou « service » ne sont pas des loisirs ni du B2B).
const BOILERPLATE = /\b(cartes? (bancaires?|cadeaux?|de fidelite|de credit)|services? (clients?|apres vente)|mentions legales|conditions generales|politique de confidentialite|mon compte|plan du site|contactez nous|paiement securise)\b/g;

type Evidence = { text: string; compact: boolean; weight: number };

/** Le secteur dont le plus de mots (pondérés) apparaissent dans les textes ; null sous le seuil. `compact` : mots collés dans une adresse web (« velopassion »). */
function bestSector(evidence: Evidence[], names: string[], min: number): string | null {
  const lists: [string, string[]][] = [...WORDS];
  const gift = names.find((n) => /cadeau/i.test(n));
  if (gift) lists.push([gift, GIFT_WORDS]);
  const seen = evidence
    .map((e) => ({ ...e, text: e.compact ? e.text : e.text.replace(BOILERPLATE, " ") }))
    .map((e) => ({ ...e, tokens: new Set(e.text.split(" ").map(stem)), joined: e.text.replace(/ /g, ""), padded: ` ${e.text} ` }));
  const found = (e: (typeof seen)[number], w: string) =>
    w.includes(" ") ? e.padded.includes(` ${w} `) : e.compact && w.length >= 5 ? e.joined.includes(w) : e.tokens.has(stem(w));
  let best: { sector: string; n: number } | null = null;
  for (const [sector, words] of lists) {
    if (!names.includes(sector)) continue;
    const n = seen.reduce((sum, e) => sum + e.weight * words.filter((w) => found(e, w)).length, 0);
    if (n >= min && n > (best?.n ?? 0)) best = { sector, n };
  }
  return best?.sector ?? null;
}

/** Nom, adresse web (sans « www. » ni extension) et tags : le texte que la fiche elle-même laisse lire. */
const identityText = (r: Omit<CategoryInput, "sector">) => {
  const host = (r.website ?? "").replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0].replace(/\.[a-z]{2,}$/i, "");
  return normalizeText([r.name, host, ...r.tags.filter((t) => !t.includes(":"))].join(" "));
};

/** Suggestion déduite du texte seul (nom, adresse web, tags) : le secteur qui reconnaît le plus de mots, ou null. */
export function inferCategory(r: Omit<CategoryInput, "sector">, names: string[] = sectorNames()): string | null {
  const text = identityText(r);
  return text ? bestSector([{ text, compact: true, weight: 1 }], names, 1) : null;
}

/**
 * Suggestion qui lit aussi la page d'accueil du site (titre, descriptions, menus) : bien plus de mots que le seul nom de domaine.
 * Un mot du titre ou du nom pèse double ; il faut au moins deux mots de menu pour qu'ils décident seuls.
 */
export function inferFromSite(r: Omit<CategoryInput, "sector">, page: PageText, names: string[] = sectorNames()): string | null {
  const evidence: Evidence[] = [
    { text: identityText(r), compact: true, weight: 2 },
    { text: normalizeText(page.head), compact: false, weight: 2 },
    { text: normalizeText(page.body), compact: false, weight: 1 },
  ].filter((e) => e.text);
  return evidence.length ? bestSector(evidence, names, 2) : null;
}

/** Catégorie affichée : le secteur de la fiche, sinon la lecture de son site, sinon la suggestion (suggested = vrai), sinon « Généraliste & divers ». */
export function categoryOf(r: CategoryInput, names: string[] = sectorNames()): { category: string; suggested: boolean } {
  const extras = names.filter((n) => !sectorNames().includes(n));
  const own = standardizeSector(r.sector, extras);
  if (own && own !== OTHER_SECTOR) return { category: own, suggested: false };
  const read = r.shopCategory && names.includes(r.shopCategory) ? r.shopCategory : null;
  return { category: read ?? inferCategory(r, names) ?? GENERAL_CATEGORY, suggested: true };
}

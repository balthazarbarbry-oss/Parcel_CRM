import { normalizeText, sectorNames } from "@/lib/sectors";

/**
 * Catégorie d'une boutique : son secteur quand il est renseigné, sinon une suggestion déduite de son nom, de son adresse web et de ses tags
 * (la plupart des boutiques importées n'ont pas de secteur). Sert au tri des boutiques PrestaShop : filtre et effectifs par catégorie.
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

/** Sans le « s » ou « x » final, pour comparer « velos » à « velo ». */
const stem = (w: string) => w.replace(/[sx]$/, "");

export type CategoryInput = { name: string; website: string | null; tags: string[]; sector: string | null };

/** Suggestion déduite du texte seul (nom, adresse web, tags) : le secteur qui reconnaît le plus de mots, ou null. */
export function inferCategory(r: Omit<CategoryInput, "sector">, names: string[] = sectorNames()): string | null {
  const host = (r.website ?? "").replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0].replace(/\.[a-z]{2,}$/i, "");
  const text = normalizeText([r.name, host, ...r.tags.filter((t) => !t.includes(":"))].join(" "));
  if (!text) return null;
  const tokens = new Set(text.split(" ").map(stem));
  const compact = text.replace(/ /g, "");
  const padded = ` ${text} `;
  const found = (w: string) => (w.includes(" ") ? padded.includes(` ${w} `) : w.length >= 5 ? compact.includes(w) : tokens.has(stem(w)));
  let best: { sector: string; n: number } | null = null;
  const lists: [string, string[]][] = [...WORDS];
  const gift = names.find((n) => /cadeau/i.test(n));
  if (gift) lists.push([gift, GIFT_WORDS]);
  for (const [sector, words] of lists) {
    if (!names.includes(sector)) continue;
    const n = words.filter(found).length;
    if (n > (best?.n ?? 0)) best = { sector, n };
  }
  return best?.sector ?? null;
}

/** Catégorie affichée : le secteur de la fiche s'il existe, sinon la suggestion (suggested = vrai). */
export function categoryOf(r: CategoryInput, names: string[] = sectorNames()): { category: string | null; suggested: boolean } {
  const own = r.sector?.trim();
  if (own) return { category: own, suggested: false };
  const guess = inferCategory(r, names);
  return { category: guess, suggested: !!guess };
}

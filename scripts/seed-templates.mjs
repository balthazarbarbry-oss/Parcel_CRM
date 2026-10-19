// Modèles de prospection écrits par fonction (Dirigeant, E-commerce, DSI/CTO, Acquisition/marketing).
// Les mails portent le nom de leur étape du cycle (« Mail 1 »… « Mail 4 ») : le cockpit les propose automatiquement
// à cette étape, et `roles` fait que chaque contact reçoit celui écrit pour sa fonction (lib/templateTarget).
// Variables utilisées uniquement : [Prénom], [Entreprise], [Catégorie], [Cas d'usage], [Signature].
// [Catégorie] et [Cas d'usage] sont remplis par l'IA d'après le site (lib/pitchVars) ; s'ils manquent, le CRM les
// affiche en orange dans l'aperçu au lieu de les deviner.
//
// Usage : node scripts/seed-templates.mjs [--force]
//   sans --force : un modèle dont le nom existe déjà est laissé tel quel (vos retouches sont préservées).
//   avec --force : il est remplacé par la version de ce fichier.

const prismaModule = await import("../src/generated/prisma/index.js");
const { PrismaClient } = prismaModule.default ?? prismaModule;
const prisma = new PrismaClient();

const SIG = "\n\n[Signature]";

/** Un modèle de mail du cycle. */
const mail = (role, n, subject, body) => ({
  name: `Mail ${n} — ${role.label}`,
  channel: "EMAIL",
  volet: "SALES",
  roles: [role.key],
  cms: [],
  subject,
  body: body + SIG,
});

/** Un message LinkedIn (sans objet). */
const li = (role, kind, body) => ({
  name: `${kind} LinkedIn — ${role.label}`,
  channel: "LINKEDIN",
  volet: "SALES",
  roles: [role.key],
  cms: [],
  subject: "",
  body,
});

const DIRIGEANT = { key: "DIRIGEANT", label: "Dirigeant" };
const ECOMMERCE = { key: "ECOMMERCE", label: "E-commerce" };
const TECH = { key: "TECH", label: "DSI-CTO" };
const MARKETING = { key: "MARKETING", label: "Acquisition" };

const TEMPLATES = [
  // ───────────────────────── Dirigeant ─────────────────────────
  mail(DIRIGEANT, 1, "[Entreprise] : le conseil en ligne",
    "Bonjour [Prénom],\n\nJ'ai essayé de vous joindre ces derniers jours sans succès, je tente donc par écrit.\n\nSur [Entreprise], un client qui hésite sur [Cas d'usage] n'a aucun moyen de poser sa question. En boutique, un vendeur règle ça en trois phrases.\n\nParcel fait la même chose en ligne : le client explique son besoin, l'IA compare votre catalogue et le guide jusqu'au bon produit.\n\nUne question avant de vous en dire plus : d'après vous, combien de vos ventes se jouent sur ce moment d'hésitation ?"),
  mail(DIRIGEANT, 2, "Re: [Entreprise] : le conseil en ligne",
    "Bonjour [Prénom],\n\nUn chiffre qui m'a surpris en construisant Parcel : quand on donne aux visiteurs la possibilité de poser une question, environ un sur dix le fait. Pas un sur cent.\n\nLe conseil manque donc à beaucoup plus de monde qu'on ne l'imagine. Simplement, personne ne peut le demander.\n\nVingt minutes pour en parler, cette semaine ou la suivante ?"),
  mail(DIRIGEANT, 3, "Re: [Entreprise] : le conseil en ligne",
    "Bonjour [Prénom],\n\nJe ne vous demande pas de me croire sur parole.\n\nOn commence par deux semaines de test gratuit sur votre propre catalogue, sans aucune intégration de votre côté : vous voyez le comportement réel sur vos [Catégorie] avant de décider quoi que ce soit.\n\nEnsuite seulement, si ça vous intéresse, on mesure par A/B test : la moitié de votre trafic voit Parcel, l'autre non.\n\nJe vous propose jeudi 14h ou vendredi 10h."),
  mail(DIRIGEANT, 4, "Re: [Entreprise] : le conseil en ligne",
    "Bonjour [Prénom],\n\nSans nouvelle de votre part, je pars du principe que ce n'est pas le moment et j'arrête de vous écrire.\n\nSi le sujet revient — refonte du site, chantier conversion, projet IA — vous avez mon adresse.\n\nBonne continuation,"),
  li(DIRIGEANT, "Demande de connexion",
    "[Prénom], je construis Parcel, un vendeur IA pour les sites e-commerce. Je regardais [Entreprise] : [Cas d'usage] est typiquement là où un conseil change la vente. Curieux d'avoir votre regard là-dessus."),
  li(DIRIGEANT, "Premier contact",
    "Bonjour [Prénom], merci pour la connexion.\n\nSans rien vous vendre : chez [Entreprise], le conseil en ligne est un sujet ouvert aujourd'hui, ou pas du tout à l'ordre du jour ?"),
  li(DIRIGEANT, "Relance",
    "Je ne relance plus après ce message.\n\nSi un jour vous testez le conseil conversationnel sur [Entreprise], on fait deux semaines gratuites sur votre catalogue, sans intégration. La porte reste ouverte."),

  // ───────────────────────── E-commerce ─────────────────────────
  mail(ECOMMERCE, 1, "[Cas d'usage] sur [Entreprise]",
    "Bonjour [Prénom],\n\nJ'ai tenté de vous joindre sans succès, je passe par écrit.\n\nJ'ai regardé le parcours [Catégorie] sur [Entreprise]. Un visiteur qui bloque sur [Cas d'usage] a trois options : les filtres, la FAQ, ou partir.\n\nParcel en ajoute une quatrième : une conversation appuyée sur votre catalogue réel, vos stocks et vos règles de merchandising. Pas un chatbot branché sur une FAQ.\n\nVous mesurez aujourd'hui combien de sessions quittent une fiche produit sans ajout au panier ?"),
  mail(ECOMMERCE, 2, "Re: [Cas d'usage] sur [Entreprise]",
    "Bonjour [Prénom],\n\nLe point qui compte vraiment pour vous, et que la plupart des outils IA évitent : comment on prouve l'effet.\n\nOn ne compare pas les utilisateurs du widget aux autres — ce serait du biais de sélection pur, quelqu'un qui pose une question est déjà plus intentionniste. On fait un A/B 50/50 sur le trafic entrant, avec groupe témoin sans IA.\n\nC'est le seul protocole qui donne un chiffre défendable en comité.\n\nVous auriez vingt minutes cette semaine ?"),
  mail(ECOMMERCE, 3, "Re: [Cas d'usage] sur [Entreprise]",
    "Bonjour [Prénom],\n\nUn effet de bord qu'on sous-estime toujours : chaque conversation vous dit pourquoi les gens n'achètent pas. Les contraintes qu'ils formulent, les comparaisons qu'ils font, les objections qui reviennent sur vos [Catégorie].\n\nPlusieurs de nos interlocuteurs s'y intéressent autant pour le merchandising et les fiches produit que pour la conversion directe.\n\nJe vous propose deux semaines de test sur votre catalogue, gratuit et sans intégration de votre côté. Ça vous dit ?"),
  mail(ECOMMERCE, 4, "Re: [Cas d'usage] sur [Entreprise]",
    "Bonjour [Prénom],\n\nJe n'insiste pas davantage. Si le sujet revient au moment d'un chantier conversion ou d'une refonte, écrivez-moi.\n\nUne dernière chose au cas où ça serve, même sans nous : regardez combien de vos sessions passent par la recherche interne et repartent sans cliquer un seul résultat. C'est en général le chiffre le plus parlant sur ce sujet.\n\nBonne continuation,"),
  li(ECOMMERCE, "Demande de connexion",
    "[Prénom], je construis Parcel, un vendeur IA branché sur le catalogue réel des marchands. Sur [Entreprise], [Cas d'usage] est typiquement là où on perd des paniers. Curieux de savoir comment vous traitez ça aujourd'hui."),
  li(ECOMMERCE, "Premier contact",
    "Bonjour [Prénom], merci pour la connexion.\n\nUne question de métier plus qu'une approche commerciale : comment mesurez-vous aujourd'hui ce que vous perdez à l'étape du choix ? Recherche interne sans résultat cliqué, allers-retours entre fiches, ce genre de signaux."),
  li(ECOMMERCE, "Relance",
    "Dernier message de ma part.\n\nSi vous lancez un chantier conversion, on sait monter un A/B 50/50 propre avec groupe témoin — c'est plus rare qu'on ne le croit dans l'IA retail. Bonne continuation."),

  // ───────────────────────── DSI / CTO ─────────────────────────
  mail(TECH, 1, "Parcel sur [Entreprise] : ce que ça demande à votre équipe",
    "Bonjour [Prénom],\n\nJe vous écris en amont plutôt qu'après, parce que c'est souvent l'équipe technique qui hérite de ce genre de projet.\n\nParcel est un moteur IA de recherche et de conseil produit qui s'appuie sur le catalogue de [Entreprise] et vos règles métier. Côté intégration : un script, ou notre API si vous préférez garder la main. Pas de migration, pas de refonte du catalogue, aucun accès à votre back-office.\n\nSi le sujet arrive un jour chez vous, qu'est-ce qu'il vous faudrait pour trancher vite ?"),
  mail(TECH, 2, "Re: Parcel sur [Entreprise]",
    "Bonjour [Prénom],\n\nLes trois questions qu'on nous pose systématiquement, autant y répondre tout de suite.\n\nOù vont les données : hébergement européen, DPA disponible.\nCe qu'on lit : votre flux catalogue, rien d'autre. Aucun accès au back-office ni aux données client.\nCe que ça coûte en charge : les appels partent du navigateur, pas de vos serveurs.\n\nSi une revue sécurité est nécessaire chez vous, autant la lancer tôt plutôt qu'après la décision business."),
  mail(TECH, 3, "Re: Parcel sur [Entreprise]",
    "Bonjour [Prénom],\n\nProposition concrète : on monte une vitrine de test sur un export de votre catalogue, hébergée chez nous. Zéro ligne de code chez vous, zéro accès à vos systèmes.\n\nVous voyez le comportement réel sur vos [Catégorie] avant d'engager quoi que ce soit. Si ça ne tient pas la route techniquement, vous l'aurez constaté en deux semaines sans avoir rien investi.\n\nUn export CSV suffit pour démarrer."),
  mail(TECH, 4, "Re: Parcel sur [Entreprise]",
    "Bonjour [Prénom],\n\nJe n'encombre pas davantage votre boîte.\n\nSi le sujet remonte par l'équipe e-commerce et que vous voulez la fiche technique — architecture, traitement des données, charge — elle est prête, demandez-la.\n\nBonne continuation,"),
  li(TECH, "Demande de connexion",
    "[Prénom], je contacte la technique avant le business, par principe. Parcel est un assistant de vente qui se branche sur le catalogue via script ou API, sans accès au back-office. Autant que vous sachiez ce que ça implique si le sujet vous arrive."),
  li(TECH, "Premier contact",
    "Bonjour [Prénom], merci pour la connexion.\n\nSi le sujet remonte un jour chez vous : hébergement UE, lecture du flux catalogue uniquement, aucun appel depuis vos serveurs. Je peux envoyer la fiche technique, dites-moi."),
  li(TECH, "Relance",
    "Je n'insiste pas. La fiche architecture reste disponible si l'équipe e-commerce ouvre le sujet de votre côté. Bonne continuation."),

  // ───────────────────── Acquisition / marketing ─────────────────────
  mail(MARKETING, 1, "Le trafic que vous payez pour [Entreprise]",
    "Bonjour [Prénom],\n\nJ'ai essayé de vous joindre sans succès, je tente par écrit.\n\nVous payez pour amener des visiteurs sur [Entreprise]. Ceux qui hésitent sur [Cas d'usage] repartent sans que personne ne sache pourquoi.\n\nParcel les aide à trouver le bon produit au lieu de repartir : le client explique son besoin, l'IA compare votre catalogue et recommande.\n\nQuelle part de votre budget d'acquisition part aujourd'hui sur des visiteurs qui ne convertissent pas ?"),
  mail(MARKETING, 2, "Re: Le trafic que vous payez pour [Entreprise]",
    "Bonjour [Prénom],\n\nCe que change Parcel, ce n'est pas le volume de trafic : c'est ce qu'il devient une fois sur le site.\n\nEt on le mesure proprement : A/B 50/50 sur le trafic entrant, groupe témoin sans IA. Pas de comparaison entre les utilisateurs du widget et les autres, qui ne prouverait rien.\n\nVous auriez vingt minutes pour qu'on regarde si ça s'applique chez vous ?"),
  mail(MARKETING, 3, "Re: Le trafic que vous payez pour [Entreprise]",
    "Bonjour [Prénom],\n\nUn angle qui parle souvent aux équipes acquisition : chaque conversation vous dit, dans les mots du client, ce qui bloque l'achat sur vos [Catégorie].\n\nC'est de la zero-party data exploitable pour vos annonces, vos pages d'atterrissage et votre segmentation, pas seulement pour la conversion.\n\nDeux semaines de test gratuit sur votre catalogue, sans intégration de votre côté. Ça vous tente ?"),
  mail(MARKETING, 4, "Re: Le trafic que vous payez pour [Entreprise]",
    "Bonjour [Prénom],\n\nJ'arrête là mes messages.\n\nSi vous ouvrez un chantier conversion ou une refonte des pages produit, le sujet redeviendra pertinent : écrivez-moi à ce moment-là.\n\nBonne continuation,"),
  li(MARKETING, "Demande de connexion",
    "[Prénom], je construis Parcel, un vendeur IA pour l'e-commerce. Vous payez pour amener du trafic sur [Entreprise] ; ceux qui hésitent sur [Cas d'usage] repartent. Curieux de savoir comment vous suivez ça."),
  li(MARKETING, "Premier contact",
    "Bonjour [Prénom], merci pour la connexion.\n\nUne question d'acquisition : savez-vous aujourd'hui quelles questions bloquent l'achat chez vos visiteurs, ou c'est une boîte noire après le clic ?"),
  li(MARKETING, "Relance",
    "Dernier message. Si le sujet de la conversion après le clic remonte dans vos priorités, on mesure par A/B test avec groupe témoin, jamais par déclaration. Bonne continuation."),
];

const force = process.argv.includes("--force");
const url = process.env.DATABASE_URL ?? "";
const isTest = url.includes("localhost:54329");
console.log(`Base visée : ${isTest ? "TEST (localhost:54329)" : url.replace(/:\/\/[^@]*@/, "://***@") || "(DATABASE_URL vide)"}`);
if (!isTest) console.log("⚠  Ce n'est pas la base de test. Pour la production, passer par : sh scripts/with-prod-db.sh node scripts/seed-templates.mjs");

let created = 0;
let replaced = 0;
let kept = 0;
for (const t of TEMPLATES) {
  const existing = await prisma.emailTemplate.findFirst({ where: { name: t.name, channel: t.channel }, select: { id: true } });
  if (!existing) {
    await prisma.emailTemplate.create({ data: t });
    created++;
  } else if (force) {
    await prisma.emailTemplate.update({ where: { id: existing.id }, data: t });
    replaced++;
  } else {
    kept++;
  }
}
console.log(`${TEMPLATES.length} modèles : ${created} créés, ${replaced} remplacés, ${kept} déjà présents et laissés tels quels.`);
if (kept && !force) console.log("Relancer avec --force pour écraser les modèles existants portant ces noms.");
await prisma.$disconnect();

import { differenceInCalendarDays, format } from "date-fns";
import { fr } from "date-fns/locale";
import { shortUrl } from "@/lib/format";
import { createElement, type ReactNode } from "react";
import { clientQuestion, rolePitch } from "@/lib/rolePitch";
import type { PitchVars } from "@/lib/pitchTypes";
import type { PainProblem } from "@/lib/painPoints";

/** Valeurs disponibles pour personnaliser les modèles (issues de la fiche client et du compte connecté). */
export type TemplateVars = {
  prenom: string;
  nom: string;
  entreprise: string;
  fonction?: string | null;
  email?: string | null;
  telephone?: string | null;
  ville?: string | null;
  secteur?: string | null;
  site?: string | null;
  produits?: string | null;
  cms?: string | null;
  monPrenom?: string | null;
  monNom?: string | null;
  /** Accroche et questions adaptées au poste du contact (voir rolePitch). */
  accrochePoste?: string | null;
  questionsPoste?: string | null;
  /** Demande client réaliste selon ce que vend la boutique (accroches métier du playbook). */
  questionClient?: string | null;
  /** Outils déjà en place (Ask Dialog, iAdvize…). */
  concurrent?: string | null;
  /** Démo de Parcel sur le catalogue de la boutique (fiche › Lien démo). */
  lienDemo?: string | null;
  /** Observations du playbook remplies par l'IA d'après le site (lib/pitchVars) : univers, catégorie, cas d'usage… */
  univers?: string | null;
  categorie?: string | null;
  casUsage?: string | null;
  typeProduits?: string | null;
  produit?: string | null;
  besoin?: string | null;
  produitA?: string | null;
  produitB?: string | null;
  /** Problème du secteur mis en avant dans ce mail (lib/painPoints › mailPain) : intitulé, ce que vit le client, question, apport de Parcel. */
  probleme?: string | null;
  descriptionProbleme?: string | null;
  questionDecouverte?: string | null;
  apportParcel?: string | null;
  /** Le contact précédent avec cette personne, pour que les canaux se répondent : « suite à mon mail de mardi », « suite à mon appel d'hier ». */
  filRouge?: string | null;
  /** Variables personnelles de l'utilisateur (« Lien Calendly », « Signature »…), indexées par nom normalisé. */
  custom?: Record<string, string>;
};
type VarKey = Exclude<keyof TemplateVars, "custom">;

/** Libellés reconnus entre crochets, en minuscules sans accents ni espaces (ex. « [Nom prospect] » → « nomprospect »). */
const ALIASES: Record<string, VarKey> = {
  filrouge: "filRouge",
  derniercontact: "filRouge",
  contactprecedent: "filRouge",
  prenom: "prenom",
  prenomprospect: "prenom",
  prenomcontact: "prenom",
  prenomduprospect: "prenom",
  prenomducontact: "prenom",
  prenom1: "prenom",
  nom: "nom",
  nomprospect: "nom",
  nomcontact: "nom",
  nomduprospect: "nom",
  nomducontact: "nom",
  nomcomplet: "nom",
  prenomnom: "nom",
  prospect: "nom",
  contact: "nom",
  interlocuteur: "nom",
  entreprise: "entreprise",
  nomentreprise: "entreprise",
  nomdelentreprise: "entreprise",
  societe: "entreprise",
  nomsociete: "entreprise",
  enseigne: "entreprise",
  boutique: "entreprise",
  marque: "entreprise",
  fonction: "fonction",
  poste: "fonction",
  role: "fonction",
  email: "email",
  mail: "email",
  telephone: "telephone",
  tel: "telephone",
  ville: "ville",
  secteur: "secteur",
  site: "site",
  siteweb: "site",
  siteinternet: "site",
  produits: "produits",
  nombredeproduits: "produits",
  nbproduits: "produits",
  cms: "cms",
  cmsstack: "cms",
  monprenom: "monPrenom",
  signature: "monNom",
  monnom: "monNom",
  expediteur: "monNom",
  accrocheposte: "accrochePoste",
  accrocheselonposte: "accrochePoste",
  argumentposte: "accrochePoste",
  questionsposte: "questionsPoste",
  questionsselonposte: "questionsPoste",
  questionclient: "questionClient",
  questionclientrealiste: "questionClient",
  vraiequestionclient: "questionClient",
  demandeclient: "questionClient",
  concurrent: "concurrent",
  concurrents: "concurrent",
  solution: "concurrent",
  outil: "concurrent",
  liendemo: "lienDemo",
  demo: "lienDemo",
  liendedemo: "lienDemo",
  univers: "univers",
  enjeuouunivers: "univers",
  categorie: "categorie",
  casdusage: "casUsage",
  casdusagecx: "casUsage",
  casdusageprecis: "casUsage",
  casclient: "casUsage",
  casclienttresprecis: "casUsage",
  typedeproduits: "typeProduits",
  produitsgammes: "typeProduits",
  produit: "produit",
  exempledebesoin: "besoin",
  besoin: "besoin",
  produita: "produitA",
  produitb: "produitB",
  probleme: "probleme",
  problemesecteur: "probleme",
  painpoint: "probleme",
  descriptionprobleme: "descriptionProbleme",
  detailprobleme: "descriptionProbleme",
  questiondecouverte: "questionDecouverte",
  questiondedecouverte: "questionDecouverte",
  questionprobleme: "questionDecouverte",
  apportparcel: "apportParcel",
  apportdeparcel: "apportParcel",
  reponseparcel: "apportParcel",
};

const LEGACY: Record<string, VarKey> = { "{{prenom}}": "prenom", "{{nom}}": "nom", "{{entreprise}}": "entreprise" };
// Un texte de lien « [texte](https://…) » n'est pas une variable.
const TOKEN = /(\{\{(?:prenom|nom|entreprise)\}\}|\[[^[\]\n]{1,40}\](?!\(https?:))/g;

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** Valeur d'un marqueur, ou null s'il n'est pas reconnu / pas renseigné sur la fiche. */
function resolve(token: string, vars: TemplateVars): { value: string | null; known: boolean } {
  const legacy = LEGACY[token];
  if (legacy) return { value: vars[legacy] ?? "", known: true };
  const custom = vars.custom?.[normalize(token.slice(1, -1))];
  if (custom) return { value: custom, known: true };
  const key = ALIASES[normalize(token.slice(1, -1))];
  if (!key) return { value: null, known: false };
  const v = vars[key];
  return { value: v ? String(v) : null, known: true };
}

/** Remplace les marqueurs {{prenom}} et [Nom prospect]-like ; un marqueur sans valeur est laissé tel quel. */
/** Sans prénom connu (boîte contact@, standard) : « Bonjour [Prénom], » devient « Bonjour, » plutôt qu'un crochet à compléter. */
const GREETING = /\b(Bonjour|Bonsoir|Salut|Hello)\s+\[(?:pr[ée]nom|PR[ÉE]NOM)[^\]\n]{0,20}\]\s*,/gi;
/** [Fil rouge] sans contact précédent (premier message) : retiré avec la virgule ou l'espace qui le précède, la phrase reste correcte. */
const NO_THREAD = /[ \t]*,?[ \t]*\[(?:fil\s*rouge|dernier\s*contact|contact\s*pr[ée]c[ée]dent)\]/gi;
const greet = (text: string, vars: TemplateVars) => {
  const threaded = vars.filRouge ? text : text.replace(NO_THREAD, "");
  return vars.prenom ? threaded : threaded.replace(GREETING, "$1,");
};

/** Canal d'un échange de l'historique, s'il vient de nous (appel, mail envoyé, message LinkedIn ou WhatsApp) ; null sinon (réponse reçue, note). */
export type TouchChannel = "EMAIL" | "CALL" | "LINKEDIN" | "WHATSAPP";
export function touchChannel(i: { type: string; subject?: string | null }): TouchChannel | null {
  if (i.type === "CALL") return "CALL";
  if (i.type === "EMAIL") return "EMAIL";
  return i.subject === "LinkedIn" ? "LINKEDIN" : i.subject === "WhatsApp" ? "WHATSAPP" : null;
}
/** Dernier contact venu de nous avec une personne, parmi des échanges (les plus récents d'abord ou non). */
export function lastTouchOf<T extends { type: string; subject?: string | null; date: string | Date; contactId?: string | null }>(items: T[], contactId: string | null | undefined) {
  if (!contactId) return null;
  const mine = items.filter((i) => i.contactId === contactId && touchChannel(i)).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  return mine[0] ? { channel: touchChannel(mine[0])!, at: mine[0].date } : null;
}
const TOUCH: Record<TouchChannel, string> = { EMAIL: "mon mail", CALL: "mon appel", LINKEDIN: "mon message LinkedIn", WHATSAPP: "mon message WhatsApp" };
/** « suite à mon mail de mardi », « suite à mon appel d'hier », « suite à mon message LinkedIn du 3 novembre ». */
export function filRougeOf(touch: { channel: TouchChannel; at: string | Date } | null | undefined, now = new Date()): string | null {
  if (!touch) return null;
  const at = new Date(touch.at);
  const days = differenceInCalendarDays(now, at);
  const when = days <= 0 ? "de tout à l'heure" : days === 1 ? "d'hier" : days < 7 ? `de ${format(at, "EEEE", { locale: fr })}` : `du ${format(at, "d MMMM", { locale: fr })}`;
  return `suite à ${TOUCH[touch.channel]} ${when}`;
}

export function fillTemplate(text: string, vars: TemplateVars) {
  return greet(text, vars).replace(TOKEN, (token) => resolve(token, vars).value ?? token);
}

/** Comme fillTemplate, en mettant en valeur les données personnalisées et en signalant les marqueurs à compléter. */
function tokenNodes(text: string, vars: TemplateVars, keyBase: string): ReactNode[] {
  return text.split(TOKEN).map((part, i) => {
    if (i % 2 === 0) return part;
    const { value, known } = resolve(part, vars);
    if (value !== null) return createElement("span", { key: `${keyBase}${i}`, className: "text-blue-700 font-semibold" }, value);
    return createElement(
      "span",
      {
        key: `${keyBase}${i}`,
        className: "rounded bg-amber-100 px-1 text-amber-800 font-semibold",
        title: known ? "Information absente de la fiche client : à compléter" : "Marqueur non reconnu : à compléter à la main",
      },
      part
    );
  });
}

/** Lien sur un texte dans un modèle : [texte du lien](https://adresse). */
const LINK = /\[((?:[^\[\]\n]|\[[^\[\]\n]{1,40}\]){1,300})\]\((https?:\/\/[^\s)]+)\)/g;

/** **gras** et *italique* (même syntaxe que lib/mailHtml), variables comprises. */
const FORMAT = /\*\*([^*\n]+?)\*\*|(^|[^*\w])\*([^*\n]+?)\*(?!\*)/g;
function formattedNodes(text: string, vars: TemplateVars, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(FORMAT)) {
    const lead = m[2] ?? "";
    out.push(...tokenNodes(text.slice(last, m.index) + lead, vars, `${keyBase}p${m.index}-`));
    const inner = m[1] ?? m[3];
    out.push(createElement(m[1] !== undefined ? "strong" : "em", { key: `${keyBase}f${m.index}` }, ...tokenNodes(inner, vars, `${keyBase}f${m.index}-`)));
    last = m.index! + m[0].length;
  }
  out.push(...tokenNodes(text.slice(last), vars, `${keyBase}e-`));
  return out;
}

/** Aperçu d'un modèle : variables remplies et mises en valeur, liens, gras et italique affichés comme dans le mail. */
export function fillTemplateNodes(raw: string, vars: TemplateVars): ReactNode[] {
  const text = greet(raw, vars);
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    out.push(...formattedNodes(text.slice(last, m.index), vars, `t${m.index}-`));
    out.push(
      createElement(
        "a",
        { key: `l${m.index}`, href: m[2], target: "_blank", rel: "noopener noreferrer", className: "text-blue-700 underline", title: m[2] },
        ...formattedNodes(m[1], vars, `l${m.index}-`)
      )
    );
    last = m.index! + m[0].length;
  }
  out.push(...formattedNodes(text.slice(last), vars, "e-"));
  return out;
}

/** Construit les variables de modèle à partir des données de la fiche client. */
export function templateVarsFrom(input: {
  contactName?: string | null;
  contactRole?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  companyName: string;
  city?: string | null;
  sector?: string | null;
  website?: string | null;
  productCount?: number | null;
  cms?: string | null;
  /** Outils concurrents déjà en place sur le site. */
  competitors?: string[] | null;
  demoUrl?: string | null;
  /** Personnalisation écrite par l'IA (Company.pitch). */
  pitch?: PitchVars | null;
  /** Problème du secteur mis en avant (mailPain : selon l'étape du mail, le secteur et la fonction du contact). */
  pain?: PainProblem | null;
  meName?: string | null;
  /** Dernier contact venu de nous avec cette personne (lastTouchOf) : la variable [Fil rouge]. */
  lastTouch?: { channel: TouchChannel; at: string | Date } | null;
  /** Variables personnelles (nom → valeur), voir Gestion › Mes variables. */
  custom?: Record<string, string>;
}): TemplateVars {
  const contactName = input.contactName && input.contactName !== "Contact" ? input.contactName : "";
  const cap = (s: string | null | undefined) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : null);
  const pitch = rolePitch(input.contactRole, input.companyName);
  return {
    prenom: contactName.split(" ")[0] ?? "",
    nom: contactName,
    entreprise: input.companyName,
    fonction: input.contactRole,
    email: input.contactEmail,
    telephone: input.contactPhone,
    ville: cap(input.city),
    secteur: input.sector,
    site: input.website ? shortUrl(input.website) : null,
    produits: input.productCount != null ? input.productCount.toLocaleString("fr-FR") : null,
    cms: input.cms,
    monPrenom: input.meName?.split(" ")[0] ?? null,
    monNom: input.meName,
    accrochePoste: pitch.accroche,
    questionsPoste: pitch.questions,
    // La question écrite par l'IA d'après le site passe avant l'accroche métier générique du secteur.
    questionClient: input.pitch?.questionClient || clientQuestion(input.companyName, input.website, input.sector),
    concurrent: input.competitors?.length ? input.competitors.join(", ") : null,
    lienDemo: input.demoUrl,
    univers: input.pitch?.univers,
    categorie: input.pitch?.categorie,
    casUsage: input.pitch?.casUsage,
    typeProduits: input.pitch?.typeProduits,
    produit: input.pitch?.produit,
    besoin: input.pitch?.besoin,
    produitA: input.pitch?.produitA,
    produitB: input.pitch?.produitB,
    probleme: input.pain?.text,
    descriptionProbleme: input.pain?.description,
    questionDecouverte: input.pain?.question,
    apportParcel: input.pain?.answer,
    filRouge: filRougeOf(input.lastTouch),
    custom: Object.fromEntries(Object.entries(input.custom ?? {}).map(([name, value]) => [normalize(name), value])),
  };
}

/** Marqueurs [entre crochets] encore présents dans un texte (donc pas remplis). */
export const unresolvedTokens = (text: string) => Array.from(new Set(text.match(/\[[^[\]\n]{1,40}\](?!\(https?:)/g) ?? []));

/** Aide affichée à côté de l'éditeur de modèles. */
export const TEMPLATE_HELP = [
  "[Fil rouge]",
  "[Prénom]",
  "[Nom prospect]",
  "[Fonction]",
  "[Entreprise]",
  "[Ville]",
  "[Secteur]",
  "[Site]",
  "[Nombre de produits]",
  "[CMS]",
  "[Accroche poste]",
  "[Questions poste]",
  "[Question client]",
  "[Problème]",
  "[Description problème]",
  "[Question découverte]",
  "[Apport Parcel]",
  "[Concurrent]",
  "[Lien démo]",
  "[Mon prénom]",
  "[Signature]",
  "[texte du lien](https://…)",
  "**gras**",
  "*italique*",
];

/** Exemple de fiche pour l'aperçu des modèles hors d'une fiche (Gestion) : tes propres variables et ton prénom sont ceux de ton compte. */
export const sampleTemplateVars = (meName: string | null | undefined, custom: Record<string, string> = {}): TemplateVars =>
  templateVarsFrom({
    contactName: "Léa Martin",
    contactRole: "Responsable e-commerce",
    contactEmail: "lea.martin@maison-lumiere.fr",
    contactPhone: "06 12 34 56 78",
    companyName: "Maison Lumière",
    city: "Lyon",
    sector: "Maison & déco",
    website: "https://www.maison-lumiere.fr",
    productCount: 320,
    cms: "Shopify",
    // Aperçu : un mail envoyé il y a deux jours (« suite à mon mail de … »).
    lastTouch: { channel: "EMAIL", at: new Date(Date.now() - 2 * 86_400_000) },
    pain: {
      id: "exemple",
      text: "Dimensions et place disponible",
      description: "Le canapé passe-t-il la porte ? La table tient-elle dans la pièce ? Le client n'ose pas commander.",
      question: "Combien de retours sont dus à une erreur de dimensions ?",
      answer: "Vérifie les dimensions du produit par rapport aux contraintes données par le client.",
    },
    meName,
    custom,
  });

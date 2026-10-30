import { prisma } from "@/lib/prisma";
import { askClaude } from "@/lib/ai";
import { siteText } from "@/lib/aiMail";
import { companyCmsLabels } from "@/lib/labels";
import type { Prisma } from "@/generated/prisma";
import { PITCH_KEYS, type PitchVars } from "@/lib/pitchTypes";

/**
 * Personnalisation des mails par l'IA : Claude lit la page d'accueil de la boutique et remplit les observations que le playbook demande
 * ([UNIVERS], [CATÉGORIE], [CAS D'USAGE]…). Gardées sur la fiche (Company.pitch) : le commercial relit au lieu d'écrire.
 * Rien d'inventé : un champ dont le site ne dit rien reste vide (le crochet reste alors orange, à compléter).
 */
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: PITCH_KEYS,
  properties: Object.fromEntries(PITCH_KEYS.map((k) => [k, { type: "string" }])),
};

const SYSTEM = [
  "Tu prépares la personnalisation d'un mail de prospection de Parcel, un vendeur IA pour sites e-commerce (le client explique son besoin, l'IA compare le catalogue et recommande).",
  "À partir de l'extrait du site d'une boutique, remplis chaque champ par un court groupe nominal en français, à insérer tel quel dans une phrase :",
  "- univers : ce que vend la boutique, vu par le client (ex. « le trail et la randonnée ») ;",
  "- categorie : une catégorie précise où le conseil compte (ex. « les chaussures de trail ») ;",
  "- casUsage : une situation d'achat où le client hésite (ex. « le choix d'une chaussure selon le terrain ») ;",
  "- questionClient : une vraie question qu'un client poserait, à la première personne, finissant par « ? » ;",
  "- typeProduits : les produits au pluriel (ex. « chaussures et sacs ») ; produit : un type de produit au singulier (ex. « chaussure de trail ») ;",
  "- besoin : un besoin concret (ex. « une tente légère pour un premier bivouac ») ;",
  "- produitA, produitB : deux produits ou gammes proches entre lesquels on hésite, vus sur le site.",
  "N'invente rien : si le site ne permet pas de remplir un champ, laisse une chaîne vide. Pas de majuscule en début de champ (sauf questionClient et noms propres), pas de point final.",
].join("\n");

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().replace(/[.;]$/, "").slice(0, 160);

/** Remplit (ou rafraîchit) la personnalisation d'une fiche. Null si le site est illisible ou si l'IA n'a rien trouvé. */
export async function personalizeCompany(companyId: string): Promise<PitchVars | null> {
  const c = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true, name: true, website: true, sector: true, cms: true, productCount: true, shopCategory: true } });
  if (!c) return null;
  const site = await siteText(c.id, c.website);
  await prisma.company.update({ where: { id: companyId }, data: { pitchAt: new Date() } });
  if (!site) return null;
  const prompt = [
    `Entreprise : ${c.name}`,
    c.sector || c.shopCategory ? `Secteur : ${c.sector || c.shopCategory}` : null,
    c.cms ? `Plateforme : ${companyCmsLabels[c.cms]}` : null,
    c.productCount ? `Produits en ligne : ${c.productCount}` : null,
    `Extrait de la page d'accueil du site :\n${site}`,
  ].filter(Boolean).join("\n");
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse((await askClaude({ system: SYSTEM, prompt, maxTokens: 1200, effort: "low", schema: SCHEMA })).match(/\{[\s\S]*\}/)?.[0] ?? "{}");
  } catch {
    return null;
  }
  const vars = Object.fromEntries(PITCH_KEYS.map((k) => [k, clean(raw[k])]).filter(([, v]) => v)) as PitchVars;
  if (!Object.keys(vars).length) return null;
  await prisma.company.update({ where: { id: companyId }, data: { pitch: vars as Prisma.InputJsonValue } });
  return vars;
}

/**
 * Chaque matin : les mails du cycle à envoyer aujourd'hui pour des fiches avec un Tier jamais personnalisées (quelques dizaines, l'IA lit le site).
 * Le commercial trouve ses mails déjà personnalisés en ouvrant le cockpit.
 */
export async function personalizeDueMails(limit = 60): Promise<{ done: number; empty: number }> {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  const rows = await prisma.calendarEntry.findMany({
    where: { status: "PLANNED", type: { in: ["EMAIL", "FOLLOW_UP"] }, date: { lte: end }, company: { is: { tier: { not: null }, pitchAt: null, website: { not: null } } } },
    select: { companyId: true },
    distinct: ["companyId"],
    take: limit,
  });
  let done = 0;
  let empty = 0;
  for (const r of rows) {
    if (!r.companyId) continue;
    if (await personalizeCompany(r.companyId).catch(() => null)) done++;
    else empty++;
  }
  return { done, empty };
}

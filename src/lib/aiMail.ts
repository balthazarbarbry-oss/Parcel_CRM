import { prisma } from "@/lib/prisma";
import { askClaude } from "@/lib/ai";
import { safeFetchText } from "@/lib/safeFetch";
import { companyCmsLabels } from "@/lib/labels";
import { pickForChannel } from "@/lib/contactPlan";
import { getMyVars } from "@/lib/myVars";
import { getPainGrid } from "@/lib/painGrid";
import { mailPain } from "@/lib/painPoints";
import { sentMailCounts } from "@/lib/cycleEngine";
import { MAIL_STEPS } from "@/lib/salesCycle";
import { ROLE_LABELS, roleFamilyOf, rolePitch } from "@/lib/rolePitch";
import { bestTemplate, forTier } from "@/lib/templateTarget";

/**
 * Rédaction assistée d'un mail de prospection : Claude écrit un premier mail ou une relance personnalisés d'après la fiche (secteur, CMS,
 * catalogue), le site de l'entreprise, l'historique des échanges et les modèles de l'équipe (pour l'offre et le ton).
 * Le texte revient à l'écran pour être relu et modifié : rien n'est envoyé, le brouillon Gmail n'est créé qu'après validation.
 */
export type AiMail = { subject: string; body: string; kind: "first" | "relance"; to: string; contactName: string; contactId: string; site: boolean };

const SITE_TTL_MS = 14 * 86_400_000;

function pageToText(html: string) {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  const desc = html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)/i)?.[1] ?? "";
  const body = html
    .replace(/<(script|style|noscript|svg|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#?\w+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return `${title.trim()}\n${desc.trim()}\n${body}`.slice(0, 3000);
}

/** Texte de la page d'accueil du site (gardé 14 jours) : de quoi parler de leurs produits, sans inventer. */
export async function siteText(companyId: string, website: string | null): Promise<string | null> {
  if (!website) return null;
  const key = `siteText:${companyId}`;
  const cached = await prisma.setting.findUnique({ where: { key } });
  if (cached) {
    try {
      const v = JSON.parse(cached.value) as { at: number; text: string };
      if (Date.now() - v.at < SITE_TTL_MS) return v.text || null;
    } catch {}
  }
  let text = "";
  try {
    const url = /^https?:\/\//i.test(website) ? website : `https://${website}`;
    const page = await safeFetchText(new URL(url).origin, { timeoutMs: 7000, maxBytes: 600_000 });
    if (page.status < 400) text = pageToText(page.text);
  } catch {}
  const value = JSON.stringify({ at: Date.now(), text });
  await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  return text || null;
}

function parseJson(text: string): { subject?: string; body?: string } {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return {};
  try {
    return JSON.parse(m[0]);
  } catch {
    return {};
  }
}

export async function draftWithAi(input: { companyId: string; contactId?: string | null; instructions?: string | null; me: { uid: string; displayName: string } }): Promise<AiMail> {
  const company = await prisma.company.findUnique({ where: { id: input.companyId }, include: { contacts: true } });
  if (!company) throw new Error("Entreprise introuvable");
  const chosen = company.contacts.find((c) => c.id === input.contactId && (c.email || c.email2));
  const contact = chosen ?? pickForChannel(company.contacts, "EMAIL") ?? company.contacts.find((c) => c.email || c.email2);
  const to = contact?.email ?? contact?.email2;
  if (!contact || !to) throw new Error("Aucun email connu pour cette entreprise : ajoute-le sur la fiche.");

  const [sentBefore, history, templates, vars, site, grid, sent] = await Promise.all([
    prisma.calendarEntry.count({ where: { companyId: company.id, status: "DONE", type: { in: ["EMAIL", "FOLLOW_UP"] }, OR: [{ contactId: contact.id }, { contactId: null }] } }),
    prisma.interaction.findMany({ where: { companyId: company.id }, orderBy: { date: "desc" }, take: 8, select: { type: true, subject: true, content: true, date: true } }),
    prisma.emailTemplate.findMany({ where: { channel: "EMAIL" }, orderBy: { createdAt: "desc" }, select: { name: true, subject: true, body: true, roles: true, cms: true, sectors: true, tiers: true } }),
    getMyVars(input.me.uid),
    siteText(company.id, company.website),
    getPainGrid(),
    sentMailCounts(company.id),
  ]);
  const kind: AiMail["kind"] = sentBefore > 0 ? "relance" : "first";
  // Mêmes critères que les modèles : l'étape (premier mail ou relance), le Tier et le secteur de la boutique, la fonction du contact.
  const family = roleFamilyOf(contact.role);
  // Jamais un modèle d'un autre Tier comme référence.
  const ofTier = forTier(templates, company.tier);
  const ofKind = ofTier.filter((t) => (kind === "relance" ? /relance/i : /premier|contact/i).test(t.name));
  const best = bestTemplate(ofKind, family, company.cms, !!company.demoUrl, company.sector, company.tier);
  const reference = [...(best ? [best] : []), ...ofKind, ...ofTier].filter((t, i, all) => all.indexOf(t) === i).slice(0, 2);
  const pain = mailPain(grid, company, family, Math.min(sent.get(contact.id) ?? 0, MAIL_STEPS.length - 1));

  const system = [
    "Tu écris des mails de prospection B2B en français pour l'équipe commerciale de Parcel.",
    "Ton : naturel, direct, chaleureux, jamais racoleur ; vouvoiement ; phrases courtes ; pas de jargon marketing ni de superlatifs.",
    "Un premier mail fait 60 à 120 mots ; une relance 30 à 70 mots, sans répéter le premier mail.",
    "Personnalise avec un détail concret et vrai tiré du site ou de la fiche (produits, catalogue, secteur, CMS). N'invente aucun fait, chiffre ou client.",
    "Termine par une seule question simple qui appelle une réponse (par exemple un créneau de 15 minutes).",
    "N'écris ni signature, ni formule de fin avec un nom : la signature est ajoutée ensuite.",
    "N'utilise aucun marqueur à compléter entre crochets.",
    "Si les modèles de l'équipe contiennent des liens au format [texte du lien](https://…) (prise de rendez-vous, essai de l'application…), garde-les dans ton mail avec exactement ce format et la même adresse, sur une phrase naturelle.",
    'Réponds uniquement avec un objet JSON : {"subject": "...", "body": "..."} (body en texte brut, retours à la ligne avec \\n).',
  ].join("\n");

  const lines = [
    `Type de mail : ${kind === "first" ? "premier contact" : `relance n°${sentBefore} (le prospect n'a pas répondu)`}`,
    `Expéditeur : ${input.me.displayName}, Parcel`,
    `Destinataire : ${contact.name}${contact.role ? `, ${contact.role}` : ""}${contact.isDecisionMaker ? " (décideur)" : ""}`,
    `Entreprise : ${company.name}${company.city ? ` (${company.city})` : ""}`,
    company.sector ? `Secteur : ${company.sector}` : null,
    company.cms ? `Plateforme e-commerce : ${companyCmsLabels[company.cms]}` : null,
    company.productCount ? `Nombre de produits en ligne : ${company.productCount}` : null,
    company.website ? `Site : ${company.website}` : null,
    company.notes ? `Notes internes sur l'entreprise : ${company.notes.slice(0, 600)}` : null,
    pain
      ? `Problème à mettre en avant dans ce mail (un autre à chaque relance) : ${pain.text}${pain.description ? `. ${pain.description}` : ""}${pain.answer ? `\nCe que Parcel y apporte : ${pain.answer}` : ""}${pain.question ? `\nQuestion de découverte possible : ${pain.question}` : ""}`
      : null,
    `Focus pour sa fonction (${ROLE_LABELS[family]}) : ${rolePitch(contact.role, company.name).accroche}`,
    history.length
      ? `Historique récent :\n${history.map((h) => `- ${h.date.toISOString().slice(0, 10)} ${h.type}${h.subject ? ` (${h.subject})` : ""} : ${h.content.slice(0, 200)}`).join("\n")}`
      : null,
    site ? `Extrait de la page d'accueil du site :\n${site}` : null,
    reference.length
      ? `Modèles de l'équipe (pour l'offre de Parcel, les liens et le ton ; ne pas recopier mot pour mot) :\n${reference.map((t) => `--- ${t.name}\nObjet : ${t.subject}\n${t.body}`).join("\n")}`
      : "Parcel propose un vendeur IA pour les boutiques en ligne (conseil client automatisé sur le site).",
    Object.keys(vars).length ? `Informations utiles de l'expéditeur : ${Object.entries(vars).map(([k, v]) => `${k} = ${v}`).join(" ; ")}` : null,
    input.instructions?.trim() ? `Consignes particulières : ${input.instructions.trim().slice(0, 500)}` : null,
  ].filter(Boolean);

  const out = parseJson(await askClaude({ system, prompt: lines.join("\n\n"), maxTokens: 900 }));
  const subject = String(out.subject ?? "").trim().slice(0, 200);
  const body = String(out.body ?? "").replace(/\r\n/g, "\n").trim().slice(0, 5000);
  if (!subject || !body) throw new Error("L'IA n'a pas renvoyé de mail exploitable : réessaie.");
  return { subject, body, kind, to, contactName: contact.name, contactId: contact.id, site: !!site };
}

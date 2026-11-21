import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { createTracker, markTrackerSent, pixelHtml, trackingEnabled } from "@/lib/mailTracking";
import { currentUser } from "@/lib/currentUser";
import { pickTestSubject } from "@/lib/subjectTest";
import { getGoogleAccount, hasGmailAccess } from "@/lib/google";
import { GmailAuthError, createDraft, draftUrl, findLastSentTo, getSignature, sendMessage } from "@/lib/gmail";
import { htmlToText, htmlWithSignature, linksToText, stripTrailingSignature, textToHtml } from "@/lib/mailHtml";
import { gmailComposeUrl } from "@/lib/gmailCompose";
import { pickForChannel } from "@/lib/contactPlan";
import { fillTemplate, lastTouchOf, templateVarsFrom, unresolvedTokens } from "@/lib/templateVars";
import { getMyVars } from "@/lib/myVars";
import { companyCmsLabels } from "@/lib/labels";
import { DOCS_TEMPLATE_ID, builtinTemplate } from "@/lib/stageTemplates";
import { bestTemplate, forTier } from "@/lib/templateTarget";
import { getPainGrid } from "@/lib/painGrid";
import { mailPain } from "@/lib/painPoints";
import { sentMailCounts } from "@/lib/cycleEngine";
import { MAIL_STEPS } from "@/lib/salesCycle";
import { roleFamilyOf } from "@/lib/rolePitch";
import { competitorsOf } from "@/lib/competitors";
import { pitchOf } from "@/lib/pitchTypes";
import { AttachmentError, attachmentsFor, crmSignature, getFavoriteTemplate, mailDocuments } from "@/lib/mailAssets";

export type DraftResult =
  | {
      ok: true;
      /** Lien à ouvrir : le brouillon Gmail, ou à défaut la fenêtre de rédaction pré-remplie. */
      url: string;
      mode: "draft" | "compose";
      to: string;
      subject: string;
      /** Marqueurs [entre crochets] restés sans valeur (à compléter dans le brouillon ou dans Gestion › Mes variables). */
      missing: string[];
      /** Relance placée dans le fil de discussion du premier mail. */
      threaded: boolean;
      /** La signature Gmail de l'utilisateur (image et mise en forme comprises) a été ajoutée au brouillon. */
      signature: boolean;
      /** Aucune signature n'a été trouvée dans Gmail : le brouillon reste en mise en forme (HTML), la signature s'insère donc avec son image et son style. */
      signatureNote?: string;
      /** Pourquoi on a dû se rabattre sur la fenêtre de rédaction. */
      warning?: string;
    }
  | { ok: false; error: string };

type MailInput = {
  companyId: string;
  contactId?: string | null;
  templateId?: string | null;
  /** Réponse à un mail du prospect : dans son fil de discussion, sans modèle de relance. */
  reply?: boolean;
  /** Placer le mail dans le fil du mail précédent (par défaut : oui dès qu'un mail a déjà été envoyé à ce contact). */
  thread?: boolean;
  /** Mail déjà rédigé (relu dans la fenêtre d'envoi, ou rédigé par l'IA) : utilisé à la place du modèle. */
  custom?: { subject: string; body: string } | null;
  /** Documents de Gestion › Signature & PJ à joindre (par défaut : ceux cochés « joindre automatiquement »). */
  attachIds?: string[] | null;
};

/**
 * Prépare un mail de prospection : destinataire, objet, message avec toutes les variables remplies (sans la formule de signature :
 * la signature Gmail, ou à défaut le nom de l'expéditeur, est ajoutée à l'envoi), fil de discussion pour une relance.
 */
async function prepareMail(input: MailInput) {
  const user = await currentUser();
  if (!user) return { ok: false as const, error: "Non connecté" };

  const company = await prisma.company.findUnique({ where: { id: input.companyId }, include: { contacts: true } });
  if (!company) return { ok: false as const, error: "Entreprise introuvable" };
  const chosen = company.contacts.find((c) => c.id === input.contactId && (c.email || c.email2));
  const contact = chosen ?? pickForChannel(company.contacts, "EMAIL") ?? company.contacts.find((c) => c.email || c.email2) ?? null;
  const to = contact?.email ?? contact?.email2 ?? null;
  if (!contact || !to) return { ok: false as const, error: "Aucun email connu pour cette entreprise : ajoute-le sur la fiche." };

  const contactedBefore =
    (await prisma.calendarEntry.count({
      where: { companyId: company.id, status: "DONE", type: { in: ["EMAIL", "FOLLOW_UP"] }, OR: [{ contactId: contact.id }, { contactId: null }] },
    })) > 0;

  const templates = await prisma.emailTemplate.findMany({ where: { channel: "EMAIL" }, orderBy: { createdAt: "desc" } });
  const pattern = contactedBefore ? /relance/i : /premier|contact/i;
  const favorite = !contactedBefore && !input.reply ? await getFavoriteTemplate(user.uid) : null;
  // Sans modèle choisi : celui de l'étape (premier contact ou relance) écrit pour la fonction du contact et le CMS de la boutique.
  const family = roleFamilyOf(contact.role);
  // Un modèle écrit pour le secteur ou le Tier de la boutique (à cette étape) passe avant le favori.
  const forSector = bestTemplate(templates.filter((t) => (t.sectors.length || t.tiers.length) && pattern.test(t.name)), family, company.cms, !!company.demoUrl, company.sector, company.tier);
  const found =
    // Mail d'envoi de documentation : ton propre modèle « Documentation… » s'il existe, sinon celui par défaut du CRM.
    (input.templateId === DOCS_TEMPLATE_ID ? templates.find((t) => /documentation|plaquette/i.test(t.name)) : undefined) ??
    templates.find((t) => t.id === input.templateId) ??
    builtinTemplate(input.templateId) ??
    forSector ??
    // Modèle favori (★) : proposé par défaut pour un nouveau mail ; une relance garde le modèle de relance.
    (favorite ? forTier(templates, company.tier).find((t) => t.id === favorite) : undefined) ??
    bestTemplate(templates.filter((t) => pattern.test(t.name)), family, company.cms, !!company.demoUrl, company.sector, company.tier) ??
    bestTemplate(templates.filter((t) => /premier|contact/i.test(t.name)), family, company.cms, !!company.demoUrl, company.sector, company.tier) ??
    bestTemplate(templates, family, company.cms, !!company.demoUrl, company.sector, company.tier) ??
    // Jamais un modèle écrit pour un autre Tier, même en dernier recours.
    forTier(templates, company.tier)[0];
  const custom = input.custom && input.custom.subject.trim() && input.custom.body.trim()
    ? { subject: input.custom.subject.trim().slice(0, 300), body: input.custom.body.trim().slice(0, 8000) }
    : null;
  // Réponse à un prospect : simple formule d'appel, à toi d'écrire le reste.
  // Test d'objets en cours sur ce modèle : un des objets testés, tiré au hasard.
  const testSubject = !custom && !input.reply && found ? await pickTestSubject(found.id) : null;
  const template =
    custom ??
    (input.reply ? { subject: found?.subject ?? `${company.name} × Parcel`, body: "Bonjour [Prénom],\n\n" } : found && testSubject ? { ...found, subject: testSubject } : found);
  if (!template) return { ok: false as const, error: "Aucun modèle de mail : crée-en un dans Gestion." };

  const account = await getGoogleAccount(user.uid, "MAIL");
  const gmailOk = !!account && hasGmailAccess(account);
  // L'API Gmail n'ajoute pas la signature toute seule : on la récupère (Gmail › Paramètres) pour la mettre dans le mail, image et mise en forme comprises.
  // Signature du CRM (Gestion › Signature & PJ) si elle est activée, sinon celle de Gmail.
  const crmSig = await crmSignature(user.uid);
  const sig: { html: string | null; text?: string; error?: string; address?: string; source: "crm" | "gmail" | null } = crmSig
    ? { html: crmSig.html, text: crmSig.text, source: "crm" }
    : gmailOk
      ? { ...(await getSignature(user.uid, account.email)), source: "gmail" }
      : { html: null, source: null };
  const docs = await mailDocuments(user.uid);

  // Problème du secteur de ce mail : un autre à chaque relance (Mail 1, Relance 1…), choisi selon la fonction du contact.
  const step = Math.min((await sentMailCounts(company.id)).get(contact.id) ?? 0, MAIL_STEPS.length - 1);
  const pain = mailPain(await getPainGrid(), company, family, step);
  // Le contact précédent avec cette personne, sur n'importe quel canal : les relances le citent ([Fil rouge]).
  const touches = await prisma.interaction.findMany({
    where: { companyId: company.id, contactId: contact.id, OR: [{ type: { in: ["CALL", "EMAIL"] } }, { subject: { in: ["LinkedIn", "WhatsApp"] } }] },
    orderBy: { date: "desc" },
    take: 5,
    select: { type: true, subject: true, date: true, contactId: true },
  });
  const vars = templateVarsFrom({
    lastTouch: lastTouchOf(touches, contact.id),
    contactName: contact.name,
    contactRole: contact.role,
    contactEmail: to,
    contactPhone: contact.phone ?? contact.phone2,
    companyName: company.name,
    city: company.city,
    sector: company.sector,
    website: company.website,
    productCount: company.productCount,
    cms: company.cms ? companyCmsLabels[company.cms] : null,
    competitors: competitorsOf(company.tags),
    demoUrl: company.demoUrl,
    pitch: pitchOf(company.pitch),
    pain,
    meName: user.displayName,
    custom: await getMyVars(user.uid),
  });
  const templateSubject = fillTemplate(template.subject, vars);
  let subject = templateSubject;
  // La formule « [Signature] » de fin de modèle est retirée : la vraie signature est ajoutée à l'envoi.
  const body = fillTemplate(stripTrailingSignature(template.body), vars).trimEnd();

  let thread: Awaited<ReturnType<typeof findLastSentTo>> = null;
  // Gmail refuse l'accès (droits retirés, jeton expiré) : on continue sans Gmail (fenêtre de rédaction), en disant pourquoi.
  let authError: string | null = null;
  if (gmailOk) {
    try {
      if (input.reply) thread = await findLastSentTo(user.uid, to, "INBOX").catch(() => null);
      if (!thread && (input.thread ?? contactedBefore)) thread = await findLastSentTo(user.uid, to).catch((e) => (e instanceof GmailAuthError ? Promise.reject(e) : null));
      // Dans le fil : « Re: » + l'objet du premier mail. Un objet relu et choisi dans la fenêtre d'envoi (custom) n'est jamais remplacé.
      if (thread && !custom) subject = `Re: ${(thread.subject || subject).replace(/^(re|réf?)\s*:\s*/i, "")}`;
    } catch (e) {
      authError = `Gmail : ${(e as Error).message}. Reconnecte ton compte (page Agenda).`;
    }
  }
  return {
    ok: true as const,
    user,
    company,
    contact,
    to,
    subject,
    templateSubject,
    body,
    missing: unresolvedTokens(`${subject}\n${body}`),
    account,
    gmailOk: gmailOk && !authError,
    authError,
    sig,
    inline: crmSig?.inline ?? [],
    docs,
    attachIds: input.attachIds ?? null,
    thread,
    reply: !!input.reply,
  };
}
type Prepared = Extract<Awaited<ReturnType<typeof prepareMail>>, { ok: true }>;

/** Message final : texte (liens « texte (adresse) ») et HTML (liens cliquables, signature Gmail, image de suivi). */
async function finalMessage(p: Prepared) {
  const signatureHtml = p.sig.html;
  const body = signatureHtml ? p.body : `${p.body}\n\n${p.user.displayName}`;
  // Suivi des ouvertures (désactivable dans Gestion) : image invisible propre à ce mail.
  let pixel = "";
  if (!p.reply && (await trackingEnabled(p.user.uid))) {
    const base = await publicBaseUrl();
    if (base) pixel = pixelHtml(base, await createTracker({ userId: p.user.uid, companyId: p.company.id, contactId: p.contact.id, to: p.to, subject: p.subject }));
  }
  return {
    to: p.to,
    subject: p.subject,
    body: signatureHtml ? `${linksToText(body)}\n\n-- \n${p.sig.text ?? htmlToText(signatureHtml)}` : linksToText(body),
    // Toujours en HTML (même sans signature) : un brouillon en texte simple s'ouvre dans Gmail en « mode texte brut », où la signature
    // qu'on insère ensuite perd son image, son gras et ses liens.
    html: (signatureHtml ? htmlWithSignature(body, signatureHtml) : textToHtml(body)) + pixel,
    inline: p.inline,
    attachments: p.docs.length ? await attachmentsFor(p.user.uid, p.attachIds) : [],
    threadId: p.thread?.threadId,
    inReplyTo: p.thread?.messageId,
    references: p.thread?.references,
  };
}

export type MailPreview =
  | {
      ok: true;
      to: string;
      contactName: string;
      contactId: string;
      /** Objet proposé : « Re: … » du premier mail si le mail part dans son fil, sinon celui du modèle. */
      subject: string;
      /** Objet du modèle, rempli (pour un nouveau fil). */
      templateSubject: string;
      body: string;
      missing: string[];
      threaded: boolean;
      canSend: boolean;
      /** Expéditeur affiché dans l'aperçu : « Nom <adresse Gmail> ». */
      from: string;
      signature: boolean;
      /** D'où vient la signature : CRM (Gestion › Signature & PJ) ou Gmail. */
      signatureSource: "crm" | "gmail" | null;
      /** Aperçu de la signature (CRM, image comprise, ou Gmail) telle qu'elle sera ajoutée. */
      signaturePreview: string | null;
      /** Nom ajouté à la fin quand il n'y a aucune signature. */
      senderName: string;
      /** Documents disponibles (cochés d'office si « joindre automatiquement »). */
      attachments: { id: string; filename: string; size: number; auto: boolean }[];
      sendBlocked?: string;
    }
  | { ok: false; error: string };

/** Mail tel qu'il partira (variables remplies), pour le relire et le corriger avant l'envoi ou le brouillon. */
export async function previewMail(input: MailInput): Promise<MailPreview> {
  try {
    const p = await prepareMail(input);
    if (!p.ok) return p;
    return {
      ok: true,
      to: p.to,
      contactName: p.contact.name,
      contactId: p.contact.id,
      subject: p.subject,
      templateSubject: p.templateSubject,
      body: p.body,
      missing: p.missing,
      threaded: !!p.thread,
      canSend: p.gmailOk,
      from: p.account?.email ? `${p.user.displayName} <${p.account.email}>` : p.user.displayName,
      signature: !!p.sig.html,
      signatureSource: p.sig.html ? p.sig.source : null,
      signaturePreview: p.sig.source === "crm" ? ((await crmSignature(p.user.uid, { imageSrc: (id) => `/api/mail/assets/${id}` }))?.html ?? null) : p.sig.html,
      senderName: p.user.displayName,
      attachments: p.docs.map((d) => ({ id: d.id, filename: d.filename, size: d.size, auto: d.autoAttach })),
      sendBlocked: p.gmailOk ? undefined : (p.authError ?? "Connecte Gmail (page Agenda) pour envoyer depuis le CRM."),
    };
  } catch (e) {
    if (e instanceof GmailAuthError) return { ok: false, error: `Gmail : ${e.message}. Reconnecte ton compte (page Agenda).` };
    throw e;
  }
}

export type SendResult = { ok: true; to: string; subject: string; messageId: string; threaded: boolean; signature: boolean } | { ok: false; error: string };

/**
 * Envoie le mail tout de suite depuis le Gmail de l'utilisateur (il apparaît dans ses « Envoyés »). Refusé s'il reste un marqueur
 * [à compléter] : jamais de « Bonjour [Prénom] » chez un prospect.
 */
export async function sendProspectMail(input: MailInput): Promise<SendResult> {
  try {
    const p = await prepareMail(input);
    if (!p.ok) return p;
    if (!p.gmailOk) return { ok: false, error: p.authError ?? "Connecte Gmail (page Agenda) pour envoyer depuis le CRM." };
    if (p.missing.length) return { ok: false, error: `À compléter avant l'envoi : ${p.missing.join(", ")}` };
    const sent = await sendMessage(p.user.uid, await finalMessage(p));
    // Les ouvertures comptent dès maintenant (pas besoin d'attendre la synchro Gmail).
    await markTrackerSent(p.user.uid, p.to, new Date()).catch(() => {});
    return { ok: true, to: p.to, subject: p.subject, messageId: sent.messageId, threaded: !!p.thread, signature: !!p.sig.html };
  } catch (e) {
    if (e instanceof GmailAuthError) return { ok: false, error: `Gmail : ${e.message}. Reconnecte ton compte (page Agenda).` };
    if (e instanceof AttachmentError) return { ok: false, error: e.message };
    console.error("Envoi Gmail impossible", e);
    return { ok: false, error: "Envoi impossible pour le moment : réessaie, ou crée un brouillon Gmail." };
  }
}

/**
 * Prépare un mail de prospection complet et l'enregistre comme brouillon dans le Gmail de l'utilisateur (rien n'est envoyé).
 * Sans Gmail connecté avec les droits nécessaires, renvoie la fenêtre de rédaction pré-remplie.
 */
export async function createMailDraft(input: MailInput): Promise<DraftResult> {
  const p = await prepareMail(input);
  if (!p.ok) return p;
  const { to, subject, missing, account } = p;
  const plainBody = linksToText(p.sig.html ? p.body : `${p.body}\n\n${p.user.displayName}`);

  const compose = (warning?: string): DraftResult => ({
    ok: true,
    mode: "compose",
    url: gmailComposeUrl({ to, subject, body: plainBody, authuser: account?.email }),
    to,
    subject,
    missing,
    threaded: false,
    signature: false,
    warning,
  });
  if (!p.gmailOk) return compose(p.authError ?? (account ? "Reconnecte ton compte Gmail (page Agenda) pour créer de vrais brouillons." : undefined));

  try {
    const draft = await createDraft(p.user.uid, await finalMessage(p));
    return {
      ok: true,
      mode: "draft",
      url: draftUrl(account!.email, draft.messageId),
      to,
      subject,
      missing,
      threaded: !!p.thread,
      signature: !!p.sig.html,
      signatureNote: !p.sig.html && !p.sig.error && p.sig.source !== "crm"
        ? `Aucune signature trouvée dans Gmail${p.sig.address ? ` pour ${p.sig.address}` : ""} (vérifie « Signature par défaut : pour les nouveaux e-mails » dans Gmail › Paramètres › Signature). Insère-la avec le stylo : le brouillon est en mise en forme, elle gardera son image et son style`
        : undefined,
      // La signature n'a pas pu être lue : le brouillon est créé sans elle, et on dit pourquoi (droits Gmail à renouveler, par exemple).
      warning: p.sig.error ? `Signature Gmail non récupérée (${p.sig.error}) : le brouillon est sans signature. Reconnecte ton compte Gmail (page Agenda) si cela continue.` : undefined,
    };
  } catch (e) {
    if (e instanceof GmailAuthError) return compose(`Gmail : ${e.message}. Reconnecte ton compte (page Agenda).`);
    if (e instanceof AttachmentError) return { ok: false, error: e.message };
    console.error("Création du brouillon Gmail impossible", e);
    return compose("Brouillon Gmail indisponible pour le moment : fenêtre de rédaction ouverte à la place.");
  }
}

/** Adresse publique du CRM (APP_URL, sinon celle de la requête) pour l'image de suivi. */
async function publicBaseUrl(): Promise<string | null> {
  if (process.env.APP_URL) return process.env.APP_URL;
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    if (!host) return null;
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
    return `${proto}://${host}`;
  } catch {
    return null;
  }
}

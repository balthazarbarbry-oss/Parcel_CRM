import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { createTracker, pixelHtml, trackingEnabled } from "@/lib/mailTracking";
import { currentUser } from "@/lib/currentUser";
import { getGoogleAccount, hasGmailAccess } from "@/lib/google";
import { GmailAuthError, createDraft, draftUrl, findLastSentTo, getSignature } from "@/lib/gmail";
import { htmlToText, htmlWithSignature, stripTrailingSignature, textToHtml } from "@/lib/mailHtml";
import { gmailComposeUrl } from "@/lib/gmailCompose";
import { pickForChannel } from "@/lib/contactPlan";
import { fillTemplate, templateVarsFrom, unresolvedTokens } from "@/lib/templateVars";
import { getMyVars } from "@/lib/myVars";
import { companyCmsLabels } from "@/lib/labels";
import { DOCS_TEMPLATE_ID, builtinTemplate } from "@/lib/stageTemplates";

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

/**
 * Prépare un mail de prospection complet (destinataire, objet, message avec toutes les variables remplies, fil de discussion
 * pour une relance) et l'enregistre comme brouillon dans le Gmail de l'utilisateur. Rien n'est jamais envoyé : l'envoi reste manuel.
 * Sans Gmail connecté avec les droits nécessaires, renvoie la fenêtre de rédaction pré-remplie.
 */
export async function createMailDraft(input: {
  companyId: string;
  contactId?: string | null;
  templateId?: string | null;
  /** Réponse à un mail du prospect : brouillon dans son fil de discussion, sans modèle de relance. */
  reply?: boolean;
  /** Placer le brouillon dans le fil du mail précédent (par défaut : oui dès qu'un mail a déjà été envoyé à ce contact). */
  thread?: boolean;
  /** Mail déjà rédigé (rédaction assistée, relue et validée) : utilisé à la place du modèle. */
  custom?: { subject: string; body: string } | null;
}): Promise<DraftResult> {
  const user = await currentUser();
  if (!user) return { ok: false, error: "Non connecté" };

  const company = await prisma.company.findUnique({ where: { id: input.companyId }, include: { contacts: true } });
  if (!company) return { ok: false, error: "Entreprise introuvable" };
  const chosen = company.contacts.find((c) => c.id === input.contactId && (c.email || c.email2));
  const contact = chosen ?? pickForChannel(company.contacts, "EMAIL") ?? company.contacts.find((c) => c.email || c.email2) ?? null;
  const to = contact?.email ?? contact?.email2 ?? null;
  if (!contact || !to) return { ok: false, error: "Aucun email connu pour cette entreprise : ajoute-le sur la fiche." };

  const contactedBefore =
    (await prisma.calendarEntry.count({
      where: { companyId: company.id, status: "DONE", type: { in: ["EMAIL", "FOLLOW_UP"] }, OR: [{ contactId: contact.id }, { contactId: null }] },
    })) > 0;

  const templates = await prisma.emailTemplate.findMany({ where: { channel: "EMAIL" }, orderBy: { createdAt: "desc" } });
  const pattern = contactedBefore ? /relance/i : /premier|contact/i;
  const found =
    // Mail d'envoi de documentation : ton propre modèle « Documentation… » s'il existe, sinon celui par défaut du CRM.
    (input.templateId === DOCS_TEMPLATE_ID ? templates.find((t) => /documentation|plaquette/i.test(t.name)) : undefined) ??
    templates.find((t) => t.id === input.templateId) ??
    builtinTemplate(input.templateId) ??
    templates.find((t) => pattern.test(t.name)) ??
    templates.find((t) => /premier|contact/i.test(t.name)) ??
    templates[0];
  // Réponse à un prospect : simple formule d'appel et signature, à toi d'écrire le reste.
  const custom = input.custom && input.custom.subject.trim() && input.custom.body.trim()
    ? { subject: input.custom.subject.trim().slice(0, 300), body: `${input.custom.body.trim().slice(0, 8000)}\n\n[Signature]` }
    : null;
  const template = custom ?? (input.reply
    ? { subject: found?.subject ?? `${company.name} × Parcel`, body: "Bonjour [Prénom],\n\n\n\n[Signature]" }
    : found);
  if (!template) return { ok: false, error: "Aucun modèle de mail : crée-en un dans Gestion." };

  const account = await getGoogleAccount(user.uid, "MAIL");
  // L'API Gmail n'ajoute pas la signature toute seule : on la récupère (Gmail › Paramètres) pour la mettre dans le brouillon, image et mise en forme comprises.
  const sig: { html: string | null; error?: string; address?: string } = account && hasGmailAccess(account) ? await getSignature(user.uid, account.email) : { html: null };
  const signatureHtml = sig.html;

  const vars = templateVarsFrom({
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
    meName: user.displayName,
    custom: await getMyVars(user.uid),
  });
  let subject = fillTemplate(template.subject, vars);
  // Avec la signature Gmail, la formule « [Signature] » de fin de modèle est retirée : la vraie signature la remplace.
  const body = fillTemplate(signatureHtml ? stripTrailingSignature(template.body) : template.body, vars);
  const missing = unresolvedTokens(`${subject}\n${body}`);

  const compose = (warning?: string): DraftResult => ({
    ok: true,
    mode: "compose",
    url: gmailComposeUrl({ to, subject, body, authuser: account?.email }),
    to,
    subject,
    missing,
    threaded: false,
    signature: false,
    warning,
  });
  if (!account || !hasGmailAccess(account)) {
    return compose(account ? "Reconnecte ton compte Gmail (page Calendrier) pour créer de vrais brouillons." : undefined);
  }

  try {
    let thread: Awaited<ReturnType<typeof findLastSentTo>> = null;
    const orNull = (e: unknown) => (e instanceof GmailAuthError ? Promise.reject(e) : null);
    if (input.reply) thread = await findLastSentTo(user.uid, to, "INBOX").catch(orNull);
    const wantThread = input.thread ?? contactedBefore;
    if (!thread && (wantThread || input.reply)) thread = await findLastSentTo(user.uid, to).catch(orNull);
    if (thread) subject = `Re: ${(thread.subject || subject).replace(/^(re|réf?)\s*:\s*/i, "")}`;
    // Suivi des ouvertures (désactivable dans Gestion) : image invisible propre à ce brouillon.
    let pixel = "";
    if (!input.reply && (await trackingEnabled(user.uid))) {
      const base = await publicBaseUrl();
      if (base) pixel = pixelHtml(base, await createTracker({ userId: user.uid, companyId: company.id, contactId: contact.id, to, subject }));
    }
    const draft = await createDraft(user.uid, {
      to,
      subject,
      body: signatureHtml ? `${body}\n\n-- \n${htmlToText(signatureHtml)}` : body,
      // Toujours en HTML (même sans signature) : un brouillon en texte simple s'ouvre dans Gmail en « mode texte brut », où la signature
      // qu'on insère ensuite perd son image, son gras et ses liens.
      html: (signatureHtml ? htmlWithSignature(body, signatureHtml) : textToHtml(body)) + pixel,
      threadId: thread?.threadId,
      inReplyTo: thread?.messageId,
      references: thread?.references,
    });
    return {
      ok: true,
      mode: "draft",
      url: draftUrl(account.email, draft.messageId),
      to,
      subject,
      missing,
      threaded: !!thread,
      signature: !!signatureHtml,
      signatureNote: !signatureHtml && !sig.error
        ? `Aucune signature trouvée dans Gmail${sig.address ? ` pour ${sig.address}` : ""} (vérifie « Signature par défaut : pour les nouveaux e-mails » dans Gmail › Paramètres › Signature). Insère-la avec le stylo : le brouillon est en mise en forme, elle gardera son image et son style`
        : undefined,
      // La signature n'a pas pu être lue : le brouillon est créé sans elle, et on dit pourquoi (droits Gmail à renouveler, par exemple).
      warning: sig.error ? `Signature Gmail non récupérée (${sig.error}) : le brouillon est sans signature. Reconnecte ton compte Gmail (page Calendrier) si cela continue.` : undefined,
    };
  } catch (e) {
    if (e instanceof GmailAuthError) return compose(`Gmail : ${e.message}. Reconnecte ton compte (page Calendrier).`);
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

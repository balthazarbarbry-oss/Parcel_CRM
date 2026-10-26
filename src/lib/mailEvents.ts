import { domainOf } from "@/lib/dedupe";
import { sortContacts } from "@/lib/contactPlan";
import { parseAddresses, type GmailMessage } from "@/lib/gmail";

/** Ce que le CRM sait des adresses de ses contacts, pour reconnaître qui écrit. */
export type MailDirectory = {
  byEmail: Map<string, { contactId: string; companyId: string }>;
  /** Domaine professionnel → entreprises qui l'utilisent (pour reconnaître un collègue du contact). */
  byDomain: Map<string, Set<string>>;
  leadContact: Map<string, string>;
};

const FREE_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.fr", "outlook.com", "outlook.fr", "live.com", "live.fr", "msn.com",
  "yahoo.com", "yahoo.fr", "icloud.com", "me.com", "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "neuf.fr", "laposte.net",
  "bbox.fr", "numericable.fr", "gmx.com", "gmx.fr", "aol.com", "proton.me", "protonmail.com", "pm.me",
]);

export function buildDirectory(
  contacts: { id: string; companyId: string; email: string | null; email2: string | null; isDecisionMaker: boolean; isPrimary: boolean; createdAt: Date }[],
  companies: { id: string; website: string | null }[]
): MailDirectory {
  const byEmail: MailDirectory["byEmail"] = new Map();
  const byDomain: MailDirectory["byDomain"] = new Map();
  const leadContact: MailDirectory["leadContact"] = new Map();
  const addDomain = (domain: string, companyId: string) => {
    if (!domain || FREE_DOMAINS.has(domain) || !domain.includes(".")) return;
    if (!byDomain.has(domain)) byDomain.set(domain, new Set());
    byDomain.get(domain)!.add(companyId);
  };

  const perCompany = new Map<string, typeof contacts>();
  for (const c of contacts) perCompany.set(c.companyId, [...(perCompany.get(c.companyId) ?? []), c]);
  for (const [companyId, list] of perCompany) {
    const sorted = sortContacts(list);
    leadContact.set(companyId, sorted[0].id);
    for (const c of sorted) {
      for (const raw of [c.email, c.email2]) {
        const email = raw?.trim().toLowerCase();
        if (!email || !email.includes("@")) continue;
        if (!byEmail.has(email)) byEmail.set(email, { contactId: c.id, companyId });
        addDomain(email.split("@")[1], companyId);
      }
    }
  }
  for (const company of companies) addDomain(domainOf(company.website), company.id);
  return { byEmail, byDomain, leadContact };
}

type Incoming = { msg: GmailMessage; senderName: string; senderEmail: string; companyId: string; contactId: string | null; subject: string };
export type MailEvent =
  | ({ kind: "reply" } & Incoming)
  | ({ kind: "auto" } & Incoming)
  /** Réponse à une invitation d'agenda (acceptée, refusée, provisoire) : notée sur la fiche, jamais un mail « à répondre ». */
  | ({ kind: "calendar"; answer: "accepted" | "declined" | "tentative" } & Incoming)
  | { kind: "bounce"; msg: GmailMessage; address: string; companyId: string; contactId: string; subject: string }
  | { kind: "sent"; msg: GmailMessage; address: string; companyId: string; contactId: string; subject: string };

const BOUNCE_SUBJECT =
  /(delivery status notification|undeliverable|mail delivery (subsystem|failed)|returned mail|failure notice|non remis|[ée]chec de la remise|adresse introuvable)/i;
const AUTO_SUBJECT =
  /^(re:\s*)?(r[ée]ponse automatique|automatic reply|auto[- ]?reply|autoreply|out of office|absence du bureau|absent du bureau|en cong[ée])/i;
const EMAIL_IN_TEXT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/**
 * Réponse à une invitation d'agenda (call de démo accepté…) : envoyée par Google Agenda (Sender calendar-notification@google.com),
 * au format invitation (text/calendar, method=REPLY), ou reconnue à son objet (Google, Outlook, Apple, en français ou en anglais).
 */
const CALENDAR_ACCEPTED = /^(invitation accept[ée]e|accept[ée]|accepted)\s*:/i;
const CALENDAR_TENTATIVE = /^(invitation accept[ée]e provisoirement|r[ée]ponse provisoire|provisoire|tentatively accepted|tentative)\s*:/i;
const CALENDAR_DECLINED = /^(invitation refus[ée]e|refus[ée]|declined)\s*:/i;
export function calendarAnswer(h: Record<string, string>, subject: string): "accepted" | "declined" | "tentative" | null {
  const s = subject.trim();
  const byHeader = /calendar-notification@google\.com/i.test(h["sender"] ?? "") || /text\/calendar|method=reply/i.test(h["content-type"] ?? "");
  if (CALENDAR_TENTATIVE.test(s)) return "tentative";
  if (CALENDAR_ACCEPTED.test(s)) return "accepted";
  if (CALENDAR_DECLINED.test(s)) return "declined";
  return byHeader ? "accepted" : null;
}

const isAutomatic = (h: Record<string, string>, subject: string) => {
  const auto = (h["auto-submitted"] ?? "").trim().toLowerCase();
  return (
    (auto !== "" && auto !== "no") ||
    ["bulk", "auto_reply", "junk"].includes((h["precedence"] ?? "").trim().toLowerCase()) ||
    !!h["x-autoreply"] ||
    !!h["x-autorespond"] ||
    AUTO_SUBJECT.test(subject.trim())
  );
};

/** Transforme les messages Gmail en événements utiles au CRM : réponse d'un prospect, réponse automatique, mail rejeté, mail envoyé. */
export function classifyMessages(msgs: GmailMessage[], dir: MailDirectory, myEmail: string | null): MailEvent[] {
  const me = myEmail?.trim().toLowerCase() ?? null;
  const lookup = (email: string) => {
    const exact = dir.byEmail.get(email);
    if (exact) return { companyId: exact.companyId, contactId: exact.contactId as string | null };
    const companies = dir.byDomain.get(email.split("@")[1] ?? "");
    if (companies?.size === 1) {
      const companyId = [...companies][0];
      return { companyId, contactId: (dir.leadContact.get(companyId) ?? null) as string | null };
    }
    return null;
  };

  const events: MailEvent[] = [];
  for (const msg of [...msgs].sort((a, b) => a.internalDate - b.internalDate)) {
    const h = msg.headers;
    const subject = (h["subject"] ?? "(sans objet)").replace(/\s+/g, " ").trim().slice(0, 140);
    const sent = msg.labelIds.includes("SENT");

    if (sent) {
      const recipients = [...parseAddresses(h["to"]), ...parseAddresses(h["cc"])];
      const hit = recipients.find((r) => dir.byEmail.has(r.email) && r.email !== me);
      if (hit) events.push({ kind: "sent", msg, address: hit.email, subject, ...dir.byEmail.get(hit.email)! });
      continue;
    }
    if (!msg.labelIds.includes("INBOX")) continue;

    const from = parseAddresses(h["from"])[0];
    if (!from || from.email === me) continue;

    if (/^(mailer-daemon|postmaster)@/.test(from.email) || BOUNCE_SUBJECT.test(subject)) {
      const failed = parseAddresses(h["x-failed-recipients"]).map((a) => a.email);
      const candidates = failed.length ? failed : (msg.snippet.toLowerCase().match(EMAIL_IN_TEXT) ?? []);
      const address = candidates.find((e) => dir.byEmail.has(e));
      if (address) events.push({ kind: "bounce", msg, address, subject, ...dir.byEmail.get(address)! });
      continue;
    }
    if (h["list-unsubscribe"]) continue; // newsletters et envois en masse

    const match = lookup(from.email);
    if (!match) continue;
    const answer = calendarAnswer(h, subject);
    if (answer) {
      events.push({ kind: "calendar", answer, msg, senderName: from.name || from.email, senderEmail: from.email, subject, ...match });
      continue;
    }
    events.push({
      kind: isAutomatic(h, subject) ? "auto" : "reply",
      msg,
      senderName: from.name || from.email,
      senderEmail: from.email,
      subject,
      ...match,
    });
  }
  return events;
}

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { runAs } from "@/lib/currentUser";
import { setStatus } from "@/lib/status";
import { NO_GOOGLE_EVENT } from "@/lib/calendarFlags";
import type { CalendarEntryType, PipelineStatus } from "@/generated/prisma";

/**
 * Calendly relié au CRM : quand un prospect réserve un créneau avec le lien d'un commercial, la démo se crée toute seule (à l'heure réservée,
 * au nom du commercial), la fiche passe en « Call de démo planifié », la prospection prévue s'arrête et l'historique dit quel mail a précédé.
 * Annulation : la démo est annulée et un appel « reprogrammer » est posé. Un report arrive comme une annulation suivie d'une nouvelle réservation.
 * Branché dans Gestion › Cycle de vente (jeton d'accès personnel Calendly ; webhooks : forfait Standard ou plus).
 */
export const CALENDLY_TOKEN_KEY = "calendly-token";
export const CALENDLY_SIGNING_KEY = "calendly-signing-key";
export const CALENDLY_SUBSCRIPTION_KEY = "calendly-subscription";
const API = process.env.CALENDLY_API_BASE || "https://api.calendly.com";

const PROSPECTING: CalendarEntryType[] = ["CALL", "EMAIL", "LINKEDIN", "FOLLOW_UP", "WHATSAPP"];
const BEFORE_DEMO: PipelineStatus[] = ["TO_CONTACT", "TO_CALL", "ON_HOLD", "STANDBY", "DORMANT", "LOST"];
// Boîtes personnelles : leur domaine ne dit rien de l'entreprise.
const FREE_MAIL = /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|mac|aol|orange|wanadoo|free|sfr|neuf|laposte|bbox|numericable|gmx|protonmail|proton)\./i;

/** Vérifie la signature Calendly (en-tête « Calendly-Webhook-Signature : t=…,v1=… ») : HMAC-SHA256 de « t.corps », moins de 10 minutes. */
export function validSignature(raw: string, header: string | null, key: string, now = Date.now()): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=") as [string, string]));
  const t = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(t) || Math.abs(now / 1000 - t) > 600) return false;
  const expected = createHmac("sha256", key).update(`${parts.t}.${raw}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1);
  return a.length === b.length && timingSafeEqual(a, b);
}

type Invitee = {
  uri?: string;
  email?: string;
  name?: string;
  rescheduled?: boolean;
  scheduled_event?: {
    name?: string;
    start_time?: string;
    end_time?: string;
    location?: { join_url?: string; location?: string };
    event_memberships?: { user_email?: string; user_name?: string }[];
  };
};
export type CalendlyEvent = { event?: string; payload?: Invitee };

const domainOf = (email: string) => email.split("@")[1]?.toLowerCase().trim() ?? "";
const hostOf = (website: string | null) => (website ?? "").replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0].toLowerCase();

/** La fiche du prospect : son adresse, sinon le domaine de son adresse pro (site de l'entreprise), sinon une nouvelle fiche. */
async function findOrCreateCompany(email: string, name: string, ownerId: string | null) {
  const contact = await prisma.contact.findFirst({
    where: { OR: [{ email: { equals: email, mode: "insensitive" } }, { email2: { equals: email, mode: "insensitive" } }] },
    orderBy: { createdAt: "asc" },
  });
  if (contact) return { companyId: contact.companyId, contactId: contact.id, created: false };
  const domain = domainOf(email);
  if (domain && !FREE_MAIL.test(domain)) {
    const byDomain = await prisma.company.findFirst({ where: { website: { contains: domain, mode: "insensitive" } }, orderBy: { createdAt: "asc" } });
    if (byDomain && hostOf(byDomain.website) === domain) {
      const c = await prisma.contact.create({ data: { companyId: byDomain.id, name: name || "Contact", email, isPrimary: false } });
      return { companyId: byDomain.id, contactId: c.id, created: false };
    }
  }
  const companyName = domain && !FREE_MAIL.test(domain) ? domain.split(".")[0].replace(/^./, (ch) => ch.toUpperCase()) : `${name || email} (Calendly)`;
  const company = await prisma.company.create({
    data: {
      name: companyName,
      website: domain && !FREE_MAIL.test(domain) ? `https://${domain}` : null,
      source: "WEBSITE",
      status: "TO_CONTACT",
      assignedToId: ownerId,
      contacts: { create: [{ name: name || "Contact", email, isPrimary: true, isDecisionMaker: false }] },
    },
    include: { contacts: true },
  });
  return { companyId: company.id, contactId: company.contacts[0].id, created: true };
}

/** Commercial de la réservation : l'hôte Calendly (même adresse que dans le CRM), sinon le responsable de la fiche, sinon un administrateur. */
async function ownerFor(hostEmail: string | undefined, assignedToId: string | null) {
  const host = hostEmail ? await prisma.user.findFirst({ where: { email: { equals: hostEmail, mode: "insensitive" } } }) : null;
  if (host) return host;
  if (assignedToId) return prisma.user.findUnique({ where: { id: assignedToId } });
  return prisma.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });
}

export type CalendlyResult = { ok: true; action: string; companyId?: string } | { ok: false; error: string };

export async function handleCalendlyEvent(body: CalendlyEvent): Promise<CalendlyResult> {
  const p = body.payload ?? {};
  const kind = body.event;
  if (kind !== "invitee.created" && kind !== "invitee.canceled") return { ok: true, action: "ignoré" };
  if (!p.uri || !p.email) return { ok: false, error: "Réservation incomplète (invité ou adresse manquants)" };
  const externalId = `calendly:${kind}:${p.uri}`;
  if (await prisma.interaction.findUnique({ where: { externalId } })) return { ok: true, action: "déjà traité" };

  if (kind === "invitee.canceled") {
    const booked = await prisma.interaction.findUnique({ where: { externalId: `calendly:invitee.created:${p.uri}` } });
    if (!booked?.calendarEntryId) return { ok: true, action: "réservation inconnue" };
    const demo = await prisma.calendarEntry.update({ where: { id: booked.calendarEntryId }, data: { status: "CANCELLED" } });
    const when = demo.date;
    await prisma.interaction.create({
      data: {
        companyId: booked.companyId,
        contactId: booked.contactId,
        type: "NOTE",
        subject: "Calendly",
        content: p.rescheduled
          ? `Démo du ${format(when, "d MMMM 'à' HH:mm", { locale: fr })} déplacée par le prospect sur Calendly (nouvelle date à suivre)`
          : `Démo du ${format(when, "d MMMM 'à' HH:mm", { locale: fr })} annulée par le prospect sur Calendly`,
        externalId,
        authorName: p.name ?? p.email,
      },
    });
    // Annulation (pas un report) : un appel pour reprogrammer, au nom du commercial de la démo.
    if (!p.rescheduled) {
      await prisma.calendarEntry.create({
        data: { companyId: booked.companyId, contactId: booked.contactId, ownerId: demo.ownerId, type: "CALL", date: new Date(), notes: "Démo annulée sur Calendly : rappeler pour la reprogrammer", volet: "SALES" },
      });
    }
    return { ok: true, action: p.rescheduled ? "démo déplacée" : "démo annulée", companyId: booked.companyId };
  }

  const ev = p.scheduled_event ?? {};
  const start = ev.start_time ? new Date(ev.start_time) : null;
  if (!start || Number.isNaN(start.getTime())) return { ok: false, error: "Date de la réservation illisible" };
  const hostEmail = ev.event_memberships?.[0]?.user_email;
  const hostGuess = hostEmail ? await prisma.user.findFirst({ where: { email: { equals: hostEmail, mode: "insensitive" } }, select: { id: true } }) : null;
  const { companyId, contactId, created } = await findOrCreateCompany(p.email, p.name ?? "", hostGuess?.id ?? null);
  const company = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  const owner = await ownerFor(hostEmail, company.assignedToId);
  const minutes = ev.end_time ? Math.round((new Date(ev.end_time).getTime() - start.getTime()) / 60_000) : 30;

  // Quel mail a précédé la réservation (30 derniers jours) : on mesure ce qui décroche les démos.
  const lastMail = await prisma.interaction.findFirst({
    where: { companyId, type: "EMAIL", date: { gte: new Date(Date.now() - 30 * 86_400_000) }, NOT: { subject: "Réponse reçue" } },
    orderBy: { date: "desc" },
    select: { subject: true, date: true },
  });

  const demo = await prisma.calendarEntry.create({
    data: {
      companyId,
      contactId,
      ownerId: owner?.id ?? null,
      type: "DEMO",
      date: start,
      volet: "SALES",
      durationMin: minutes > 0 && minutes <= 240 ? minutes : 30,
      // L'événement existe déjà dans l'agenda de l'hôte (Calendly l'y a mis) : le CRM ne le recrée pas dans Google.
      googleEventId: NO_GOOGLE_EVENT,
      notes: [`Réservée via Calendly${ev.name ? ` (${ev.name})` : ""}`, ev.location?.join_url ? `Lien : ${ev.location.join_url}` : null].filter(Boolean).join("\n"),
    },
  });
  const cancelled = await prisma.calendarEntry.updateMany({ where: { companyId, status: "PLANNED", type: { in: PROSPECTING } }, data: { status: "CANCELLED" } });
  await prisma.company.update({ where: { id: companyId }, data: { assignedToId: company.assignedToId ?? owner?.id ?? null, snoozedUntil: null, autoNextAt: null } });
  // Statut et historique au nom du commercial : la démo compte dans ses chiffres (page Semaine).
  if (BEFORE_DEMO.includes(company.status)) {
    if (owner) await runAs({ id: owner.id, name: owner.name, displayName: owner.displayName, role: owner.role }, () => setStatus(companyId, "DEMO_SCHEDULED"));
    else await setStatus(companyId, "DEMO_SCHEDULED");
  }
  await prisma.interaction.create({
    data: {
      companyId,
      contactId,
      calendarEntryId: demo.id,
      type: "NOTE",
      subject: "Calendly",
      externalId,
      authorName: p.name ?? p.email,
      content: [
        `Démo réservée via Calendly par ${p.name ?? p.email} (${p.email}) pour le ${format(start, "EEEE d MMMM 'à' HH:mm", { locale: fr })}${owner ? `, avec ${owner.displayName}` : ""}`,
        lastMail ? `après le mail « ${lastMail.subject ?? "sans objet"} » du ${format(lastMail.date, "d MMMM", { locale: fr })}` : null,
        created ? "nouvelle fiche créée" : null,
        cancelled.count ? `${cancelled.count} tâche(s) de prospection arrêtée(s)` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    },
  });
  return { ok: true, action: created ? "démo créée (nouvelle fiche)" : "démo créée", companyId };
}

/** Branche Calendly : vérifie le jeton, crée l'abonnement aux réservations de l'organisation vers l'adresse du CRM. */
export async function connectCalendly(token: string, webhookUrl: string): Promise<{ ok: true; organization: string } | { ok: false; error: string }> {
  const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const me = await fetch(`${API}/users/me`, { headers, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  if (!me?.ok) return { ok: false, error: me?.status === 401 ? "Jeton refusé par Calendly : vérifie-le (Calendly › Intégrations › API et webhooks)." : "Calendly ne répond pas, réessaie." };
  const user = (await me.json()) as { resource?: { uri?: string; current_organization?: string } };
  const organization = user.resource?.current_organization;
  if (!organization) return { ok: false, error: "Organisation Calendly introuvable pour ce jeton." };
  const signingKey = randomBytes(32).toString("hex");
  const res = await fetch(`${API}/webhook_subscriptions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ url: webhookUrl, events: ["invitee.created", "invitee.canceled"], organization, scope: "organization", signing_key: signingKey }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res?.ok) {
    const detail = res ? ((await res.json().catch(() => ({}))) as { message?: string }).message : null;
    return { ok: false, error: res?.status === 403 ? "Calendly refuse les webhooks sur ce forfait (Standard ou plus requis)." : `Abonnement impossible${detail ? ` : ${detail}` : ""}.` };
  }
  const sub = (await res.json()) as { resource?: { uri?: string } };
  const save = (key: string, value: string) => prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  await Promise.all([save(CALENDLY_TOKEN_KEY, token), save(CALENDLY_SIGNING_KEY, signingKey), save(CALENDLY_SUBSCRIPTION_KEY, sub.resource?.uri ?? "")]);
  return { ok: true, organization };
}

/** Débranche : supprime l'abonnement chez Calendly (s'il existe encore) et oublie le jeton. */
export async function disconnectCalendly() {
  const [token, sub] = await Promise.all([
    prisma.setting.findUnique({ where: { key: CALENDLY_TOKEN_KEY } }),
    prisma.setting.findUnique({ where: { key: CALENDLY_SUBSCRIPTION_KEY } }),
  ]);
  if (token?.value && sub?.value) await fetch(sub.value, { method: "DELETE", headers: { authorization: `Bearer ${token.value}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
  await prisma.setting.deleteMany({ where: { key: { in: [CALENDLY_TOKEN_KEY, CALENDLY_SIGNING_KEY, CALENDLY_SUBSCRIPTION_KEY] } } });
}

export async function calendlyConnected() {
  return !!(await prisma.setting.findUnique({ where: { key: CALENDLY_SIGNING_KEY } }))?.value;
}

import { NO_GOOGLE_EVENT } from "@/lib/calendarFlags";
import { addMinutes } from "date-fns";
import { prisma } from "@/lib/prisma";
import { isSealed, seal, unseal } from "@/lib/secretBox";
import { entryMinutes, meetInNotes } from "@/lib/agendaData";
import { isFixedTime } from "@/lib/outcomes";
import { isSessionChannel, sessionCountLabel } from "@/lib/dayRules";
import { calendarEntryTypeLabels, entrySummary, hasTime } from "@/lib/labels";
import type { GoogleAccountPurpose } from "@/generated/prisma";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
const API = process.env.GOOGLE_API_BASE || "https://www.googleapis.com/calendar/v3/calendars/primary/events";
/** Racine de l'API Google Agenda (liste des agendas, événements d'un autre agenda que le principal). */
const CAL_ROOT = API.endsWith("/calendars/primary/events") ? API.slice(0, -"/calendars/primary/events".length) : API.replace(/\/events$/, "");
const eventsBase = (calendarId: string) => (calendarId === "primary" ? API : `${CAL_ROOT}/calendars/${encodeURIComponent(calendarId)}/events`);
/** Droit en plus pour lister les agendas de la personne (lecture seule) : choisir ceux que le CRM lit (Parcel-ia, agendas partagés…). */
export const CALENDAR_LIST_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
export const canListCalendars = (account: { scope: string | null } | null | undefined) => !!account?.scope?.split(/\s+/).includes(CALENDAR_LIST_SCOPE);

/**
 * Droits Gmail demandés pour le mail : créer des brouillons (jamais d'envoi : l'envoi reste manuel dans Gmail) et lire la
 * boîte pour repérer les réponses des prospects, les mails envoyés et les mails rejetés. Aucun droit d'envoi ni de suppression.
 */
export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.compose", "https://www.googleapis.com/auth/gmail.readonly"];

/** Le compte connecté a-t-il accordé les droits Gmail (brouillons + lecture) ? Les anciennes connexions (email seul) : non. */
export const hasGmailAccess = (account: { scope: string | null } | null | undefined) =>
  !!account?.scope && GMAIL_SCOPES.every((s) => account.scope!.split(/\s+/).includes(s));

/**
 * Chaque « purpose » est une connexion Google indépendante : un compte pour l'agenda, un autre (éventuellement différent)
 * pour le mail.
 */
export const SCOPES_BY_PURPOSE: Record<GoogleAccountPurpose, string[]> = {
  CALENDAR: ["https://www.googleapis.com/auth/calendar.events", CALENDAR_LIST_SCOPE, "https://www.googleapis.com/auth/userinfo.email"],
  MAIL: ["https://www.googleapis.com/auth/userinfo.email", ...GMAIL_SCOPES],
};
export const EVENT_MINUTES = 30;
const REMINDER_MINUTES = 30;

/**
 * Config OAuth par usage. « MAIL » peut être un projet Google Cloud entièrement différent (compte Google différent) :
 * s'il a ses propres GOOGLE_MAIL_CLIENT_ID/SECRET, on les utilise ; sinon on retombe sur le projet « CALENDAR ».
 */
export const googleConfig = (purpose: GoogleAccountPurpose = "CALENDAR") => {
  if (purpose === "MAIL" && process.env.GOOGLE_MAIL_CLIENT_ID) {
    return {
      clientId: process.env.GOOGLE_MAIL_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_MAIL_CLIENT_SECRET ?? "",
      redirectUri:
        process.env.GOOGLE_MAIL_REDIRECT_URI ||
        process.env.GOOGLE_REDIRECT_URI ||
        "http://localhost:3000/api/google/callback",
    };
  }
  return {
    clientId: process.env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    redirectUri: process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/api/google/callback",
  };
};

export const isGoogleConfigured = (purpose: GoogleAccountPurpose = "CALENDAR") => {
  const c = googleConfig(purpose);
  return Boolean(c.clientId && c.clientSecret);
};

export function buildAuthUrl(state: string, purpose: GoogleAccountPurpose) {
  const c = googleConfig(purpose);
  const params = new URLSearchParams({
    client_id: c.clientId,
    redirect_uri: c.redirectUri,
    response_type: "code",
    scope: SCOPES_BY_PURPOSE[purpose].join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

async function tokenRequest(config: { clientId: string; clientSecret: string }, body: Record<string, string>) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...body }),
    signal: AbortSignal.timeout(10000),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error_description || json.error || `Google ${res.status}`);
  return json as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
}

/** Connecte un compte Google pour cet utilisateur, pour un usage donné (agenda ou mail). Un compte différent par usage,
 * potentiellement sur un projet Google Cloud (et des identifiants OAuth) différent. */
export async function connectWithCode(userId: string, code: string, purpose: GoogleAccountPurpose) {
  const c = googleConfig(purpose);
  const tokens = await tokenRequest(c, { code, grant_type: "authorization_code", redirect_uri: c.redirectUri });
  if (!tokens.refresh_token) throw new Error("Google n'a pas renvoyé de refresh token (réessaie la connexion).");

  let email: string | null = null;
  try {
    const me = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
      signal: AbortSignal.timeout(10000),
    }).then((r) => r.json());
    email = me.email ?? null;
  } catch {}

  await prisma.googleAccount.upsert({
    where: { userId_purpose: { userId, purpose } },
    create: {
      userId,
      purpose,
      email,
      refreshToken: seal(tokens.refresh_token),
      accessToken: seal(tokens.access_token),
      expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      scope: tokens.scope ?? null,
    },
    update: {
      email,
      refreshToken: seal(tokens.refresh_token),
      accessToken: seal(tokens.access_token),
      expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      scope: tokens.scope ?? null,
      mailSyncedAt: null,
      mailSyncStartedAt: null,
    },
  });
}

export const getGoogleAccount = (userId: string, purpose: GoogleAccountPurpose) =>
  prisma.googleAccount.findUnique({ where: { userId_purpose: { userId, purpose } } });
export const listConnectedAccounts = (purpose: GoogleAccountPurpose) =>
  prisma.googleAccount.findMany({ where: { purpose }, include: { user: { select: { displayName: true } } } });

export async function disconnectGoogleAccount(userId: string, purpose: GoogleAccountPurpose) {
  await prisma.googleAccount.deleteMany({ where: { userId, purpose } });
}

export async function accessTokenFor(userId: string, purpose: GoogleAccountPurpose): Promise<string | null> {
  const account = await getGoogleAccount(userId, purpose);
  if (!account) return null;
  if (account.accessToken && account.expiresAt && account.expiresAt.getTime() > Date.now() + 60000) {
    return unseal(account.accessToken);
  }
  const refreshToken = unseal(account.refreshToken);
  const tokens = await tokenRequest(googleConfig(purpose), { refresh_token: refreshToken, grant_type: "refresh_token" });
  await prisma.googleAccount.update({
    where: { userId_purpose: { userId, purpose } },
    data: {
      accessToken: seal(tokens.access_token),
      expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
      // Jeton enregistré en clair avant le chiffrement : rechiffré au passage.
      ...(isSealed(account.refreshToken) ? {} : { refreshToken: seal(refreshToken) }),
    },
  });
  return tokens.access_token;
}

async function api(userId: string, path: string, init: RequestInit = {}, base = API) {
  const token = await accessTokenFor(userId, "CALENDAR");
  if (!token) throw new Error("Google Agenda non connecté pour cet utilisateur");
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(10000),
  });
  if (res.status === 204) return null;
  const json = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(json?.error?.message || `Google ${res.status}`), { status: res.status });
  return json;
}

type EntryForGoogle = {
  id: string;
  date: Date;
  durationMin: number | null;
  session?: string | null;
  type: keyof typeof calendarEntryTypeLabels;
  notes: string | null;
  googleEventId: string | null;
  status: string;
  ownerId: string | null;
  title: string | null;
  company: { name: string } | null;
  contact: { name: string; email: string | null; phone: string | null } | null;
  location?: string | null;
  siteUrl?: string | null;
};

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function eventBody(e: EntryForGoogle) {
  const description = [
    // Session de prospection : ce qu'elle contient et le lien pour la démarrer.
    isSessionChannel(e.session) &&
      `${sessionCountLabel(e.session, e.durationMin ?? 30)} à traiter · Démarrer : ${process.env.APP_URL || "https://crm.parcel-ia.com"}/prospecter?canal=${e.session}`,
    e.notes,
    e.siteUrl,
    e.contact && `Contact : ${e.contact.name}`,
    e.contact?.email && `Email : ${e.contact.email}`,
    e.contact?.phone && `Tél : ${e.contact.phone}`,
    "— créé depuis le CRM",
  ].filter(Boolean).join("\n");
  return {
    summary: entrySummary(e),
    description,
    ...(e.location ? { location: e.location } : {}),
    start: { dateTime: e.date.toISOString(), timeZone: timeZone() },
    end: { dateTime: addMinutes(e.date, e.durationMin ?? entryMinutes(e.type, isFixedTime(e))).toISOString(), timeZone: timeZone() },
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: REMINDER_MINUTES }] },
    extendedProperties: { private: { crmEntryId: e.id } },
  };
}

const loadEntry = (id: string) =>
  prisma.calendarEntry.findUnique({ where: { id }, include: { company: true, contact: true } });

/** Crée ou met à jour l'événement Google (dans le calendrier du propriétaire de la tâche). Ne lève jamais d'erreur. */
export async function pushEntry(entryId: string) {
  try {
    const e = await loadEntry(entryId);
    if (!e || !hasTime(e.type) || !e.ownerId) return;
    if (e.googleEventId === NO_GOOGLE_EVENT) return; // l'utilisateur a choisi de ne pas la mettre dans son agenda
    if (!(await getGoogleAccount(e.ownerId, "CALENDAR"))) return;
    if (e.status === "CANCELLED") return removeEvent(e.ownerId, e.googleEventId, e.id);

    if (e.googleEventId) {
      try {
        await api(e.ownerId, `/${e.googleEventId}`, { method: "PATCH", body: JSON.stringify(eventBody(e)) });
        return;
      } catch (err) {
        if ((err as { status?: number }).status !== 404 && (err as { status?: number }).status !== 410) throw err;
      }
    }
    const created = await api(e.ownerId, "", { method: "POST", body: JSON.stringify(eventBody(e)) });
    await prisma.calendarEntry.update({ where: { id: e.id }, data: { googleEventId: created.id } });
  } catch (err) {
    console.error("[google] push", (err as Error).message);
  }
}

/** Crée un événement Google Calendar avec visio Google Meet et invite le prospect par email si connu
 * (Google envoie l'invitation). Si crmEntryId est fourni, l'événement reste synchronisé avec la tâche du CRM. */
export async function createMeetEvent(
  userId: string,
  opts: { summary: string; description?: string; start: Date; minutes?: number; attendeeEmail?: string | null; crmEntryId?: string; invite?: boolean }
) {
  const end = addMinutes(opts.start, opts.minutes ?? EVENT_MINUTES);
  const body: Record<string, unknown> = {
    summary: opts.summary,
    description: opts.description,
    start: { dateTime: opts.start.toISOString(), timeZone: timeZone() },
    end: { dateTime: end.toISOString(), timeZone: timeZone() },
    conferenceData: {
      createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } },
    },
  };
  if (opts.crmEntryId) {
    body.extendedProperties = { private: { crmEntryId: opts.crmEntryId } };
    body.reminders = { useDefault: false, overrides: [{ method: "popup", minutes: REMINDER_MINUTES }] };
  }
  // « Envoyer l'invitation » : le prospect est invité et Google lui écrit. Sans cela, l'événement est seulement dans l'agenda de l'utilisateur.
  const invite = Boolean(opts.attendeeEmail) && opts.invite !== false;
  if (invite) body.attendees = [{ email: opts.attendeeEmail }];

  const created = await api(userId, `?conferenceDataVersion=1&sendUpdates=${invite ? "all" : "none"}`, {
    method: "POST",
    body: JSON.stringify(body),
  });
  return { eventId: created?.id as string, meetLink: meetOf(created) };
}

/** Lien Google Meet d'un événement Google (visio), s'il en a un. */
export const meetOf = (ev: { hangoutLink?: string; conferenceData?: { entryPoints?: { entryPointType: string; uri: string }[] } } | null | undefined): string | null =>
  ev?.conferenceData?.entryPoints?.find((e) => e.entryPointType === "video")?.uri ?? ev?.hangoutLink ?? null;

const meetRequest = () => ({ createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: "hangoutsMeet" } } });

/**
 * Lien Google Meet d'un événement du CRM : celui déjà noté, sinon une visio ajoutée à son événement Google (créé au besoin dans l'agenda
 * de son responsable, sans invitation). Le lien est noté sur l'événement (« Lien Meet : … »).
 */
export async function ensureEntryMeet(entryId: string): Promise<string> {
  const e = await loadEntry(entryId);
  if (!e) throw new Error("Événement introuvable");
  const existing = meetInNotes(e.notes);
  if (existing) return existing;
  if (!e.ownerId || !(await getGoogleAccount(e.ownerId, "CALENDAR"))) throw new Error("Connecte Google Agenda (page Agenda) pour créer un lien Meet.");
  if (e.googleEventId === NO_GOOGLE_EVENT) throw new Error("Cet événement n'est pas dans Google Agenda (réservé par Calendly) : le lien de visio est dans l'invitation Calendly.");
  let eventId = e.googleEventId;
  let link: string | null = null;
  if (eventId) {
    link = await addMeetToEvent(e.ownerId, eventId).catch((err) => {
      if ((err as { status?: number }).status === 404 || (err as { status?: number }).status === 410) return null;
      throw err;
    });
  }
  if (!link) {
    const created = await api(e.ownerId, "?conferenceDataVersion=1&sendUpdates=none", { method: "POST", body: JSON.stringify({ ...eventBody(e), conferenceData: meetRequest() }) });
    eventId = created.id as string;
    link = await waitForMeet(e.ownerId, eventId, created);
  }
  await prisma.calendarEntry.update({ where: { id: e.id }, data: { googleEventId: eventId, notes: [e.notes, `Lien Meet : ${link}`].filter(Boolean).join("\n") } });
  return link;
}

/** Ajoute une visio Google Meet à un événement existant de l'agenda de la personne (aucune invitation envoyée) ; renvoie le lien. */
export async function addMeetToEvent(userId: string, googleEventId: string): Promise<string> {
  const patch = () =>
    api(userId, `/${encodeURIComponent(googleEventId)}?conferenceDataVersion=1&sendUpdates=none`, {
      method: "PATCH",
      body: JSON.stringify({ conferenceData: meetRequest() }),
    });
  return waitForMeet(userId, googleEventId, await patch());
}

type MeetEvent = Parameters<typeof meetOf>[0] & { conferenceData?: { createRequest?: { status?: { statusCode?: string } } } };

/**
 * Lien Meet d'un événement qui vient de demander sa visio : Google la crée parfois quelques secondes après sa réponse (statut « pending »),
 * on relit donc l'événement jusqu'à 6 fois (≈ 4 s). Refus de Google (Meet désactivé sur le compte) : on le dit.
 */
async function waitForMeet(userId: string, eventId: string, first: MeetEvent): Promise<string> {
  let ev = first;
  for (let i = 0; i < 6; i++) {
    const link = meetOf(ev);
    if (link) return link;
    if (ev?.conferenceData?.createRequest?.status?.statusCode === "failure") throw new Error("Google a refusé de créer la visio (Google Meet est peut-être désactivé sur ce compte Google)");
    await new Promise((r) => setTimeout(r, 700));
    ev = await api(userId, `/${encodeURIComponent(eventId)}`);
  }
  throw new Error("Google n'a pas encore créé la visio : réessaie dans un instant depuis la fiche de l'événement");
}

/** Réunion Google Meet immédiate (dans 2 minutes), avec invitation au prospect si son email est connu. */
export async function createMeetInvite(userId: string, opts: { summary: string; attendeeEmail?: string | null }) {
  const { meetLink } = await createMeetEvent(userId, { summary: opts.summary, start: addMinutes(new Date(), 2), attendeeEmail: opts.attendeeEmail });
  if (!meetLink) throw new Error("Google n'a pas renvoyé de lien Google Meet.");
  return { meetLink, invited: Boolean(opts.attendeeEmail) };
}

/** Supprime l'événement Google lié. Avec notify, les invités reçoivent l'annulation. */
export async function removeEvent(userId: string | null, googleEventId: string | null, entryId?: string, notify = false) {
  if (!googleEventId || googleEventId === NO_GOOGLE_EVENT || !userId) return;
  try {
    if (!(await getGoogleAccount(userId, "CALENDAR"))) return;
    await api(userId, `/${googleEventId}${notify ? "?sendUpdates=all" : ""}`, { method: "DELETE" });
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status !== 404 && status !== 410) console.error("[google] delete", (err as Error).message);
  }
  if (entryId) await prisma.calendarEntry.updateMany({ where: { id: entryId }, data: { googleEventId: null } });
}

/**
 * Ajoute une personne (son adresse) aux invités d'un événement de l'agenda principal de `ownerId` : Google lui envoie l'invitation et
 * l'événement arrive dans son propre agenda. Rien à faire si elle y est déjà.
 */
export async function addAttendee(ownerId: string, googleEventId: string, email: string): Promise<"added" | "already"> {
  const path = `/${encodeURIComponent(googleEventId)}`;
  const ev = await api(ownerId, path);
  const attendees: { email: string }[] = ev?.attendees ?? [];
  if (attendees.some((a) => a.email?.toLowerCase() === email.toLowerCase())) return "already";
  await api(ownerId, `${path}?sendUpdates=all`, { method: "PATCH", body: JSON.stringify({ attendees: [...attendees, { email }] }) });
  return "added";
}

export type ExternalEvent = { id: string; title: string; start: string; end?: string; allDay: boolean; ownerName: string; ownerId?: string; meetUrl?: string | null; calendarName?: string };

// ---------- Autres agendas lus (en plus du principal) ----------

export type ReadCalendar = { id: string; name: string };
const readCalendarsKey = (uid: string) => `google-calendars:${uid}`;

/** Agendas Google que le CRM lit pour une personne, en plus de son agenda principal (toujours lu : le CRM y écrit). */
export async function readCalendars(uid: string): Promise<ReadCalendar[]> {
  const raw = (await prisma.setting.findUnique({ where: { key: readCalendarsKey(uid) } }))?.value;
  try {
    const list = raw ? (JSON.parse(raw) as ReadCalendar[]) : [];
    return Array.isArray(list) ? list.filter((c) => c && typeof c.id === "string" && c.id !== "primary") : [];
  } catch {
    return [];
  }
}

export async function saveReadCalendars(uid: string, list: ReadCalendar[]) {
  const key = readCalendarsKey(uid);
  if (!list.length) return prisma.setting.deleteMany({ where: { key } });
  const value = JSON.stringify(list);
  return prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

/** Agendas que la personne peut lire dans Google : le sien, ceux qu'elle a créés, ceux partagés avec elle et ses abonnements. */
export async function listCalendars(uid: string): Promise<{ id: string; name: string; primary: boolean }[]> {
  const res = await api(uid, "/users/me/calendarList?minAccessRole=reader&maxResults=250", {}, CAL_ROOT);
  const items: { id: string; summary?: string; summaryOverride?: string; primary?: boolean }[] = res?.items ?? [];
  return items.map((c) => ({ id: c.primary ? "primary" : c.id, name: c.summaryOverride || c.summary || c.id, primary: !!c.primary }));
}

type GoogleItem = {
  id: string;
  iCalUID?: string;
  status?: string;
  summary?: string;
  transparency?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: { crmEntryId?: string } };
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType: string; uri: string }[] };
};
/** Même invitation dans plusieurs agendas (principal et Parcel-ia…) : une seule fois. Chaque occurrence d'un événement répété compte à part. */
const itemKey = (ev: GoogleItem) => `${ev.iCalUID ?? ev.id}|${ev.start?.dateTime ?? ev.start?.date ?? ""}`;

/** Événements des autres agendas lus, entre deux dates (un agenda qui ne répond plus est sauté). */
async function otherCalendarItems(uid: string, query: string): Promise<(GoogleItem & { calendarName: string })[]> {
  const lists = await Promise.all(
    (await readCalendars(uid)).map(async (cal) => {
      try {
        const res = await api(uid, `?${query}`, {}, eventsBase(cal.id));
        return ((res?.items ?? []) as GoogleItem[]).map((ev) => ({ ...ev, calendarName: cal.name }));
      } catch (err) {
        console.warn(`[google] agenda « ${cal.name} »`, (err as Error).message);
        return [];
      }
    })
  );
  return lists.flat();
}

/**
 * Envoie les tâches en attente des comptes connectés et récupère les modifications faites dans Google.
 * `onlyUserId` limite la synchronisation à un seul agenda (vue « moi » ou profil restreint : inutile, et lent, d'aller
 * chercher les agendas de toute l'équipe). Les agendas sont synchronisés en parallèle : un Google lent ou un jeton expiré
 * chez un collègue ne bloque plus les autres.
 */
export async function syncGoogle(
  rangeStart: Date,
  rangeEnd: Date,
  opts: { onlyUserId?: string } = {}
): Promise<{
  external: ExternalEvent[];
  updated: number;
  errors: { userId: string; ownerName: string; message: string }[];
}> {
  const accounts = (await listConnectedAccounts("CALENDAR")).filter((a) => !opts.onlyUserId || a.userId === opts.onlyUserId);
  if (!accounts.length) return { external: [], updated: 0, errors: [] };

  const external: ExternalEvent[] = [];
  let updated = 0;
  const errors: { userId: string; ownerName: string; message: string }[] = [];

  await Promise.all(
    accounts.map(async (account) => {
      try {
        const pending = await prisma.calendarEntry.findMany({
          where: {
            googleEventId: null,
            status: "PLANNED",
            ownerId: account.userId,
            type: { in: ["DEMO", "VISIT", "OTHER"] },
            date: { gte: new Date(Date.now() - 86400000) },
          },
          select: { id: true },
          take: 40,
        });
        for (const p of pending) await pushEntry(p.id);

        const params = new URLSearchParams({
          timeMin: rangeStart.toISOString(),
          timeMax: rangeEnd.toISOString(),
          singleEvents: "true",
          showDeleted: "true",
          maxResults: "250",
          orderBy: "startTime",
        });
        const list = await api(account.userId, `?${params.toString()}`);
        const items: GoogleItem[] = list?.items ?? [];

        // Une seule requête pour retrouver les tâches du CRM liées à ces événements (au lieu d'une par événement).
        const linked = items.map((ev) => ev.extendedProperties?.private?.crmEntryId).filter((id): id is string => !!id);
        const entries = new Map(
          (linked.length ? await prisma.calendarEntry.findMany({ where: { id: { in: linked } } }) : []).map((e) => [e.id, e])
        );

        for (const ev of items) {
          const entryId = ev.extendedProperties?.private?.crmEntryId;
          if (entryId) {
            const entry = entries.get(entryId);
            if (!entry) continue;
            if (ev.status === "cancelled") {
              if (entry.status !== "CANCELLED") {
                await prisma.calendarEntry.update({ where: { id: entryId }, data: { status: "CANCELLED" } });
                updated++;
              }
            } else if (ev.start?.dateTime) {
              // Déplacé ou rallongé dans Google Agenda : le CRM suit (début et durée).
              const newDate = new Date(ev.start.dateTime);
              const minutes = ev.end?.dateTime ? Math.round((new Date(ev.end.dateTime).getTime() - newDate.getTime()) / 60000) : null;
              const moved = Math.abs(newDate.getTime() - entry.date.getTime()) > 60000;
              const resized = minutes !== null && minutes > 0 && minutes !== (entry.durationMin ?? entryMinutes(entry.type, isFixedTime(entry)));
              if (moved || resized) {
                await prisma.calendarEntry.update({ where: { id: entryId }, data: { date: newDate, ...(resized ? { durationMin: minutes } : {}) } });
                updated++;
              }
            }
          } else if (ev.status !== "cancelled" && (ev.start?.dateTime || ev.start?.date)) {
            external.push({
              id: ev.id,
              title: ev.summary || "(sans titre)",
              start: (ev.start.dateTime ?? ev.start.date)!,
              end: ev.end?.dateTime ?? ev.end?.date,
              allDay: !ev.start.dateTime,
              ownerName: account.user.displayName,
              ownerId: account.userId,
              meetUrl: meetOf(ev),
            });
          }
        }

        // Autres agendas choisis (Parcel-ia, agendas partagés…) : affichés avec leur nom ; une invitation déjà vue n'apparaît qu'une fois.
        const seen = new Set(items.map(itemKey));
        for (const ev of await otherCalendarItems(account.userId, params.toString())) {
          if (seen.has(itemKey(ev)) || ev.status === "cancelled" || !(ev.start?.dateTime || ev.start?.date)) continue;
          seen.add(itemKey(ev));
          external.push({
            id: ev.id,
            title: ev.summary || "(sans titre)",
            start: (ev.start.dateTime ?? ev.start.date)!,
            end: ev.end?.dateTime ?? ev.end?.date,
            allDay: !ev.start.dateTime,
            ownerName: account.user.displayName,
            ownerId: account.userId,
            meetUrl: meetOf(ev),
            calendarName: ev.calendarName,
          });
        }
      } catch (err) {
        errors.push({ userId: account.userId, ownerName: account.user.displayName, message: (err as Error).message });
      }
    })
  );
  return { external, updated, errors };
}

/**
 * Créneaux occupés de l'agenda Google d'un utilisateur entre deux dates (événements avec heure, non annulés, hors journées entières).
 * Sert à dimensionner la journée de prospection. Ne lève jamais d'erreur : sans agenda connecté ou si Google répond mal, liste vide.
 */
export async function busySlots(userId: string, start: Date, end: Date): Promise<{ start: Date; end: Date }[]> {
  try {
    if (!(await getGoogleAccount(userId, "CALENDAR"))) return [];
    const params = new URLSearchParams({ timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: "true", maxResults: "100", orderBy: "startTime" });
    const list = await api(userId, `?${params.toString()}`);
    // Les autres agendas lus (Parcel-ia…) occupent aussi le temps : pas de prospection pendant leurs réunions.
    const items: GoogleItem[] = [...(list?.items ?? []), ...(await otherCalendarItems(userId, params.toString()))];
    return items
      .filter((ev) => ev.status !== "cancelled" && ev.transparency !== "transparent" && ev.start?.dateTime && ev.end?.dateTime)
      .map((ev) => ({ start: new Date(ev.start!.dateTime!), end: new Date(ev.end!.dateTime!) }));
  } catch (err) {
    console.warn("[google] busy", (err as Error).message);
    return [];
  }
}

import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Suivi des ouvertures de mails : une image invisible (1 × 1 px) dans chaque brouillon créé par le CRM. Quand le prospect ouvre le mail,
 * sa messagerie charge l'image : on le note sur la fiche (pas de notification).
 *
 * Fiabilité : indicatif. Une ouverture n'est comptée qu'une fois le mail réellement envoyé (détecté dans Gmail) et au moins une minute après,
 * pour ne pas compter le brouillon relu ni le mail vu dans « Envoyés ». Certaines messageries bloquent les images (rien n'est compté) ou
 * les préchargent (ouverture comptée trop tôt).
 *
 * Rangement (table Setting, pas de migration) :
 *   mailTrack:<jeton>                  → { userId, companyId, contactId, to, subject, createdAt, sentAt, opens[] }
 *   mailTrackTo:<utilisateur>:<email>  → dernier jeton envoyé à cette adresse (pour le marquer « envoyé »)
 *   mailTracking:<utilisateur>         → "off" si l'utilisateur a désactivé le suivi
 */
type Tracker = { userId: string; companyId: string; contactId: string | null; to: string; subject: string; createdAt: string; sentAt: string | null; opens: string[] };

const GRACE_MS = 60_000;
const trackKey = (t: string) => `mailTrack:${t}`;
const toKey = (uid: string, to: string) => `mailTrackTo:${uid}:${to.trim().toLowerCase()}`;
const prefKey = (uid: string) => `mailTracking:${uid}`;

export const isToken = (t: string) => /^[0-9a-f]{24}$/.test(t);

export async function trackingEnabled(uid: string) {
  return (await prisma.setting.findUnique({ where: { key: prefKey(uid) } }))?.value !== "off";
}

export async function setTrackingEnabled(uid: string, on: boolean) {
  if (on) await prisma.setting.deleteMany({ where: { key: prefKey(uid) } });
  else await prisma.setting.upsert({ where: { key: prefKey(uid) }, create: { key: prefKey(uid), value: "off" }, update: { value: "off" } });
}

/** Nouveau jeton pour un brouillon (le précédent pour la même adresse est remplacé dans l'index). */
export async function createTracker(t: { userId: string; companyId: string; contactId: string | null; to: string; subject: string }): Promise<string> {
  const token = randomBytes(12).toString("hex");
  const value: Tracker = { ...t, createdAt: new Date().toISOString(), sentAt: null, opens: [] };
  await prisma.setting.create({ data: { key: trackKey(token), value: JSON.stringify(value) } });
  await prisma.setting.upsert({ where: { key: toKey(t.userId, t.to) }, create: { key: toKey(t.userId, t.to), value: token }, update: { value: token } });
  return token;
}

export const pixelHtml = (base: string, token: string) =>
  `<img src="${base.replace(/\/$/, "")}/api/t/${token}.gif" width="1" height="1" alt="" style="border:0;width:1px;height:1px;opacity:0" />`;

/** Le mail est parti (vu dans Gmail › Envoyés) : à partir de là, les ouvertures comptent. */
export async function markTrackerSent(uid: string, to: string, at: Date) {
  const idx = await prisma.setting.findUnique({ where: { key: toKey(uid, to) } });
  if (!idx) return;
  const row = await prisma.setting.findUnique({ where: { key: trackKey(idx.value) } });
  if (!row) return;
  const t = JSON.parse(row.value) as Tracker;
  if (t.sentAt || at.getTime() < new Date(t.createdAt).getTime() - 5 * 60_000) return;
  t.sentAt = at.toISOString();
  await prisma.setting.update({ where: { key: row.key }, data: { value: JSON.stringify(t) } });
}

/** L'image a été chargée. Renvoie vrai si c'est une nouvelle ouverture comptée. */
export async function recordOpen(token: string, now = new Date()): Promise<boolean> {
  if (!isToken(token)) return false;
  const row = await prisma.setting.findUnique({ where: { key: trackKey(token) } });
  if (!row) return false;
  const t = JSON.parse(row.value) as Tracker;
  if (!t.sentAt || now.getTime() < new Date(t.sentAt).getTime() + GRACE_MS) return false;
  // Une ouverture comptée au plus toutes les 10 minutes (une messagerie recharge parfois l'image plusieurs fois).
  const last = t.opens.at(-1);
  if (last && now.getTime() - new Date(last).getTime() < 10 * 60_000) return false;
  const first = t.opens.length === 0;
  t.opens = [...t.opens, now.toISOString()].slice(-20);
  await prisma.setting.update({ where: { key: row.key }, data: { value: JSON.stringify(t) } });
  const contact = t.contactId ? await prisma.contact.findUnique({ where: { id: t.contactId }, select: { name: true } }) : null;
  await prisma.interaction
    .create({
      data: {
        companyId: t.companyId,
        contactId: t.contactId,
        type: "NOTE",
        subject: "Mail ouvert",
        content: `${first ? "Mail ouvert" : `Mail rouvert (${t.opens.length}e ouverture)`} par ${contact?.name ?? t.to} — « ${t.subject} »`,
      },
    })
    .catch(() => {});
  return true;
}

/** Ouvertures du dernier mail suivi envoyé à ce contact (affichées sur la fiche). */
export async function opensFor(uid: string, to: string): Promise<{ sentAt: string | null; opens: string[] } | null> {
  const idx = await prisma.setting.findUnique({ where: { key: toKey(uid, to) } });
  if (!idx) return null;
  const row = await prisma.setting.findUnique({ where: { key: trackKey(idx.value) } });
  if (!row) return null;
  const t = JSON.parse(row.value) as Tracker;
  return { sentAt: t.sentAt, opens: t.opens };
}

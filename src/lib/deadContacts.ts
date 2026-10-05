import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { CHANNEL_ENTRY_TYPES } from "@/lib/outcomes";
import { eligibleFor } from "@/lib/contactPlan";

/**
 * Coordonnées mortes : une adresse mail qualifiée « invalide » (ou rejetée par le serveur de mail) et un profil LinkedIn qualifié
 * « introuvable » ne sont plus jamais proposés, sur aucune fiche : ni sur le contact d'origine, ni sur un doublon, ni sur un contact
 * ajouté plus tard avec la même coordonnée (import, extension, enrichissement, saisie). Leurs tâches prévues sont annulées et ils sortent
 * de la pipeline de prospection de ce canal.
 * « Reprendre » sur la fiche du contact lève l'interdiction (décision explicite).
 *
 * Rangement (table Setting) : dead:EMAIL:<adresse en minuscules> et dead:LINKEDIN:<identifiant du profil /in/…>.
 */
export type DeadKind = "EMAIL" | "LINKEDIN";
const PREFIX = "dead:";
const key = (kind: DeadKind, value: string) => `${PREFIX}${kind}:${value}`;

export const normEmail = (e: string | null | undefined) => {
  const v = e?.trim().toLowerCase();
  return v && v.includes("@") ? v : null;
};
/** Identifiant d'un profil LinkedIn personnel (linkedin.com/in/<id>), en minuscules ; null pour autre chose. */
export function linkedinSlug(url: string | null | undefined): string | null {
  const m = url?.match(/linkedin\.com\/in\/([^/?#\s]+)/i);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]).toLowerCase();
  } catch {
    return m[1].toLowerCase();
  }
}
const norm = (kind: DeadKind, raw: string | null | undefined) => (kind === "EMAIL" ? normEmail(raw) : linkedinSlug(raw));

type Row = { id: string; companyId: string; email: string | null; email2: string | null; phone: string | null; phone2: string | null; linkedin: string | null; name: string; stoppedChannels: string[] };
const SELECT = { id: true, companyId: true, email: true, email2: true, phone: true, phone2: true, linkedin: true, name: true, stoppedChannels: true } as const;

async function deadValues(kind: DeadKind): Promise<Set<string>> {
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: `${PREFIX}${kind}:` } }, select: { key: true } });
  return new Set(rows.map((r) => r.key.slice(`${PREFIX}${kind}:`.length)));
}

/** Retire la coordonnée morte de chaque contact concerné : 2e adresse utilisée si elle est bonne, sinon canal arrêté et tâches annulées. */
async function apply(rows: Row[], dead: { EMAIL: Set<string>; LINKEDIN: Set<string> }) {
  let stopped = 0;
  let cancelled = 0;
  const touched = new Map<string, Set<"EMAIL" | "LINKEDIN">>();
  for (const c of rows) {
    const data: Prisma.ContactUpdateInput = {};
    const stop = new Set<"EMAIL" | "LINKEDIN">();
    const e1 = normEmail(c.email);
    const e2 = normEmail(c.email2);
    if (e2 && dead.EMAIL.has(e2)) data.email2 = null;
    if (e1 && dead.EMAIL.has(e1) && !c.stoppedChannels.includes("EMAIL")) {
      if (e2 && !dead.EMAIL.has(e2)) Object.assign(data, { email: c.email2, email2: null });
      else stop.add("EMAIL");
    }
    const slug = linkedinSlug(c.linkedin);
    if (slug && dead.LINKEDIN.has(slug) && !c.stoppedChannels.includes("LINKEDIN")) stop.add("LINKEDIN");
    if (stop.size) data.stoppedChannels = [...new Set([...c.stoppedChannels, ...stop])];
    if (!Object.keys(data).length) continue;
    await prisma.contact.update({ where: { id: c.id }, data });
    if (!stop.size) continue;
    stopped++;
    const types = [...stop].flatMap((ch) => [...CHANNEL_ENTRY_TYPES[ch]]);
    cancelled += (await prisma.calendarEntry.updateMany({ where: { contactId: c.id, status: "PLANNED", type: { in: types } }, data: { status: "CANCELLED" } })).count;
    touched.set(c.companyId, new Set([...(touched.get(c.companyId) ?? []), ...stop]));
  }
  // Tâches sans contact précis : annulées si plus personne dans l'entreprise n'est joignable par ce canal.
  for (const [companyId, channels] of touched) {
    const contacts = await prisma.contact.findMany({ where: { companyId } });
    for (const ch of channels) {
      if (contacts.some((c) => eligibleFor(c, ch))) continue;
      cancelled += (
        await prisma.calendarEntry.updateMany({ where: { companyId, contactId: null, status: "PLANNED", type: { in: [...CHANNEL_ENTRY_TYPES[ch]] } }, data: { status: "CANCELLED" } })
      ).count;
    }
  }
  return { stopped, cancelled };
}

/** Contacts qui portent une coordonnée morte (tous, ou seulement ceux modifiés depuis `since`). */
async function candidates(dead: { EMAIL: Set<string>; LINKEDIN: Set<string> }, since?: Date): Promise<Row[]> {
  const recent = since ? { updatedAt: { gte: since } } : {};
  const emails = [...dead.EMAIL];
  const [byMail, withLinkedin] = await Promise.all([
    emails.length
      ? prisma.contact.findMany({ where: { ...recent, OR: [{ email: { in: emails, mode: "insensitive" } }, { email2: { in: emails, mode: "insensitive" } }] }, select: SELECT })
      : [],
    dead.LINKEDIN.size ? prisma.contact.findMany({ where: { ...recent, linkedin: { contains: "/in/", mode: "insensitive" }, NOT: { stoppedChannels: { has: "LINKEDIN" } } }, select: SELECT }) : [],
  ]);
  const rows = new Map<string, Row>();
  for (const c of byMail) rows.set(c.id, c);
  for (const c of withLinkedin) if (dead.LINKEDIN.has(linkedinSlug(c.linkedin) ?? "")) rows.set(c.id, c);
  return [...rows.values()];
}

/** Qualifie une coordonnée comme morte et l'applique tout de suite partout. Renvoie la clé enregistrée (pour l'annulation), ou null. */
export async function markDead(kind: DeadKind, raw: string | null | undefined, info: { by?: string | null; reason?: string } = {}) {
  const value = norm(kind, raw);
  if (!value) return null;
  const k = key(kind, value);
  const v = JSON.stringify({ at: new Date().toISOString(), by: info.by ?? null, reason: info.reason ?? null });
  await prisma.setting.upsert({ where: { key: k }, create: { key: k, value: v }, update: {} });
  const dead = { EMAIL: new Set<string>(), LINKEDIN: new Set<string>() };
  dead[kind].add(value);
  await apply(await candidates(dead), dead);
  return k;
}

/** « Reprendre » un contact : ses coordonnées ne sont plus considérées comme mortes. */
export async function forgetDead(c: { email?: string | null; email2?: string | null; linkedin?: string | null }) {
  const keys = [
    ...[c.email, c.email2].map((e) => normEmail(e)).filter((v): v is string => !!v).map((v) => key("EMAIL", v)),
    ...[linkedinSlug(c.linkedin)].filter((v): v is string => !!v).map((v) => key("LINKEDIN", v)),
  ];
  if (keys.length) await prisma.setting.deleteMany({ where: { key: { in: keys } } });
}

/** Annulation d'une action du cockpit : retire les coordonnées qu'elle avait qualifiées de mortes. */
export async function unmarkDead(keys: string[] | undefined) {
  const own = (keys ?? []).filter((k) => k.startsWith(PREFIX));
  if (own.length) await prisma.setting.deleteMany({ where: { key: { in: own } } });
}

export const isDeadEmail = async (raw: string | null | undefined) => {
  const v = normEmail(raw);
  return !!v && !!(await prisma.setting.findUnique({ where: { key: key("EMAIL", v) }, select: { key: true } }));
};

/**
 * Rattrapage : applique la liste à tous les contacts (chaque jour) ou à ceux modifiés récemment (après chaque action, pour un contact
 * ajouté ou corrigé avec une coordonnée morte). Le premier passage reprend aussi l'historique (anciennes qualifications « Adresse invalide »,
 * « Mail non remis à … », « Profil introuvable »).
 */
export async function sweepDead(opts: { since?: Date } = {}) {
  if (!opts.since) await backfill();
  const dead = { EMAIL: await deadValues("EMAIL"), LINKEDIN: await deadValues("LINKEDIN") };
  if (!dead.EMAIL.size && !dead.LINKEDIN.size) return { stopped: 0, cancelled: 0 };
  return apply(await candidates(dead, opts.since), dead);
}

async function backfill() {
  const flag = "dead:backfilled";
  const claimed = await prisma.setting.create({ data: { key: flag, value: new Date().toISOString() } }).then(() => true).catch(() => false);
  if (!claimed) return;
  const notes = await prisma.interaction.findMany({
    where: { OR: [{ content: { startsWith: "Adresse invalide" } }, { content: { startsWith: "Mail non remis à " } }, { content: { startsWith: "Profil introuvable" } }] },
    select: { content: true, contact: { select: { email: true, linkedin: true, stoppedChannels: true } } },
  });
  const values: { kind: DeadKind; value: string }[] = [];
  for (const n of notes) {
    const bounced = n.content.match(/^Mail non remis à (\S+@\S+)/);
    if (bounced) values.push({ kind: "EMAIL", value: bounced[1] });
    // « Adresse invalide » sans 2e adresse : l'adresse est restée sur le contact, arrêté pour les mails.
    else if (n.content.startsWith("Adresse invalide") && n.contact?.email && n.contact.stoppedChannels.includes("EMAIL")) values.push({ kind: "EMAIL", value: n.contact.email });
    else if (n.content.startsWith("Profil introuvable") && n.contact?.linkedin) values.push({ kind: "LINKEDIN", value: n.contact.linkedin });
  }
  for (const v of values) {
    const value = norm(v.kind, v.value);
    if (value) await prisma.setting.upsert({ where: { key: key(v.kind, value) }, create: { key: key(v.kind, value), value: JSON.stringify({ at: new Date().toISOString(), reason: "historique" }) }, update: {} });
  }
}

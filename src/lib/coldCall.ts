import { format, startOfDay } from "date-fns";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { IN_PIPELINE } from "@/lib/companyFilters";
import { SEQUENCE_STATUSES } from "@/lib/cycleEngine";
import { phonesOf, sortContacts } from "@/lib/contactPlan";
import { categoryOf } from "@/lib/shopCategory";
import { sectorNames } from "@/lib/sectors";
import { getSectorExtras } from "@/lib/sectorSettings";

/**
 * Séance de cold call : les numéros joignables de toutes les fiches jamais passées en call de démo, tirés au hasard dans un secteur.
 * Une entreprise ne sort qu'une fois par jour (toute l'équipe confondue) : dès qu'un de ses numéros a été tiré dans une séance, ou que l'un
 * de ses contacts (ou, sans contact précis, l'entreprise) a eu un appel noté aujourd'hui, ses autres numéros ne sortent plus.
 */

/** Numéro comparable : chiffres seuls, +33 ramené à 0 (« 06 12… », « +33 6 12… » et « 0612… » sont le même numéro). */
export const phoneKey = (p: string) => {
  const d = p.replace(/\D/g, "");
  return d.startsWith("33") && d.length === 11 ? `0${d.slice(2)}` : d;
};

/** Numéros déjà tirés aujourd'hui (une ligne de réglage par jour ; les jours passés sont effacés au tirage suivant). */
const servedKey = (now: Date) => `coldcall:${format(now, "yyyy-MM-dd")}`;
async function servedToday(now: Date): Promise<Set<string>> {
  const row = await prisma.setting.findUnique({ where: { key: servedKey(now) } });
  return new Set(row ? (JSON.parse(row.value) as string[]) : []);
}

/** `phone` : le numéro tel qu'il est noté sur la fiche (à composer) ; `key` : sa forme comparable. */
export type ColdNumber = { key: string; phone: string; companyId: string; contactId: string; sector: string };

/**
 * Toutes les fiches qui n'ont jamais eu de call de démo planifié (prospects, quel que soit le responsable ou le classement), et leurs numéros
 * encore libres aujourd'hui, un par numéro (le meilleur contact). Pas les « Perdu » (ils ont dit non), ni la pertinence « Peu » (hors pipeline),
 * ni une fiche en pause, ni un contact dont les appels sont arrêtés (mauvais numéro, ne plus être contacté). Un profil restreint garde ses propres fiches.
 */
export async function coldCallNumbers(userId: string, restricted: boolean, now = new Date()): Promise<ColdNumber[]> {
  const neverDemo: Prisma.CompanyWhereInput = { statusChanges: { none: { status: "DEMO_SCHEDULED" } }, calendarEntries: { none: { type: "DEMO" } } };
  const [companies, served, calls, extras] = await Promise.all([
    prisma.company.findMany({
      where: { AND: [{ status: { in: SEQUENCE_STATUSES.filter((s) => s !== "ON_HOLD") } }, neverDemo, IN_PIPELINE, { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] }, ...(restricted ? [{ assignedToId: userId }] : [])] },
      // Le strict nécessaire, contacts avec numéro seulement : cette liste est relue à chaque numéro tiré (trafic de la base).
      select: {
        id: true, name: true, website: true, tags: true, sector: true, shopCategory: true,
        contacts: { where: { OR: [{ phone: { not: null } }, { phone2: { not: null } }] }, select: { id: true, phone: true, phone2: true, isPrimary: true, isDecisionMaker: true, stoppedChannels: true, createdAt: true } },
      },
    }),
    servedToday(now),
    prisma.interaction.findMany({ where: { type: "CALL", date: { gte: startOfDay(now) } }, select: { companyId: true, contactId: true } }),
    getSectorExtras(),
  ]);
  const names = sectorNames(extras);
  const calledContacts = new Set(calls.flatMap((c) => (c.contactId ? [c.contactId] : [])));
  const calledCompanies = new Set(calls.filter((c) => !c.contactId).map((c) => c.companyId));
  // Numéros pris aujourd'hui : tirés en séance, ou d'un contact déjà appelé (un numéro partagé, comme un standard, l'est pour tous ses contacts).
  const taken = new Set(served);
  for (const co of companies)
    for (const c of co.contacts) if (calledContacts.has(c.id) || calledCompanies.has(co.id)) for (const p of phonesOf(c)) taken.add(phoneKey(p));
  // Une entreprise par jour : dès qu'un de ses numéros est pris (tiré ou appelé), ses autres numéros ne sortent plus aujourd'hui.
  const doneCompanies = new Set(companies.filter((co) => co.contacts.some((c) => phonesOf(c).some((p) => taken.has(phoneKey(p))))).map((co) => co.id));
  const out: ColdNumber[] = [];
  const seen = new Set<string>();
  for (const co of companies) {
    if (doneCompanies.has(co.id)) continue;
    const sector = categoryOf({ name: co.name, website: co.website, tags: co.tags, sector: co.sector, shopCategory: co.shopCategory }, names).category;
    for (const c of sortContacts(co.contacts)) {
      if (c.stoppedChannels.includes("CALL")) continue;
      for (const p of phonesOf(c)) {
        const key = phoneKey(p);
        if (key.length < 9 || taken.has(key) || seen.has(key)) continue;
        seen.add(key);
        out.push({ key, phone: p, companyId: co.id, contactId: c.id, sector });
      }
    }
  }
  return out;
}

/** Tire un numéro au hasard (dans un secteur, ou tous secteurs si `sector` est vide) et le marque pris pour la journée ; `left` : les autres numéros encore libres. */
export async function pickColdCall(userId: string, restricted: boolean, sector: string | null, now = new Date()): Promise<(ColdNumber & { left: number }) | null> {
  const pool = (await coldCallNumbers(userId, restricted, now)).filter((n) => !sector || n.sector === sector);
  if (!pool.length) return null;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const key = servedKey(now);
  const served = [...(await servedToday(now)), pick.key];
  await prisma.setting.upsert({ where: { key }, create: { key, value: JSON.stringify(served) }, update: { value: JSON.stringify(served) } });
  await prisma.setting.deleteMany({ where: { key: { startsWith: "coldcall:", lt: key } } });
  // Les autres numéros de la même entreprise ne sortent plus aujourd'hui.
  return { ...pick, left: pool.filter((n) => n.companyId !== pick.companyId).length };
}

import { prisma } from "@/lib/prisma";
import { lookupSiren } from "@/lib/entreprisesApi";
import { findSiren } from "@/lib/sirenFinder";
import { hasNamedDecider } from "@/lib/tierRules";

/**
 * Décideur nommé d'une fiche A : le dirigeant inscrit à l'annuaire des entreprises (gratuit, via le SIREN, retrouvé sur le site s'il manque)
 * devient un contact « décideur ». Le mail d'un A ne part qu'à une personne : sans lui, le commercial n'a que le standard.
 * Renvoie le nom ajouté, ou null (déjà un décideur, rien trouvé).
 */
export async function findDecider(companyId: string): Promise<string | null> {
  const c = await prisma.company.findUnique({ where: { id: companyId }, include: { contacts: true } });
  if (!c) return null;
  await prisma.company.update({ where: { id: companyId }, data: { deciderCheckedAt: new Date() } });
  if (hasNamedDecider(c.contacts)) return null;
  let siren = c.siren?.replace(/\s/g, "") || null;
  if (!siren && c.website) {
    siren = (await findSiren(c.website, [c.name, c.legalName ?? ""]).catch(() => null))?.siren ?? null;
    if (siren) await prisma.company.update({ where: { id: companyId }, data: { siren } });
  }
  if (!siren) return null;
  const found = await lookupSiren(siren).catch(() => null);
  const boss = found?.people.find((p) => !c.contacts.some((k) => k.name.trim().toLowerCase() === p.name.trim().toLowerCase()));
  if (!boss) return null;
  await prisma.contact.create({ data: { companyId, name: boss.name, role: boss.role || "Dirigeant", isDecisionMaker: true, isPrimary: !c.contacts.some((k) => k.isPrimary) } });
  return boss.name;
}

/** Chaque matin : les fiches avec un Tier sans décideur nommé jamais cherchées (ou il y a plus d'un mois), quelques-unes à la fois (annuaire public). */
export async function findMissingDeciders(limit = 40): Promise<{ checked: number; added: number }> {
  const monthAgo = new Date(Date.now() - 30 * 86_400_000);
  const rows = await prisma.company.findMany({
    where: { tier: { not: null }, status: { in: ["TO_CONTACT", "TO_CALL", "ON_HOLD"] }, OR: [{ deciderCheckedAt: null }, { deciderCheckedAt: { lt: monthAgo } }] },
    select: { id: true, contacts: { select: { name: true, isDecisionMaker: true, role: true } } },
    orderBy: [{ relevance: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: limit * 3,
  });
  let checked = 0;
  let added = 0;
  for (const r of rows.filter((x) => !hasNamedDecider(x.contacts)).slice(0, limit)) {
    checked++;
    if (await findDecider(r.id).catch(() => null)) added++;
  }
  return { checked, added };
}

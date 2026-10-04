import { prisma } from "@/lib/prisma";
import { lookupSiren } from "@/lib/entreprisesApi";
import { analyzeSite } from "@/lib/siteAnalysis";
import { standardizeSector } from "@/lib/sectors";
import { getSectorExtras } from "@/lib/sectorSettings";
import type { Prisma } from "@/generated/prisma";

const BATCH = 8;

const departmentOf = (postalCode: string) => (/^9[78]/.test(postalCode) ? postalCode.slice(0, 3) : postalCode.slice(0, 2));
const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);

/**
 * Complète une fiche toute seule : annuaire des entreprises (si SIREN) et analyse du site (si site).
 * Ne remplit que les champs vides, n'écrase jamais une saisie. Le dirigeant devient le premier contact d'une fiche qui n'en a pas.
 */
export async function enrichCompany(id: string) {
  const c = await prisma.company.findUnique({ where: { id }, include: { _count: { select: { contacts: true } } } });
  if (!c) return null;
  const data: Prisma.CompanyUpdateInput = { enrichedAt: new Date() };
  const filled: string[] = [];
  const fill = <K extends keyof typeof c>(key: K, value: (typeof c)[K] | undefined) => {
    if (value != null && value !== "" && (c[key] == null || c[key] === "")) {
      (data as Record<string, unknown>)[key as string] = value;
      filled.push(String(key));
    }
  };

  if (c.siren) {
    const found = await lookupSiren(c.siren.replace(/\s/g, "")).catch(() => null);
    if (found) {
      const f = found.fields;
      fill("legalName", f.legalName);
      fill("naf", f.naf);
      fill("sector", f.sector ? standardizeSector(f.sector, await getSectorExtras()) : undefined);
      fill("size", f.size);
      fill("address", f.address);
      fill("postalCode", f.postalCode);
      fill("department", f.postalCode ? departmentOf(f.postalCode) : undefined);
      fill("city", f.city);
      fill("revenue", num(f.revenue));
      fill("revenueYear", f.revenueYear);
      const boss = found.people[0];
      if (boss && c._count.contacts === 0) {
        data.contacts = { create: [{ name: boss.name, role: boss.role || "Dirigeant", isDecisionMaker: true, isPrimary: true }] };
        filled.push("contact");
      }
    }
  }
  if (c.website) {
    const site = await analyzeSite(c.website).catch(() => null);
    if (site?.ok) {
      fill("cms", site.cms ?? undefined);
      fill("linkedin", site.socials.linkedin);
      fill("instagram", site.socials.instagram);
      fill("facebook", site.socials.facebook);
      fill("productCount", site.catalogue?.productCount ?? undefined);
      fill("avgPrice", site.catalogue?.avgPrice ?? undefined);
    }
  }
  await prisma.company.update({ where: { id }, data });
  return filled;
}

/** Les nouvelles fiches pas encore enrichies (avec un SIREN ou un site), par petits lots : à chaque synchro Gmail d'un onglet ouvert, et chaque nuit. */
export async function enrichPending() {
  const todo = await prisma.company.findMany({
    where: { enrichedAt: null, OR: [{ siren: { not: null } }, { website: { not: null } }] },
    orderBy: { createdAt: "asc" },
    take: BATCH,
    select: { id: true, name: true },
  });
  const out: Record<string, string[] | null> = {};
  for (const t of todo) {
    // Réservée avant d'être traitée : deux onglets ouverts n'enrichissent jamais la même fiche (pas de dirigeant en double).
    const { count } = await prisma.company.updateMany({ where: { id: t.id, enrichedAt: null }, data: { enrichedAt: new Date() } });
    if (count) out[t.name] = await enrichCompany(t.id);
  }
  // Fiches sans SIREN ni site : rien à chercher, elles ne repassent pas.
  await prisma.company.updateMany({ where: { enrichedAt: null, siren: null, website: null }, data: { enrichedAt: new Date() } });
  return out;
}

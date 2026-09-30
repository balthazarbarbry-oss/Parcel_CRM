import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { domainOf } from "@/lib/dedupe";
import { extractSiren, lookupSiren } from "@/lib/entreprisesApi";
import { analyzeSite, cmsLabel } from "@/lib/siteAnalysis";
import type { CompanyCms } from "@/generated/prisma";

export const dynamic = "force-dynamic";
// L'analyse d'un site (catalogue, plan de site) peut prendre une dizaine de secondes.
export const maxDuration = 30;

export type LookupResponse = {
  ok: boolean;
  /** Champs de la fiche à remplir (valeurs prêtes à afficher). */
  company: Record<string, string>;
  /** Dirigeants trouvés, pour préremplir le premier contact. */
  people: { name: string; role: string }[];
  /** Ce que l'analyse du site a trouvé. */
  site: { cms: CompanyCms | null; cmsLabel: string | null; productCount: number | null; avgPrice: number | null; source: string | null; suggestedName: string | null; notes: string[] } | null;
  /** Fiches déjà présentes dans le CRM (même SIREN ou même site) : pour éviter les doublons. */
  existing: { id: string; name: string; reason: string }[];
  errors: string[];
};

/** Autoremplissage de la création de fiche : depuis un lien Pappers (ou un SIREN) et/ou depuis l'adresse du site. */
export async function POST(request: Request) {
  if (!(await currentUser())) return Response.json({ ok: false, errors: ["Non connecté"] }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { pappers?: string; website?: string } | null;
  const out: LookupResponse = { ok: false, company: {}, people: [], site: null, existing: [], errors: [] };

  let siren: string | null = null;
  if (body?.pappers?.trim()) {
    siren = extractSiren(body.pappers);
    if (!siren) out.errors.push("Lien Pappers non reconnu : colle l'adresse de la fiche (…/entreprise/nom-123456789) ou le SIREN.");
    else {
      try {
        const found = await lookupSiren(siren);
        if (!found) out.errors.push(`Aucune entreprise trouvée pour le SIREN ${siren}.`);
        else {
          out.ok = true;
          Object.assign(out.company, found.fields);
          out.people = found.people;
        }
      } catch (e) {
        out.errors.push(e instanceof Error ? e.message : "Annuaire des entreprises indisponible");
      }
    }
  }

  let domain = "";
  if (body?.website?.trim()) {
    const site = await analyzeSite(body.website);
    domain = domainOf(site.website);
    if (!site.ok) out.errors.push(`Site : ${site.error}`);
    else {
      out.ok = true;
      out.company.website = site.website;
      for (const [k, v] of Object.entries(site.socials)) if (v) out.company[k] = v;
      if (site.catalogue?.productCount != null) out.company.productCount = String(site.catalogue.productCount);
      if (site.catalogue?.avgPrice != null) out.company.avgPrice = String(site.catalogue.avgPrice);
      out.site = {
        cms: site.cms,
        cmsLabel: site.cms ? cmsLabel(site.cms) : null,
        productCount: site.catalogue?.productCount ?? null,
        avgPrice: site.catalogue?.avgPrice ?? null,
        source: site.catalogue?.source ?? null,
        suggestedName: site.name,
        notes: site.notes,
      };
    }
  }

  const conditions = [
    ...(siren ? [{ siren }] : []),
    ...(domain ? [{ website: { contains: domain, mode: "insensitive" as const } }] : []),
  ];
  if (conditions.length) {
    const rows = await prisma.company.findMany({ where: { OR: conditions }, select: { id: true, name: true, siren: true }, take: 3 });
    out.existing = rows.map((r) => ({ id: r.id, name: r.name, reason: siren && r.siren === siren ? "même SIREN" : "même site web" }));
  }
  return Response.json(out);
}

import { prisma } from "@/lib/prisma";
import { extJson, extOptions, normalizeLinkedinCompany, normalizeLinkedinProfile, userFromExtensionRequest } from "@/lib/extensionAuth";
import { pipelineStatusLabels } from "@/lib/labels";
import { matchCompanies } from "@/lib/companyMatch";

export const dynamic = "force-dynamic";

export const OPTIONS = extOptions;

/**
 * Avant d'ajouter un profil : est-il déjà dans le CRM ? Et quelles entreprises du CRM correspondent à son entreprise actuelle
 * (même page LinkedIn d'abord, puis nom proche) ?
 */
export async function GET(request: Request) {
  const user = await userFromExtensionRequest(request);
  if (!user) return extJson({ ok: false, error: "Clé invalide ou révoquée" }, 401);
  const sp = new URL(request.url).searchParams;
  const profile = normalizeLinkedinProfile(sp.get("profile"));
  const companyUrl = normalizeLinkedinCompany(sp.get("companyUrl"));
  const companyName = (sp.get("company") ?? "").trim();

  const slug = profile?.split("/in/")[1];
  const existing = slug
    ? await prisma.contact.findFirst({
        where: { linkedin: { contains: `/in/${slug}`, mode: "insensitive" } },
        select: { id: true, name: true, role: true, company: { select: { id: true, name: true } } },
      })
    : null;

  // Rapprochement tolérant (accents, forme juridique, mots en plus, page LinkedIn, site) : voir lib/companyMatch.
  const found = await matchCompanies({ name: companyName, linkedinUrl: companyUrl ?? sp.get("companyUrl"), limit: 6 });
  const ranked = found.map((m, i) => ({
    id: m.id,
    name: m.name,
    city: m.city,
    status: pipelineStatusLabels[m.status as keyof typeof pipelineStatusLabels] ?? m.status,
    contacts: m.contacts,
    sameLinkedin: m.sameLinkedin,
    sameName: m.score >= 95,
    // Proposée d'office : la meilleure, si la correspondance est nette.
    best: i === 0 && m.score >= 75,
    score: m.score,
  }));

  return extJson({ ok: true, existing: existing ? { id: existing.id, name: existing.name, role: existing.role, companyId: existing.company.id, companyName: existing.company.name } : null, matches: ranked });
}

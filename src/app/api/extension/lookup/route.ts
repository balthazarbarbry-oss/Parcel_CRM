import { prisma } from "@/lib/prisma";
import { extJson, extOptions, normalizeLinkedinCompany, normalizeLinkedinProfile, userFromExtensionRequest } from "@/lib/extensionAuth";
import { pipelineStatusLabels } from "@/lib/labels";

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

  const companySlug = companyUrl?.split("/company/")[1];
  const firstWord = companyName.split(/\s+/).find((w) => w.length >= 3) ?? companyName;
  const matches = await prisma.company.findMany({
    where: {
      OR: [
        ...(companySlug ? [{ linkedin: { contains: `/company/${companySlug}`, mode: "insensitive" as const } }] : []),
        ...(companyName.length >= 2 ? [{ name: { contains: companyName, mode: "insensitive" as const } }, { name: { contains: firstWord, mode: "insensitive" as const } }] : []),
      ],
    },
    orderBy: [{ score: { sort: "desc", nulls: "last" } }, { name: "asc" }],
    take: 8,
    select: { id: true, name: true, city: true, status: true, linkedin: true, _count: { select: { contacts: true } } },
  });
  const ranked = matches
    .map((c) => ({
      id: c.id,
      name: c.name,
      city: c.city,
      status: pipelineStatusLabels[c.status],
      contacts: c._count.contacts,
      sameLinkedin: !!companySlug && (c.linkedin ?? "").toLowerCase().includes(`/company/${companySlug}`),
      sameName: c.name.trim().toLowerCase() === companyName.toLowerCase(),
    }))
    .sort((a, b) => Number(b.sameLinkedin) - Number(a.sameLinkedin) || Number(b.sameName) - Number(a.sameName));

  return extJson({ ok: true, existing: existing ? { id: existing.id, name: existing.name, role: existing.role, companyId: existing.company.id, companyName: existing.company.name } : null, matches: ranked });
}

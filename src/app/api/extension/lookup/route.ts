import { prisma } from "@/lib/prisma";
import { extJson, extOptions, normalizeLinkedinCompany, normalizeLinkedinProfile, userFromExtensionRequest } from "@/lib/extensionAuth";
import { pipelineStatusLabels } from "@/lib/labels";
import { matchCompanies, normalizeCompany } from "@/lib/companyMatch";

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

  // Déjà dans les relations proches de la personne connectée ?
  const relation = slug ? await prisma.relation.findFirst({ where: { ownerId: user.id, linkedin: { contains: `/in/${slug}`, mode: "insensitive" } }, select: { id: true } }) : null;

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

  // Profil déjà dans le CRM : a-t-il changé d'entreprise ou de poste depuis ?
  let jobChange = false;
  let roleChange = false;
  if (existing && companyName) {
    const same = (a: string, b: string) => {
      const x = normalizeCompany(a).replace(/\s+/g, "");
      const y = normalizeCompany(b).replace(/\s+/g, "");
      return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))));
    };
    jobChange = !same(companyName, existing.company.name) && !(ranked[0] && ranked[0].id === existing.company.id && ranked[0].score >= 75);
  }
  const role = (sp.get("role") ?? "").trim();
  if (existing && !jobChange && role) {
    const n = (s: string | null) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
    roleChange = n(role) !== n(existing.role) && !n(existing.role).includes("a quitté");
  }

  return extJson({
    ok: true,
    existing: existing ? { id: existing.id, name: existing.name, role: existing.role, companyId: existing.company.id, companyName: existing.company.name, jobChange, roleChange } : null,
    relation,
    matches: ranked.filter((m) => !existing || m.id !== existing.company.id),
  });
}

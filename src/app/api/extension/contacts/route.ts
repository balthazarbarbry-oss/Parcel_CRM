import { revalidatePath } from "next/cache";
import { fireRules } from "@/lib/rules";
import { prisma } from "@/lib/prisma";
import { sweepDead } from "@/lib/deadContacts";
import { DECIDER_RE, extJson, extOptions, normalizeLinkedinCompany, normalizeLinkedinProfile, userFromExtensionRequest } from "@/lib/extensionAuth";

export const dynamic = "force-dynamic";

export const OPTIONS = extOptions;

const MAX = 50;
type Person = { profile?: string; name?: string; role?: string; isDecisionMaker?: boolean };

/**
 * Import groupé depuis l'onglet « Personnes » d'une page entreprise LinkedIn : les profils cochés sont ajoutés à l'entreprise du CRM choisie
 * (ou à une nouvelle, non classée). Les profils déjà dans le CRM ne sont jamais recréés ; ils sont signalés avec leur entreprise.
 */
export async function POST(request: Request) {
  const user = await userFromExtensionRequest(request);
  if (!user) return extJson({ ok: false, error: "Clé invalide ou révoquée" }, 401);
  const body = (await request.json().catch(() => null)) as { companyId?: string; newCompany?: { name?: string; linkedin?: string }; people?: Person[] } | null;
  const people = (body?.people ?? [])
    .map((p) => ({ profile: normalizeLinkedinProfile(p.profile), name: String(p.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120), role: String(p.role ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || null, dm: p.isDecisionMaker === true }))
    .filter((p): p is { profile: string; name: string; role: string | null; dm: boolean } => !!p.profile && !!p.name && !/^(membre linkedin|linkedin member)$/i.test(p.name));
  const unique = [...new Map(people.map((p) => [p.profile, p])).values()].slice(0, MAX);
  if (!unique.length) return extJson({ ok: false, error: "Aucun profil à importer" }, 400);

  let companyId = body?.companyId ? String(body.companyId) : null;
  let created = false;
  if (companyId) {
    if (!(await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }))) return extJson({ ok: false, error: "Entreprise introuvable dans le CRM" }, 404);
  } else {
    const name = String(body?.newCompany?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!name) return extJson({ ok: false, error: "Choisis une entreprise du CRM ou donne le nom de la nouvelle" }, 400);
    const c = await prisma.company.create({
      data: { name, linkedin: normalizeLinkedinCompany(body?.newCompany?.linkedin), status: "TO_CONTACT", source: "LINKEDIN", assignedToId: user.id, notes: "Ajoutée depuis LinkedIn (extension, import des décideurs) : à classer dans Tri." },
    });
    await prisma.statusChange.create({ data: { companyId: c.id, status: "TO_CONTACT", userId: user.id } });
    fireRules({ trigger: "COMPANY_CREATED", companyId: c.id, actorId: user.id });
    companyId = c.id;
    created = true;
  }

  const already = await prisma.contact.findMany({
    where: { OR: unique.map((p) => ({ linkedin: { contains: `/in/${p.profile.split("/in/")[1]}`, mode: "insensitive" as const } })) },
    select: { linkedin: true, name: true, company: { select: { name: true } } },
  });
  const known = (p: { profile: string }) => already.find((a) => (a.linkedin ?? "").toLowerCase().includes(`/in/${p.profile.split("/in/")[1]}`));
  let hasContacts = (await prisma.contact.count({ where: { companyId } })) > 0;
  const added: string[] = [];
  const skipped: { name: string; companyName: string }[] = [];
  for (const p of unique) {
    const dup = known(p);
    if (dup) {
      skipped.push({ name: dup.name, companyName: dup.company.name });
      continue;
    }
    await prisma.contact.create({
      data: { companyId, name: p.name, role: p.role, linkedin: p.profile, isDecisionMaker: p.dm || DECIDER_RE.test(p.role ?? ""), isPrimary: !hasContacts },
    });
    hasContacts = true;
    added.push(p.name);
  }
  if (added.length) {
    await prisma.interaction.create({
      data: { companyId, type: "NOTE", authorName: user.displayName, authorId: user.id, content: `${added.length} contact(s) importé(s) depuis LinkedIn : ${added.join(", ")}` },
    });
  }
  // Adresse invalide ou LinkedIn introuvable déjà qualifiés : le contact importé est arrêté tout de suite pour ce canal.
  await sweepDead({ since: new Date(Date.now() - 5 * 60_000) }).catch(() => {});
  revalidatePath("/companies");
  revalidatePath(`/companies/${companyId}`);
  return extJson({ ok: true, created, companyId, added: added.length, skipped, url: `${new URL(request.url).origin}/companies/${companyId}` });
}

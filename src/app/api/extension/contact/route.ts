import { revalidatePath } from "next/cache";
import { fireRules } from "@/lib/rules";
import { prisma } from "@/lib/prisma";
import { sweepDead } from "@/lib/deadContacts";
import { cleanEmail, cleanPhone } from "@/lib/contactInput";
import { extJson, extOptions, normalizeLinkedinCompany, normalizeLinkedinProfile, userFromExtensionRequest } from "@/lib/extensionAuth";

export const dynamic = "force-dynamic";

export const OPTIONS = extOptions;

type Body = {
  profile?: string;
  name?: string;
  role?: string;
  email?: string;
  phone?: string;
  isDecisionMaker?: boolean;
  /** Entreprise du CRM choisie dans l'extension… */
  companyId?: string;
  /** …ou entreprise à créer (non classée : elle passe d'abord par Tri). */
  newCompany?: { name?: string; linkedin?: string; website?: string };
};

/**
 * Ajoute au CRM le profil LinkedIn ouvert (un clic = un profil : l'extension ne lit que la page affichée).
 * Le contact est rattaché à une entreprise existante, ou à une nouvelle fiche (non classée, à trier). Un profil déjà présent n'est pas recréé.
 */
export async function POST(request: Request) {
  const user = await userFromExtensionRequest(request);
  if (!user) return extJson({ ok: false, error: "Clé invalide ou révoquée" }, 401);
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return extJson({ ok: false, error: "Requête illisible" }, 400);
  }
  const origin = new URL(request.url).origin;
  const profile = normalizeLinkedinProfile(body.profile);
  const name = String(body.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!profile) return extJson({ ok: false, error: "Ouvre un profil LinkedIn (linkedin.com/in/…)" }, 400);
  if (!name) return extJson({ ok: false, error: "Nom du contact manquant" }, 400);

  const slug = profile.split("/in/")[1];
  const already = await prisma.contact.findFirst({
    where: { linkedin: { contains: `/in/${slug}`, mode: "insensitive" } },
    select: { id: true, companyId: true, company: { select: { name: true } } },
  });
  if (already) {
    return extJson({ ok: false, duplicate: true, error: `Déjà dans le CRM (${already.company.name})`, companyId: already.companyId, url: `${origin}/companies/${already.companyId}` }, 409);
  }

  let companyId = body.companyId ? String(body.companyId) : null;
  let created = false;
  if (companyId) {
    const exists = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
    if (!exists) return extJson({ ok: false, error: "Entreprise introuvable dans le CRM" }, 404);
  } else {
    const companyName = String(body.newCompany?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!companyName) return extJson({ ok: false, error: "Choisis une entreprise du CRM ou donne le nom de la nouvelle" }, 400);
    const website = String(body.newCompany?.website ?? "").trim();
    const company = await prisma.company.create({
      data: {
        name: companyName,
        linkedin: normalizeLinkedinCompany(body.newCompany?.linkedin),
        website: /^https?:\/\//i.test(website) ? website : null,
        status: "TO_CONTACT",
        source: "LINKEDIN",
        assignedToId: user.id,
        notes: "Ajoutée depuis LinkedIn (extension) : à classer dans Tri.",
      },
    });
    await prisma.statusChange.create({ data: { companyId: company.id, status: "TO_CONTACT", userId: user.id } });
    fireRules({ trigger: "COMPANY_CREATED", companyId: company.id, actorId: user.id });
    companyId = company.id;
    created = true;
  }

  const hasContacts = (await prisma.contact.count({ where: { companyId } })) > 0;
  const role = String(body.role ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || null;
  const contact = await prisma.contact.create({
    data: {
      companyId,
      name,
      role,
      linkedin: profile,
      email: cleanEmail(body.email),
      phone: cleanPhone(body.phone),
      isDecisionMaker: body.isDecisionMaker === true,
      isPrimary: !hasContacts,
    },
  });
  await prisma.interaction.create({
    data: {
      companyId,
      contactId: contact.id,
      type: "NOTE",
      content: `Contact ajouté depuis LinkedIn : ${name}${role ? ` (${role})` : ""}`,
      authorName: user.displayName, authorId: user.id,
    },
  });
  // Adresse invalide ou LinkedIn introuvable déjà qualifiés : le contact importé est arrêté tout de suite pour ce canal.
  await sweepDead({ since: new Date(Date.now() - 5 * 60_000) }).catch(() => {});
  revalidatePath("/companies");
  revalidatePath(`/companies/${companyId}`);
  return extJson({ ok: true, created, companyId, contactId: contact.id, url: `${origin}/companies/${companyId}` });
}

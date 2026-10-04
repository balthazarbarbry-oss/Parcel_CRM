import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { DECIDER_RE, extJson, extOptions, userFromExtensionRequest } from "@/lib/extensionAuth";

export const dynamic = "force-dynamic";

export const OPTIONS = extOptions;

/** Nouveau poste dans la même entreprise (vu sur LinkedIn) : le poste est mis à jour, le contact devient décideur si son titre le dit. */
export async function POST(request: Request) {
  const user = await userFromExtensionRequest(request);
  if (!user) return extJson({ ok: false, error: "Clé invalide ou révoquée" }, 401);
  const body = (await request.json().catch(() => null)) as { contactId?: string; role?: string } | null;
  const role = String(body?.role ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
  if (!body?.contactId || !role) return extJson({ ok: false, error: "Contact ou poste manquant" }, 400);
  const contact = await prisma.contact.findUnique({ where: { id: body.contactId }, select: { id: true, name: true, role: true, companyId: true, isDecisionMaker: true } });
  if (!contact) return extJson({ ok: false, error: "Contact introuvable" }, 404);
  const decider = contact.isDecisionMaker || DECIDER_RE.test(role);
  await prisma.contact.update({ where: { id: contact.id }, data: { role, isDecisionMaker: decider } });
  await prisma.interaction.create({
    data: { companyId: contact.companyId, contactId: contact.id, type: "NOTE", subject: "Changement de poste", authorName: user.displayName, authorId: user.id, content: `🔄 ${contact.name} : ${contact.role ? `« ${contact.role} » → ` : ""}« ${role} » (vu sur LinkedIn)` },
  });
  revalidatePath(`/companies/${contact.companyId}`);
  return extJson({ ok: true, decider, url: `${new URL(request.url).origin}/companies/${contact.companyId}` });
}

import type { PipelineStatus } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { fireRules } from "@/lib/rules";

/** Change le statut d'une entreprise (historique signé par la personne, vide si automatique) et déclenche les automatisations. */
export async function setStatus(companyId: string, status: PipelineStatus): Promise<string | null> {
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) throw new Error("Entreprise introuvable");
  if (company.status === status) return null;
  await prisma.company.update({
    where: { id: companyId },
    data: { status, firstContactDate: status !== "TO_CONTACT" && !company.firstContactDate ? new Date() : undefined },
  });
  const me = await currentUser();
  const change = await prisma.statusChange.create({ data: { companyId, status, userId: me?.uid ?? null } });
  fireRules({ trigger: "STATUS_CHANGED", value: status, companyId, actorId: me?.uid ?? null });
  return change.id;
}

import { createMailDraft } from "@/lib/mailDraft";
import { currentUser } from "@/lib/currentUser";

export const dynamic = "force-dynamic";

/** Crée un brouillon Gmail pré-rempli pour une entreprise (rien n'est envoyé). */
export async function POST(request: Request) {
  if (!(await currentUser())) return Response.json({ ok: false, error: "Non connecté" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { companyId?: string; contactId?: string | null; templateId?: string | null; reply?: boolean } | null;
  if (!body?.companyId) return Response.json({ ok: false, error: "Entreprise manquante" }, { status: 400 });
  return Response.json(await createMailDraft({ companyId: body.companyId, contactId: body.contactId, templateId: body.templateId, reply: body.reply === true }));
}

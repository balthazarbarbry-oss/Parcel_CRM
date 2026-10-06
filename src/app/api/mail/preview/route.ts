import { previewMail } from "@/lib/mailDraft";
import { currentUser } from "@/lib/currentUser";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Mail tel qu'il partira (modèle rempli, fil de discussion d'une relance), à relire avant l'envoi ou le brouillon. */
export async function POST(request: Request) {
  if (!(await currentUser())) return Response.json({ ok: false, error: "Non connecté" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { companyId?: string; contactId?: string | null; templateId?: string | null; reply?: boolean; thread?: boolean } | null;
  if (!body?.companyId) return Response.json({ ok: false, error: "Entreprise manquante" }, { status: 400 });
  return Response.json(
    await previewMail({ companyId: body.companyId, contactId: body.contactId, templateId: body.templateId, reply: body.reply === true, thread: typeof body.thread === "boolean" ? body.thread : undefined })
  );
}

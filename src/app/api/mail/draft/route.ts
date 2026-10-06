import { createMailDraft } from "@/lib/mailDraft";
import { currentUser } from "@/lib/currentUser";

export const dynamic = "force-dynamic";
// La première lecture de la boîte (quelques jours de mails) peut prendre quelques secondes.
export const maxDuration = 60;

/** Crée un brouillon Gmail pré-rempli pour une entreprise (rien n'est envoyé). */
export async function POST(request: Request) {
  if (!(await currentUser())) return Response.json({ ok: false, error: "Non connecté" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as {
    companyId?: string;
    contactId?: string | null;
    templateId?: string | null;
    reply?: boolean;
    thread?: boolean;
    custom?: { subject?: unknown; body?: unknown } | null;
    attachIds?: unknown;
  } | null;
  if (!body?.companyId) return Response.json({ ok: false, error: "Entreprise manquante" }, { status: 400 });
  return Response.json(await createMailDraft({ companyId: body.companyId, contactId: body.contactId, templateId: body.templateId, reply: body.reply === true, thread: typeof body.thread === "boolean" ? body.thread : undefined, custom: body.custom && typeof body.custom.subject === "string" && typeof body.custom.body === "string" ? { subject: body.custom.subject, body: body.custom.body } : null, attachIds: Array.isArray(body.attachIds) ? body.attachIds.map(String).slice(0, 20) : undefined }));
}

import { currentUser } from "@/lib/currentUser";
import { AiNotConfiguredError } from "@/lib/ai";
import { draftWithAi } from "@/lib/aiMail";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Rédaction assistée : propose l'objet et le texte d'un mail (premier contact ou relance) à relire avant de créer le brouillon Gmail. */
export async function POST(request: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ ok: false, error: "Non connecté" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { companyId?: string; contactId?: string | null; instructions?: string | null } | null;
  if (!body?.companyId) return Response.json({ ok: false, error: "Entreprise manquante" }, { status: 400 });
  try {
    const mail = await draftWithAi({ companyId: body.companyId, contactId: body.contactId, instructions: body.instructions, me });
    return Response.json({ ok: true, ...mail });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "Rédaction impossible", setup: e instanceof AiNotConfiguredError });
  }
}

import { currentUser } from "@/lib/currentUser";
import { completeDocumentUpload, prepareDocumentUpload } from "@/lib/mailAssets";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Document lourd (jusqu'à 20 Mo) en deux étapes, sans passer le fichier par le serveur :
 * { step: "start", filename, size } → adresse signée où le navigateur dépose le fichier (ou mode « direct » sans stockage) ;
 * { step: "done", path, filename } → vérification du fichier déposé, puis ajout aux documents.
 */
export async function POST(request: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ ok: false, error: "Non connecté" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { step?: string; filename?: string; size?: number; path?: string } | null;
  try {
    if (body?.step === "start") return Response.json({ ok: true, ...(await prepareDocumentUpload(me.uid, String(body.filename ?? ""), Number(body.size))) });
    if (body?.step === "done") return Response.json({ ok: true, ...(await completeDocumentUpload(me.uid, String(body.path ?? ""), String(body.filename ?? ""))) });
    return Response.json({ ok: false, error: "Étape inconnue" }, { status: 400 });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "Envoi du document impossible" }, { status: 400 });
  }
}

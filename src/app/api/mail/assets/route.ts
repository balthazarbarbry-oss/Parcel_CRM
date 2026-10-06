import { currentUser } from "@/lib/currentUser";
import { DOC_LIMIT_DIRECT, PDF, SIGNATURE_IMAGE, SIGNATURE_IMAGE_LIMIT, imageType, storeSignatureImage, storeSmallDocument } from "@/lib/mailAssets";

export const dynamic = "force-dynamic";

/**
 * Envoi d'un fichier par le serveur : image de la signature (PNG, JPEG ou GIF, 1 Mo max), ou petit document quand le stockage privé
 * n'est pas configuré (3 Mo max). Les documents lourds passent par /api/mail/assets/upload (dépôt direct dans le stockage).
 */
export async function POST(request: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ ok: false, error: "Non connecté" }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const kind = String(form?.get("kind") ?? "");
  const file = form?.get("file");
  if ((kind !== SIGNATURE_IMAGE && kind !== PDF) || !(file instanceof File)) return Response.json({ ok: false, error: "Fichier manquant" }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const limit = kind === SIGNATURE_IMAGE ? SIGNATURE_IMAGE_LIMIT : DOC_LIMIT_DIRECT;
  if (bytes.byteLength > limit) return Response.json({ ok: false, error: `Fichier trop lourd : ${limit / 1_000_000} Mo au plus` }, { status: 400 });
  try {
    if (kind === SIGNATURE_IMAGE) {
      const type = imageType(Buffer.from(bytes.slice(0, 8)));
      if (!type) return Response.json({ ok: false, error: "Image PNG, JPEG ou GIF seulement" }, { status: 400 });
      return Response.json({ ok: true, ...(await storeSignatureImage(me.uid, { name: file.name, type, bytes })) });
    }
    return Response.json({ ok: true, ...(await storeSmallDocument(me.uid, { name: file.name, bytes })) });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "Fichier refusé" }, { status: 400 });
  }
}

import { currentUser } from "@/lib/currentUser";
import { LIMITS, PDF, SIGNATURE_IMAGE, SIGNATURE_IMAGE_TYPES, storeAsset } from "@/lib/mailAssets";

export const dynamic = "force-dynamic";

/** Ajoute l'image de la signature (PNG, JPEG ou GIF, 1 Mo max) ou le PDF à joindre aux mails (3 Mo max) : remplace le précédent. */
export async function POST(request: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ ok: false, error: "Non connecté" }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const kind = String(form?.get("kind") ?? "");
  const file = form?.get("file");
  if ((kind !== SIGNATURE_IMAGE && kind !== PDF) || !(file instanceof File)) return Response.json({ ok: false, error: "Fichier manquant" }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const limit = LIMITS[kind];
  if (bytes.byteLength > limit) return Response.json({ ok: false, error: `Fichier trop lourd : ${Math.round(limit / 1_000_000)} Mo au plus` }, { status: 400 });
  const head = Buffer.from(bytes.slice(0, 8));
  // Le type annoncé par le navigateur est vérifié sur le contenu du fichier.
  const type =
    kind === PDF
      ? head.subarray(0, 5).toString("latin1") === "%PDF-" ? "application/pdf" : null
      : head[0] === 0x89 && head.subarray(1, 4).toString("latin1") === "PNG" ? "image/png"
        : head[0] === 0xff && head[1] === 0xd8 ? "image/jpeg"
          : head.subarray(0, 3).toString("latin1") === "GIF" ? "image/gif"
            : null;
  if (!type || (kind === SIGNATURE_IMAGE && !SIGNATURE_IMAGE_TYPES.includes(type))) {
    return Response.json({ ok: false, error: kind === PDF ? "Ce fichier n'est pas un PDF" : "Image PNG, JPEG ou GIF seulement" }, { status: 400 });
  }
  const asset = await storeAsset(me.uid, kind, { name: file.name, type, bytes });
  return Response.json({ ok: true, ...asset });
}

import { currentUser } from "@/lib/currentUser";
import { prisma } from "@/lib/prisma";
import { assetBytesById } from "@/lib/mailAssets";
import { signedDownloadUrl } from "@/lib/mailStorage";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Image de signature ou document (aperçu dans le CRM), pour son propriétaire. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return new Response("Non connecté", { status: 401 });
  const { id } = await params;
  const asset = await prisma.mailAsset.findUnique({ where: { id }, select: { id: true, userId: true, storagePath: true, mime: true, filename: true } });
  if (!asset || asset.userId !== me.uid) return new Response("Introuvable", { status: 404 });
  // Document dans le stockage : ouvert directement depuis là (un serveur Vercel ne renvoie pas plus de 4,5 Mo).
  if (asset.storagePath) {
    const url = await signedDownloadUrl(asset.storagePath).catch(() => null);
    return url ? Response.redirect(url, 302) : new Response("Fichier indisponible", { status: 404 });
  }
  const bytes = await assetBytesById(asset.id).catch(() => null);
  if (!bytes) return new Response("Fichier indisponible", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": asset.mime,
      "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(asset.filename)}`,
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}

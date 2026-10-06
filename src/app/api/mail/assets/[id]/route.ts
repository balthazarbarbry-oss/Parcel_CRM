import { currentUser } from "@/lib/currentUser";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Image de signature ou PDF (aperçu dans le CRM), pour son propriétaire. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return new Response("Non connecté", { status: 401 });
  const { id } = await params;
  const asset = await prisma.mailAsset.findUnique({ where: { id } });
  if (!asset || asset.userId !== me.uid) return new Response("Introuvable", { status: 404 });
  return new Response(new Uint8Array(asset.data), {
    headers: {
      "content-type": asset.mime,
      "content-disposition": `inline; filename="${encodeURIComponent(asset.filename)}"`,
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}

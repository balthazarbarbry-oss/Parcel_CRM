import { recordOpen } from "@/lib/mailTracking";

export const dynamic = "force-dynamic";

// Image transparente de 1 × 1 px (GIF).
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Image invisible des mails suivis : son chargement signale une ouverture. Toujours la même réponse, qu'elle soit comptée ou non. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  try {
    await recordOpen(token.replace(/\.gif$/i, ""));
  } catch (e) {
    console.error("Suivi d'ouverture", e);
  }
  return new Response(GIF, {
    headers: { "content-type": "image/gif", "cache-control": "no-store, no-cache, must-revalidate, max-age=0", pragma: "no-cache" },
  });
}

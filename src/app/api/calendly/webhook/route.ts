import { prisma } from "@/lib/prisma";
import { CALENDLY_SIGNING_KEY, handleCalendlyEvent, validSignature, type CalendlyEvent } from "@/lib/calendly";

export const dynamic = "force-dynamic";

/** Réservations et annulations Calendly (webhook signé, voir lib/calendly) : la démo se crée ou s'annule toute seule. */
export async function POST(request: Request) {
  const key = (await prisma.setting.findUnique({ where: { key: CALENDLY_SIGNING_KEY } }))?.value;
  if (!key) return Response.json({ ok: false, error: "Calendly n'est pas branché" }, { status: 404 });
  const raw = await request.text();
  if (!validSignature(raw, request.headers.get("calendly-webhook-signature"), key)) return Response.json({ ok: false, error: "Signature invalide" }, { status: 401 });
  let body: CalendlyEvent;
  try {
    body = JSON.parse(raw) as CalendlyEvent;
  } catch {
    return Response.json({ ok: false, error: "Contenu illisible" }, { status: 400 });
  }
  try {
    const result = await handleCalendlyEvent(body);
    return Response.json(result, { status: result.ok ? 200 : 422 });
  } catch (e) {
    console.error("Webhook Calendly", e);
    return Response.json({ ok: false, error: "Erreur interne" }, { status: 500 });
  }
}

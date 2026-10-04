import { alertAdmins } from "@/lib/alerts";

/**
 * Tâches planifiées (/api/cron/*, déclarées dans vercel.json) : hors connexion, elles n'acceptent que Vercel Cron, qui envoie
 * « Authorization: Bearer CRON_SECRET ». Sans CRON_SECRET, elles refusent tout : jamais de route ouverte à n'importe qui.
 */
export async function runCron(request: Request, name: string, job: () => Promise<unknown>) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET manquant : tâches planifiées désactivées" }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Non autorisé" }, { status: 401 });
  try {
    return Response.json({ ok: true, result: (await job()) ?? null });
  } catch (e) {
    await alertAdmins(`Tâche planifiée « ${name} » en échec`, e instanceof Error ? (e.stack ?? e.message) : String(e));
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

import { currentUser } from "@/lib/currentUser";
import { enrichPending, pendingCount } from "@/lib/enrich";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Complète les fiches importées (SIREN, annuaire, site) pendant ~45 s, 12 à la fois, puis dit combien il en reste : le bandeau de la liste
 * des entreprises rappelle cette adresse tant qu'il en reste (et la tâche de nuit fait le reste si la page est fermée).
 */
export async function POST() {
  if (!(await currentUser())) return Response.json({ ok: false }, { status: 401 });
  const done = await enrichPending({ batch: 12, untilMs: Date.now() + 45_000 });
  return Response.json({ ok: true, done: Object.keys(done).length, remaining: await pendingCount() });
}

export async function GET() {
  if (!(await currentUser())) return Response.json({ ok: false }, { status: 401 });
  return Response.json({ ok: true, remaining: await pendingCount() });
}

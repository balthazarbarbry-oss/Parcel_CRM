import { currentUser } from "@/lib/currentUser";
import { completeToContact, enrichPending, pendingCount, searchRevenuePending } from "@/lib/enrich";

export const dynamic = "force-dynamic";
// Marge au-delà des ~45 s : une recherche approfondie commencée juste avant (site lu jusqu'à 25 s) a le temps de finir.
export const maxDuration = 120;

/**
 * Complète les fiches importées (SIREN, annuaire, site) pendant ~45 s, 12 à la fois, puis les mentions légales des fiches « À contacter », puis le CA des
 * fiches sans CA, et dit combien il en reste : le bandeau (liste des entreprises, Tri) rappelle cette adresse tant qu'il en reste (la nuit, la tâche planifiée fait le reste).
 */
export async function POST() {
  if (!(await currentUser())) return Response.json({ ok: false }, { status: 401 });
  const until = Date.now() + 45_000;
  const enriched = Object.keys(await enrichPending({ batch: 12, untilMs: until })).length;
  const done = enriched || (await completeToContact({ untilMs: until })) || (await searchRevenuePending({ untilMs: until }));
  return Response.json({ ok: true, done, remaining: await pendingCount() });
}

export async function GET() {
  if (!(await currentUser())) return Response.json({ ok: false }, { status: 401 });
  return Response.json({ ok: true, remaining: await pendingCount() });
}

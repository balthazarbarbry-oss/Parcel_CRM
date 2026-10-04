import { after } from "next/server";
import { syncMailbox } from "@/app/actions";
import { enrichPending } from "@/lib/enrich";
import { currentUser } from "@/lib/currentUser";

export const dynamic = "force-dynamic";
// La première lecture de la boîte (quelques jours de mails) peut prendre quelques secondes.
export const maxDuration = 30;

/** Lit la boîte Gmail de l'utilisateur connecté (réponses, mails envoyés, mails rejetés) et met le CRM à jour. */
export async function POST(request: Request) {
  if (!(await currentUser())) return Response.json({ status: "off" }, { status: 401 });
  // Plan Hobby de Vercel : pas de tâche planifiée plus d'une fois par jour. Tant qu'un onglet est ouvert, cet appel (toutes les
  // quelques minutes) enrichit aussi les nouvelles fiches ; la tâche quotidienne rattrape le reste.
  after(enrichPending);
  const body = (await request.json().catch(() => null)) as { force?: boolean } | null;
  return Response.json(await syncMailbox({ force: body?.force === true }));
}

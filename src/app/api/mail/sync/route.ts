import { syncMailbox } from "@/app/actions";
import { currentUser } from "@/lib/currentUser";

export const dynamic = "force-dynamic";
// La première lecture de la boîte (quelques jours de mails) peut prendre quelques secondes.
export const maxDuration = 30;

/** Lit la boîte Gmail de l'utilisateur connecté (réponses, mails envoyés, mails rejetés) et met le CRM à jour. */
export async function POST(request: Request) {
  if (!(await currentUser())) return Response.json({ status: "off" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { force?: boolean } | null;
  return Response.json(await syncMailbox({ force: body?.force === true }));
}

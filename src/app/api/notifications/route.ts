import { currentUser } from "@/lib/currentUser";
import { buildNotifications } from "@/lib/notifications";

export const dynamic = "force-dynamic";

/** Notifications de la personne connectée (cloche de la barre du haut, alertes à l'écran et du navigateur). */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json([], { status: 401 });
  return Response.json(await buildNotifications(user));
}

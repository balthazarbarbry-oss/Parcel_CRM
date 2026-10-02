import { currentUser } from "@/lib/currentUser";
import { unreadMessages } from "@/lib/messages";

export const dynamic = "force-dynamic";

/** Messages non lus de la personne connectée (pastille de la barre du haut). */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ total: 0, latest: [] }, { status: 401 });
  const { total } = await unreadMessages(user.uid, 0);
  return Response.json({ total });
}

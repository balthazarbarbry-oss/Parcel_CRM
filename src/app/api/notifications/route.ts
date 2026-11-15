import { currentUser } from "@/lib/currentUser";
import { buildNotifications } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/**
 * Notifications de la personne connectée (cloche de la barre du haut, alertes à l'écran et du navigateur). « fresh » : jamais encore
 * apparue pour elle. Retenu en base (une seule écriture atomique) : un seul onglet, un seul appareil la fait surgir, une seule fois.
 */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json([], { status: 401 });
  const notices = await buildNotifications(user);
  const ids = notices.map((n) => n.id);
  const fresh = new Set(
    ids.length
      ? (
          await prisma.$queryRaw<{ noticeId: string }[]>`
            INSERT INTO "SeenNotice" ("userId", "noticeId") SELECT ${user.uid}, unnest(${ids}::text[])
            ON CONFLICT DO NOTHING RETURNING "noticeId"`
        ).map((r) => r.noticeId)
      : []
  );
  return Response.json(notices.map((n) => ({ ...n, fresh: fresh.has(n.id) })));
}

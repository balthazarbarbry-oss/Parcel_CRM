import { currentUser } from "@/lib/currentUser";
import { isMember, listConversations, listMessages, markRead } from "@/lib/messages";

export const dynamic = "force-dynamic";

/**
 * Messagerie : la liste des conversations (avec non lus), et les messages d'une conversation (`conv`), seulement les nouveaux avec `after`.
 * Ouvrir une conversation la marque comme lue (`read=1`).
 */
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Non connecté" }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const conv = sp.get("conv");
  const after = sp.get("after") ?? undefined;
  if (conv && !isMember(conv, user.uid)) return Response.json({ error: "Conversation inaccessible" }, { status: 403 });
  const messages = conv ? await listMessages(conv, user.uid, { after: after && /^\d{13}$/.test(after) ? after : undefined }) : [];
  if (conv && sp.get("read") === "1") await markRead(user.uid, conv);
  return Response.json({ me: user.uid, conversations: await listConversations(user.uid), messages });
}

import { redirect } from "next/navigation";
import { currentUser } from "@/lib/currentUser";
import { TEAM, isMember, listConversations, listMessages, markRead } from "@/lib/messages";
import { prisma } from "@/lib/prisma";
import { MessagesApp } from "@/components/messages/MessagesApp";
import { PEOPLE_COLORS } from "@/components/agenda/agendaStyle";

export const metadata = { title: "Messages" };

export const dynamic = "force-dynamic";

/** Messagerie de l'équipe : le fil « Équipe » et une conversation privée avec chaque collègue. */
export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const conv = sp.c && isMember(sp.c, user.uid) ? sp.c : TEAM;
  const opened = !!sp.c;
  const [conversations, messages, users] = await Promise.all([
    listConversations(user.uid),
    listMessages(conv, user.uid),
    prisma.user.findMany({ select: { id: true, displayName: true }, orderBy: { createdAt: "asc" } }),
  ]);
  await markRead(user.uid, conv);
  const colors = Object.fromEntries(users.map((u, i) => [u.id, PEOPLE_COLORS[i % PEOPLE_COLORS.length]]));
  return (
    <MessagesApp
      me={{ id: user.uid, name: user.displayName }}
      initialConv={conv}
      startOnThread={opened}
      initialConversations={conversations.map((c) => (c.conv === conv ? { ...c, unread: 0 } : c))}
      initialMessages={messages}
      colors={colors}
    />
  );
}

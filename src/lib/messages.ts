import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";

/**
 * Messagerie entre collaborateurs : un fil « Équipe » (tout le monde) et une conversation privée par paire de personnes.
 * Tables Message (un message, éventuellement avec une fiche citée : entreprise ou tâche de l'agenda, affichée en carte cliquable)
 * et MessageRead (dernier message lu par personne et par conversation).
 */
export const TEAM = "team";
const MAX_TEXT = 4000;

export type MessageRef = { kind: "company" | "entry"; id: string; label: string; href: string; detail?: string | null };
/** `key` : identifiant du message ; `ts` : horodatage en millisecondes (sert de curseur au rafraîchissement). */
export type ChatMessage = { key: string; conv: string; from: string; fromName: string; text: string; at: string; ts: string; ref: MessageRef | null; mine: boolean };
export type Conversation = {
  conv: string;
  title: string;
  /** Interlocuteur d'une conversation privée (null pour l'Équipe). */
  peerId: string | null;
  last: { text: string; fromName: string; at: string } | null;
  unread: number;
};

export const dmConv = (a: string, b: string) => `dm:${[a, b].sort().join(":")}`;
const tsOf = (d: Date) => String(d.getTime()).padStart(13, "0");

/** La personne fait-elle partie de la conversation ? */
export function isMember(conv: string, uid: string) {
  if (conv === TEAM) return true;
  const m = conv.match(/^dm:([^:]+):([^:]+)$/);
  return !!m && (m[1] === uid || m[2] === uid);
}

type Row = { id: string; conv: string; fromId: string | null; text: string; ref: Prisma.JsonValue; createdAt: Date };

function toChat(row: Row, uid: string, names: Map<string, string>): ChatMessage {
  return {
    key: row.id,
    conv: row.conv,
    from: row.fromId ?? "",
    fromName: row.fromId ? (names.get(row.fromId) ?? "Ancien compte") : "Automatisation",
    text: row.text,
    at: row.createdAt.toISOString(),
    ts: tsOf(row.createdAt),
    ref: (row.ref as MessageRef | null) ?? null,
    mine: row.fromId === uid,
  };
}

async function userNames() {
  const users = await prisma.user.findMany({ select: { id: true, displayName: true }, orderBy: { createdAt: "asc" } });
  return { users, names: new Map(users.map((u) => [u.id, u.displayName])) };
}

/** Derniers messages d'une conversation (les plus anciens d'abord), ou seulement ceux postérieurs à `after`. */
export async function listMessages(conv: string, uid: string, opts: { after?: string; limit?: number } = {}): Promise<ChatMessage[]> {
  if (!isMember(conv, uid)) return [];
  const { names } = await userNames();
  const rows = await prisma.message.findMany({
    where: { conv, ...(opts.after ? { createdAt: { gt: new Date(Number(opts.after)) } } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(200, opts.limit ?? 120),
  });
  return rows.reverse().map((r) => toChat(r, uid, names));
}

export async function sendMessage(uid: string, conv: string, text: string, ref: MessageRef | null = null): Promise<ChatMessage> {
  if (!isMember(conv, uid)) throw new Error("Conversation inaccessible");
  if (conv !== TEAM) {
    const [, a, b] = conv.split(":");
    const found = await prisma.user.count({ where: { id: { in: [a, b] } } });
    if (found !== (a === b ? 1 : 2)) throw new Error("Destinataire introuvable");
  }
  const clean = text.replace(/\r\n/g, "\n").trim().slice(0, MAX_TEXT);
  if (!clean && !ref) throw new Error("Message vide");
  const row = await prisma.message.create({ data: { conv, fromId: uid, text: clean, ...(ref ? { ref } : {}) } });
  await markRead(uid, conv, tsOf(row.createdAt));
  const { names } = await userNames();
  return toChat(row, uid, names);
}

/** Supprimer un de ses propres messages. */
export async function deleteMessage(uid: string, key: string) {
  const row = await prisma.message.findUnique({ where: { id: key }, select: { fromId: true } });
  if (!row) return;
  if (row.fromId !== uid) throw new Error("On ne peut supprimer que ses propres messages");
  await prisma.message.delete({ where: { id: key } });
}

export async function markRead(uid: string, conv: string, ts?: string) {
  if (!isMember(conv, uid)) return;
  const at = ts ? new Date(Number(ts)) : (await prisma.message.findFirst({ where: { conv }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }))?.createdAt;
  if (!at) return;
  const current = await prisma.messageRead.findUnique({ where: { userId_conv: { userId: uid, conv } } });
  if (current && current.readAt >= at) return;
  await prisma.messageRead.upsert({ where: { userId_conv: { userId: uid, conv } }, create: { userId: uid, conv, readAt: at }, update: { readAt: at } });
}

/** Conversations de la personne (Équipe puis chaque collègue), avec le dernier message et le nombre de non lus. */
export async function listConversations(uid: string): Promise<Conversation[]> {
  const { users, names } = await userNames();
  const convs: { conv: string; title: string; peerId: string | null }[] = [
    { conv: TEAM, title: "Équipe", peerId: null },
    ...users.filter((u) => u.id !== uid).map((u) => ({ conv: dmConv(uid, u.id), title: u.displayName, peerId: u.id })),
  ];
  const reads = await prisma.messageRead.findMany({ where: { userId: uid, conv: { in: convs.map((c) => c.conv) } } });
  const readOf = new Map(reads.map((r) => [r.conv, r.readAt]));
  return Promise.all(
    convs.map(async (c) => {
      const [lastRow, unread] = await Promise.all([
        prisma.message.findFirst({ where: { conv: c.conv }, orderBy: { createdAt: "desc" } }),
        prisma.message.count({ where: { conv: c.conv, NOT: { fromId: uid }, createdAt: { gt: readOf.get(c.conv) ?? new Date(0) } } }),
      ]);
      const last = lastRow ? toChat(lastRow, uid, names) : null;
      return {
        ...c,
        last: last ? { text: last.text || (last.ref ? `📎 ${last.ref.label}` : ""), fromName: last.mine ? "Vous" : last.fromName, at: last.at } : null,
        unread,
      };
    })
  );
}

/** Messages qui citent une fiche entreprise, dans les conversations de la personne, les plus récents d'abord (fiche entreprise). */
export async function messagesAbout(companyId: string, uid: string, limit = 5): Promise<ChatMessage[]> {
  const { names } = await userNames();
  const rows = await prisma.message.findMany({
    where: { AND: [{ ref: { path: ["kind"], equals: "company" } }, { ref: { path: ["id"], equals: companyId } }] },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.filter((r) => isMember(r.conv, uid)).slice(0, limit).map((r) => toChat(r, uid, names));
}

/** Messages non lus des autres, les plus récents d'abord (pastille de la barre du haut et notifications). */
export async function unreadMessages(uid: string, limit = 5): Promise<{ total: number; latest: (ChatMessage & { convTitle: string })[] }> {
  const convs = await listConversations(uid);
  const total = convs.reduce((s, c) => s + c.unread, 0);
  if (!total || limit <= 0) return { total, latest: [] };
  const latest: (ChatMessage & { convTitle: string })[] = [];
  for (const c of convs.filter((x) => x.unread > 0)) {
    const msgs = await listMessages(c.conv, uid, { limit: Math.min(c.unread, limit) });
    latest.push(...msgs.filter((m) => !m.mine).map((m) => ({ ...m, convTitle: c.title })));
  }
  latest.sort((a, b) => b.ts.localeCompare(a.ts));
  return { total, latest: latest.slice(0, limit) };
}

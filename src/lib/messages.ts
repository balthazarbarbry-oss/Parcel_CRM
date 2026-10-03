import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Messagerie entre collaborateurs : un fil « Équipe » (tout le monde) et une conversation privée par paire de personnes.
 * Pas de table dédiée (pas de migration) : chaque message est une ligne de Setting dont la clé se trie dans l'ordre d'envoi :
 *   msg:<conversation>:<horodatage sur 13 chiffres>:<aléa>  →  { from, text, ref?, edited? }
 *   msgRead:<utilisateur>:<conversation>                     →  horodatage du dernier message lu
 * Un message peut citer une fiche (entreprise, tâche de l'agenda) : elle s'affiche en carte cliquable.
 */
export const TEAM = "team";
const MAX_TEXT = 4000;

export type MessageRef = { kind: "company" | "entry"; id: string; label: string; href: string; detail?: string | null };
export type ChatMessage = { key: string; conv: string; from: string; fromName: string; text: string; at: string; ts: string; ref: MessageRef | null; mine: boolean };
export type Conversation = {
  conv: string;
  title: string;
  /** Interlocuteur d'une conversation privée (null pour l'Équipe). */
  peerId: string | null;
  last: { text: string; fromName: string; at: string } | null;
  unread: number;
};

type Stored = { from: string; text: string; ref?: MessageRef | null };

export const dmConv = (a: string, b: string) => `dm:${[a, b].sort().join(":")}`;
const prefix = (conv: string) => `msg:${conv}:`;
const readKey = (uid: string, conv: string) => `msgRead:${uid}:${conv}`;
const tsOf = (key: string) => key.split(":").at(-2) ?? "0";

/** La personne fait-elle partie de la conversation ? */
export function isMember(conv: string, uid: string) {
  if (conv === TEAM) return true;
  const m = conv.match(/^dm:([^:]+):([^:]+)$/);
  return !!m && (m[1] === uid || m[2] === uid);
}

function parse(row: { key: string; value: string }, uid: string, names: Map<string, string>): ChatMessage | null {
  try {
    const v = JSON.parse(row.value) as Stored;
    const ts = tsOf(row.key);
    const conv = row.key.split(":").slice(1, -2).join(":");
    return {
      key: row.key,
      conv,
      from: v.from,
      fromName: names.get(v.from) ?? "Ancien compte",
      text: v.text,
      at: new Date(Number(ts)).toISOString(),
      ts,
      ref: v.ref ?? null,
      mine: v.from === uid,
    };
  } catch {
    return null;
  }
}

async function userNames() {
  const users = await prisma.user.findMany({ select: { id: true, displayName: true }, orderBy: { createdAt: "asc" } });
  return { users, names: new Map(users.map((u) => [u.id, u.displayName])) };
}

/** Derniers messages d'une conversation (les plus anciens d'abord), ou seulement ceux postérieurs à `after`. */
export async function listMessages(conv: string, uid: string, opts: { after?: string; limit?: number } = {}): Promise<ChatMessage[]> {
  if (!isMember(conv, uid)) return [];
  const { names } = await userNames();
  const rows = await prisma.setting.findMany({
    where: { key: opts.after ? { startsWith: prefix(conv), gt: `${prefix(conv)}${opts.after}:~` } : { startsWith: prefix(conv) } },
    orderBy: { key: "desc" },
    take: Math.min(200, opts.limit ?? 120),
  });
  return rows
    .reverse()
    .map((r) => parse(r, uid, names))
    .filter((m): m is ChatMessage => !!m && (!opts.after || m.ts > opts.after));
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
  const ts = String(Date.now()).padStart(13, "0");
  const key = `${prefix(conv)}${ts}:${randomBytes(4).toString("hex")}`;
  const stored: Stored = { from: uid, text: clean, ...(ref ? { ref } : {}) };
  await prisma.setting.create({ data: { key, value: JSON.stringify(stored) } });
  await markRead(uid, conv, ts);
  const { names } = await userNames();
  return parse({ key, value: JSON.stringify(stored) }, uid, names)!;
}

/** Supprimer un de ses propres messages. */
export async function deleteMessage(uid: string, key: string) {
  if (!key.startsWith("msg:")) throw new Error("Message introuvable");
  const row = await prisma.setting.findUnique({ where: { key } });
  if (!row) return;
  const v = JSON.parse(row.value) as Stored;
  if (v.from !== uid) throw new Error("On ne peut supprimer que ses propres messages");
  await prisma.setting.delete({ where: { key } });
}

export async function markRead(uid: string, conv: string, ts?: string) {
  if (!isMember(conv, uid)) return;
  let mark = ts;
  if (!mark) {
    const last = await prisma.setting.findFirst({ where: { key: { startsWith: prefix(conv) } }, orderBy: { key: "desc" }, select: { key: true } });
    if (!last) return;
    mark = tsOf(last.key);
  }
  const key = readKey(uid, conv);
  const current = await prisma.setting.findUnique({ where: { key } });
  if (current && current.value >= mark) return;
  await prisma.setting.upsert({ where: { key }, create: { key, value: mark }, update: { value: mark } });
}

/** Conversations de la personne (Équipe puis chaque collègue), avec le dernier message et le nombre de non lus. */
export async function listConversations(uid: string): Promise<Conversation[]> {
  const { users, names } = await userNames();
  const convs: { conv: string; title: string; peerId: string | null }[] = [
    { conv: TEAM, title: "Équipe", peerId: null },
    ...users.filter((u) => u.id !== uid).map((u) => ({ conv: dmConv(uid, u.id), title: u.displayName, peerId: u.id })),
  ];
  const reads = await prisma.setting.findMany({ where: { key: { in: convs.map((c) => readKey(uid, c.conv)) } } });
  const readOf = new Map(reads.map((r) => [r.key, r.value]));
  return Promise.all(
    convs.map(async (c) => {
      const lastRead = readOf.get(readKey(uid, c.conv)) ?? "0";
      const [lastRow, unreadRows] = await Promise.all([
        prisma.setting.findFirst({ where: { key: { startsWith: prefix(c.conv) } }, orderBy: { key: "desc" } }),
        prisma.setting.findMany({
          where: { key: { startsWith: prefix(c.conv), gt: `${prefix(c.conv)}${lastRead}:~` } },
          select: { key: true, value: true },
          take: 100,
        }),
      ]);
      const last = lastRow ? parse(lastRow, uid, names) : null;
      const unread = unreadRows.map((r) => parse(r, uid, names)).filter((m) => m && !m.mine && m.ts > lastRead).length;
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
  const rows = await prisma.setting.findMany({ where: { key: { startsWith: "msg:" }, value: { contains: `"id":"${companyId}"` } } });
  return rows
    .map((r) => parse(r, uid, names))
    .filter((m): m is ChatMessage => !!m && m.ref?.kind === "company" && m.ref.id === companyId && isMember(m.conv, uid))
    .sort((a, b) => b.ts.localeCompare(a.ts))
    .slice(0, limit);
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

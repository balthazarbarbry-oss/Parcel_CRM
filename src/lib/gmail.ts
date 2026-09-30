import { accessTokenFor } from "@/lib/google";

const GMAIL_API = process.env.GMAIL_API_BASE || "https://gmail.googleapis.com/gmail/v1";

/** Droits insuffisants, API Gmail non activée ou connexion expirée : il faut (re)connecter le compte Gmail. */
export class GmailAuthError extends Error {}

const TRANSIENT_REASONS = ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "backendError"];

async function gmail<T>(userId: string, path: string, init: RequestInit = {}): Promise<T> {
  let token: string | null;
  try {
    token = await accessTokenFor(userId, "MAIL");
  } catch (e) {
    throw new GmailAuthError(e instanceof Error ? e.message : "Connexion Gmail expirée");
  }
  if (!token) throw new GmailAuthError("Compte Gmail non connecté");

  const res = await fetch(`${GMAIL_API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15000),
  });
  if (res.ok) return (await res.json()) as T;

  const body = (await res.json().catch(() => null)) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
  const reason = body?.error?.errors?.[0]?.reason ?? "";
  const message = body?.error?.message ?? `Gmail ${res.status}`;
  if ((res.status === 401 || res.status === 403) && !TRANSIENT_REASONS.includes(reason)) throw new GmailAuthError(message);
  throw new Error(message);
}

// ---------- Brouillons ----------

const b64url = (buf: Buffer) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** En-tête MIME (RFC 2047) : ASCII tel quel, sinon mots encodés en UTF-8 de 45 octets maximum. */
export function encodeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ");
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  const words: string[] = [];
  let current = "";
  for (const ch of clean) {
    if (Buffer.byteLength(current + ch, "utf8") > 45) {
      words.push(current);
      current = "";
    }
    current += ch;
  }
  if (current) words.push(current);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join("\r\n ");
}

/** Message complet (RFC 822) prêt à être enregistré comme brouillon : destinataire, objet, corps, et fil de discussion pour une relance. */
export function buildRawMessage(m: { to: string; subject: string; body: string; inReplyTo?: string | null; references?: string | null }) {
  const headers = [
    `To: ${m.to.replace(/[\r\n]+/g, " ")}`,
    `Subject: ${encodeHeader(m.subject)}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
  ];
  if (m.inReplyTo) headers.push(`In-Reply-To: ${m.inReplyTo}`);
  if (m.references || m.inReplyTo) headers.push(`References: ${[m.references, m.inReplyTo].filter(Boolean).join(" ")}`);
  const body = Buffer.from(m.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
  return b64url(Buffer.from(`${headers.join("\r\n")}\r\n\r\n${body}`, "utf8"));
}

/** Crée un brouillon dans le compte Gmail connecté (rien n'est envoyé). */
export async function createDraft(
  userId: string,
  m: { to: string; subject: string; body: string; threadId?: string | null; inReplyTo?: string | null; references?: string | null }
) {
  const res = await gmail<{ id: string; message: { id: string; threadId: string } }>(userId, "/users/me/drafts", {
    method: "POST",
    body: JSON.stringify({ message: { raw: buildRawMessage(m), ...(m.threadId ? { threadId: m.threadId } : {}) } }),
  });
  return { draftId: res.id, messageId: res.message.id, threadId: res.message.threadId };
}

/** Lien qui ouvre le brouillon directement dans Gmail (fenêtre de rédaction, dans le bon compte). */
export const draftUrl = (accountEmail: string | null | undefined, messageId: string) =>
  `https://mail.google.com/mail/?${accountEmail ? `authuser=${encodeURIComponent(accountEmail)}` : ""}#drafts?compose=${encodeURIComponent(messageId)}`;

// ---------- Lecture de la boîte ----------

export type GmailMessage = {
  id: string;
  threadId: string;
  labelIds: string[];
  internalDate: number;
  snippet: string;
  headers: Record<string, string>;
};

const META_HEADERS = ["From", "To", "Cc", "Subject", "Message-ID", "References", "In-Reply-To", "Auto-Submitted", "Precedence", "X-Failed-Recipients", "List-Unsubscribe", "X-Autoreply", "X-Autorespond"];

export async function getMessage(userId: string, id: string): Promise<GmailMessage> {
  const q = new URLSearchParams({ format: "metadata" });
  for (const h of META_HEADERS) q.append("metadataHeaders", h);
  const m = await gmail<{
    id: string;
    threadId: string;
    labelIds?: string[];
    internalDate?: string;
    snippet?: string;
    payload?: { headers?: { name: string; value: string }[] };
  }>(userId, `/users/me/messages/${encodeURIComponent(id)}?${q.toString()}`);
  const headers: Record<string, string> = {};
  for (const h of m.payload?.headers ?? []) headers[h.name.toLowerCase()] = h.value;
  return { id: m.id, threadId: m.threadId, labelIds: m.labelIds ?? [], internalDate: Number(m.internalDate ?? 0), snippet: m.snippet ?? "", headers };
}

/** Identifiants des messages d'un libellé (INBOX, SENT…) reçus après une date, du plus récent au plus ancien. */
export async function listMessageIds(userId: string, o: { labelId: string; afterMs?: number; query?: string; max: number }) {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const q = [o.afterMs ? `after:${Math.floor(o.afterMs / 1000)}` : "", o.query ?? ""].filter(Boolean).join(" ");
    const params = new URLSearchParams({ labelIds: o.labelId, maxResults: String(Math.min(100, o.max - ids.length)) });
    if (q) params.set("q", q);
    if (pageToken) params.set("pageToken", pageToken);
    const page = await gmail<{ messages?: { id: string }[]; nextPageToken?: string }>(userId, `/users/me/messages?${params.toString()}`);
    ids.push(...(page.messages ?? []).map((m) => m.id));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < o.max);
  return ids.slice(0, o.max);
}

/** Récupère plusieurs messages en parallèle (quelques requêtes à la fois). */
export async function getMessages(userId: string, ids: string[], concurrency = 8) {
  const out: GmailMessage[] = [];
  for (let i = 0; i < ids.length; i += concurrency) {
    const batch = await Promise.all(ids.slice(i, i + concurrency).map((id) => getMessage(userId, id).catch((e) => (e instanceof GmailAuthError ? Promise.reject(e) : null))));
    for (const m of batch) if (m) out.push(m);
  }
  return out;
}

/** Dernier mail envoyé à cette adresse (ou reçu d'elle) pour répondre dans le même fil. */
export async function findLastSentTo(userId: string, email: string, direction: "SENT" | "INBOX" = "SENT") {
  const [id] = await listMessageIds(userId, { labelId: direction, query: direction === "SENT" ? `to:${email}` : `from:${email}`, max: 1 });
  if (!id) return null;
  const m = await getMessage(userId, id);
  return { threadId: m.threadId, messageId: m.headers["message-id"] ?? null, references: m.headers["references"] ?? null, subject: m.headers["subject"] ?? "" };
}

/** Adresses d'un en-tête (From, To, Cc…) : « "Nom" <a@b.fr>, c@d.fr ». */
export function parseAddresses(header: string | undefined): { name: string; email: string }[] {
  if (!header) return [];
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let cur = "";
  for (const ch of header) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && ch === "<") depth++;
    if (!quoted && ch === ">") depth = Math.max(0, depth - 1);
    if (!quoted && depth === 0 && (ch === "," || ch === ";")) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.flatMap((p) => {
    const angle = p.match(/<([^<>\s]+@[^<>\s]+)>/);
    const bare = p.match(/[^\s<>",;]+@[^\s<>",;]+/);
    const email = (angle?.[1] ?? bare?.[0] ?? "").toLowerCase().replace(/^mailto:/, "");
    if (!email) return [];
    const name = p.replace(/<[^>]*>/, "").replace(/["']/g, "").replace(email, "").trim();
    return [{ name, email }];
  });
}

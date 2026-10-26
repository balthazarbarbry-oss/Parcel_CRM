import { accessTokenFor } from "@/lib/google";

const GMAIL_API = process.env.GMAIL_API_BASE || "https://gmail.googleapis.com/gmail/v1";

/** Droits insuffisants, API Gmail non activée ou connexion expirée : il faut (re)connecter le compte Gmail. */
export class GmailAuthError extends Error {}

const TRANSIENT_REASONS = ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "backendError"];

// Gros messages (pièces jointes lourdes) : adresse d'envoi « upload » de Gmail, jusqu'à 35 Mo.
const GMAIL_UPLOAD = process.env.GMAIL_UPLOAD_BASE || GMAIL_API.replace(/\/gmail\/v1$/, "/upload/gmail/v1");

async function gmail<T>(userId: string, path: string, init: RequestInit = {}, opts: { base?: string; timeoutMs?: number } = {}): Promise<T> {
  let token: string | null;
  try {
    token = await accessTokenFor(userId, "MAIL");
  } catch (e) {
    throw new GmailAuthError(e instanceof Error ? e.message : "Connexion Gmail expirée");
  }
  if (!token) throw new GmailAuthError("Compte Gmail non connecté");

  const res = await fetch(`${opts.base ?? GMAIL_API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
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

export type MailFile = { filename: string; mime: string; data: Buffer };
export type MailParts = {
  to: string;
  subject: string;
  body: string;
  html?: string | null;
  inReplyTo?: string | null;
  references?: string | null;
  /** Images intégrées au HTML (référencées par « cid:… » : image de la signature). */
  inline?: (MailFile & { cid: string })[];
  /** Pièces jointes (document PDF). */
  attachments?: MailFile[];
};

/**
 * Message complet (RFC 822) prêt à être enregistré comme brouillon ou envoyé : destinataire, objet, corps, fil de discussion pour une relance.
 * Avec `html` (message + signature), le mail a deux versions (texte et HTML) ; les images de signature sont intégrées (multipart/related)
 * et les pièces jointes ajoutées autour (multipart/mixed).
 */
export const buildRawMessage = (m: MailParts) => b64url(buildMime(m));

/** Message MIME complet (octets), avant l'encodage demandé par l'API Gmail. */
export function buildMime(m: MailParts): Buffer {
  const headers = [`To: ${m.to.replace(/[\r\n]+/g, " ")}`, `Subject: ${encodeHeader(m.subject)}`, "MIME-Version: 1.0"];
  if (m.inReplyTo) headers.push(`In-Reply-To: ${m.inReplyTo}`);
  if (m.references || m.inReplyTo) headers.push(`References: ${[m.references, m.inReplyTo].filter(Boolean).join(" ")}`);
  const wrap = (b64: string) => b64.replace(/(.{76})/g, "$1\r\n");
  const encode = (text: string) => wrap(Buffer.from(text.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64"));
  const boundary = (tag: string) => `crm-${tag}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const safeName = (n: string) => encodeHeader(n.replace(/"/g, "'"));

  if (!m.html && !m.attachments?.length) {
    headers.push('Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64");
    return Buffer.from(`${headers.join("\r\n")}\r\n\r\n${encode(m.body)}`, "utf8");
  }
  // Chaque partie : [en-têtes de la partie, contenu].
  type Part = [string, string];
  const multipart = (type: string, parts: Part[]): Part => {
    const b = boundary(type.split("/")[1]);
    return [`Content-Type: ${type}; boundary="${b}"`, `${parts.map(([h, c]) => `--${b}\r\n${h}\r\n\r\n${c}\r\n`).join("")}--${b}--`];
  };
  const textPart = (type: string, content: string): Part => [`Content-Type: ${type}; charset="UTF-8"\r\nContent-Transfer-Encoding: base64`, encode(content)];
  const filePart = (f: MailFile, disposition: "inline" | "attachment", cid?: string): Part => [
    [
      `Content-Type: ${f.mime}; name="${safeName(f.filename)}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: ${disposition}; filename="${safeName(f.filename)}"`,
      ...(cid ? [`Content-ID: <${cid}>`, `X-Attachment-Id: ${cid}`] : []),
    ].join("\r\n"),
    wrap(f.data.toString("base64")),
  ];

  let body: Part = m.html ? multipart("multipart/alternative", [textPart("text/plain", m.body), textPart("text/html", m.html)]) : textPart("text/plain", m.body);
  if (m.html && m.inline?.length) body = multipart("multipart/related", [body, ...m.inline.map((f) => filePart(f, "inline", f.cid))]);
  if (m.attachments?.length) body = multipart("multipart/mixed", [body, ...m.attachments.map((f) => filePart(f, "attachment"))]);
  headers.push(body[0]);
  return Buffer.from(`${headers.join("\r\n")}\r\n\r\n${body[1]}\r\n`, "utf8");
}

/** Au-delà de cette taille, le message passe par l'adresse « upload » de Gmail (envoi en plusieurs parties). */
const BIG_MESSAGE = 3_500_000;

/** Envoi « upload » de Gmail : les métadonnées (fil de discussion) en JSON, puis le message brut. */
function uploadBody(meta: unknown, mime: Buffer) {
  const boundary = `crm-up-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: message/rfc822\r\n\r\n`, "utf8"),
    mime,
    Buffer.from(`\r\n--${boundary}--`, "utf8"),
  ]);
  return { body: new Uint8Array(body), headers: { "content-type": `multipart/related; boundary=${boundary}` } };
}

/** Crée un brouillon dans le compte Gmail connecté (rien n'est envoyé). */
export async function createDraft(userId: string, m: MailParts & { threadId?: string | null }) {
  const mime = buildMime(m);
  const thread = m.threadId ? { threadId: m.threadId } : {};
  const res =
    mime.length > BIG_MESSAGE
      ? await gmail<{ id: string; message: { id: string; threadId: string } }>(userId, "/users/me/drafts?uploadType=multipart", { method: "POST", ...uploadBody({ message: thread }, mime) }, { base: GMAIL_UPLOAD, timeoutMs: 60_000 })
      : await gmail<{ id: string; message: { id: string; threadId: string } }>(userId, "/users/me/drafts", {
          method: "POST",
          body: JSON.stringify({ message: { raw: b64url(mime), ...thread } }),
        });
  return { draftId: res.id, messageId: res.message.id, threadId: res.message.threadId };
}

/** Envoie le mail tout de suite depuis le compte Gmail connecté (il apparaît dans « Envoyés », dans le fil pour une relance). */
export async function sendMessage(userId: string, m: MailParts & { threadId?: string | null }) {
  const mime = buildMime(m);
  const thread = m.threadId ? { threadId: m.threadId } : {};
  const res =
    mime.length > BIG_MESSAGE
      ? await gmail<{ id: string; threadId: string }>(userId, "/users/me/messages/send?uploadType=multipart", { method: "POST", ...uploadBody(thread, mime) }, { base: GMAIL_UPLOAD, timeoutMs: 60_000 })
      : await gmail<{ id: string; threadId: string }>(userId, "/users/me/messages/send", {
          method: "POST",
          body: JSON.stringify({ raw: b64url(mime), ...thread }),
        });
  return { messageId: res.id, threadId: res.threadId };
}

// ---------- Signature ----------

const signatureCache = new Map<string, { at: number; html: string | null; error?: string; address?: string; aliases: number }>();

/**
 * Signature HTML de l'utilisateur (Gmail › Paramètres › Signature), pour la mettre dans les brouillons créés depuis le CRM :
 * l'API Gmail ne l'ajoute pas toute seule (seule la fenêtre de rédaction de Gmail le fait).
 * Ne bloque jamais un brouillon : sans signature, ou si Gmail ne la donne pas, `html` est null (avec `error` dans le second cas).
 * On prend celle de l'adresse connectée, sinon l'adresse par défaut ou principale, sinon la première adresse qui en a une.
 */
export async function getSignature(userId: string, accountEmail?: string | null): Promise<{ html: string | null; error?: string; address?: string; aliases: number }> {
  const cached = signatureCache.get(userId);
  const ttl = Number(process.env.SIGNATURE_CACHE_MS ?? (cached?.html ? 10 * 60_000 : 60_000));
  if (cached && Date.now() - cached.at < ttl) return { html: cached.html, error: cached.error, address: cached.address, aliases: cached.aliases };
  let html: string | null = null;
  let error: string | undefined;
  let address: string | undefined;
  let aliases = 0;
  try {
    const res = await gmail<{ sendAs?: { sendAsEmail: string; isPrimary?: boolean; isDefault?: boolean; signature?: string }[] }>(userId, "/users/me/settings/sendAs");
    const list = res.sendAs ?? [];
    aliases = list.length;
    const own = list.find((a) => accountEmail && a.sendAsEmail.toLowerCase() === accountEmail.toLowerCase());
    const ordered = [own, ...list.filter((a) => a.isDefault), ...list.filter((a) => a.isPrimary), ...list].filter((a): a is (typeof list)[number] => !!a);
    const withSignature = ordered.find((a) => a.signature?.trim());
    html = withSignature?.signature?.trim() || null;
    address = (withSignature ?? ordered[0])?.sendAsEmail;
  } catch (e) {
    error = e instanceof Error ? e.message : "erreur Gmail";
    console.error("Signature Gmail indisponible", error);
  }
  signatureCache.set(userId, { at: Date.now(), html, error, address, aliases });
  return { html, error, address, aliases };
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

const META_HEADERS = ["From", "To", "Cc", "Subject", "Message-ID", "References", "In-Reply-To", "Auto-Submitted", "Precedence", "X-Failed-Recipients", "List-Unsubscribe", "X-Autoreply", "X-Autorespond", "Sender", "Content-Type"];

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
export async function listMessageIds(userId: string, o: { labelId?: string; afterMs?: number; query?: string; max: number }) {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const q = [o.afterMs ? `after:${Math.floor(o.afterMs / 1000)}` : "", o.query ?? ""].filter(Boolean).join(" ");
    const params = new URLSearchParams({ maxResults: String(Math.min(100, o.max - ids.length)) });
    if (o.labelId) params.set("labelIds", o.labelId);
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

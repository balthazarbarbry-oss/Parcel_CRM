export const SESSION_COOKIE = "crm_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 jours

/** `prospects: false` : compte qui ne prospecte pas (User.prospects) ; absent des sessions plus anciennes, qui prospectent. */
export type SessionPayload = { uid: string; name: string; displayName: string; role: "ADMIN" | "RESTRICTED"; prospects?: boolean; exp: number };

/** File de prospection du jour et page Prospecter : ni pour un profil restreint (Sales, sur ses Listes), ni pour un compte qui ne prospecte pas. */
export const hasQueue = (u: { role?: SessionPayload["role"]; prospects?: boolean }) => u.role !== "RESTRICTED" && u.prospects !== false;

function toBase64Url(bytes: Uint8Array): string {
  let str = "";
  bytes.forEach((b) => (str += String.fromCharCode(b)));
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(padded + "===".slice((padded.length + 3) % 4));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function hmacKey() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET manquant dans .env");
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function createSessionToken(payload: Omit<SessionPayload, "exp">): Promise<{ token: string; maxAge: number }> {
  const full: SessionPayload = { ...payload, exp: Date.now() + MAX_AGE_SECONDS * 1000 };
  const body = toBase64Url(new TextEncoder().encode(JSON.stringify(full)));
  const key = await hmacKey();
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return { token: `${body}.${toBase64Url(new Uint8Array(sig))}`, maxAge: MAX_AGE_SECONDS };
}

export async function verifySessionToken(token: string | undefined | null): Promise<SessionPayload | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const key = await hmacKey();
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64Url(sig).slice().buffer, new TextEncoder().encode(body));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as SessionPayload;
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

import dns from "node:dns/promises";
import net from "node:net";

/** Adresse refusée : le serveur ne va jamais chercher une page sur le réseau interne (protection SSRF). */
export class BlockedUrlError extends Error {}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateIp(v6.slice(7));
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb");
}

/** Ports autorisés vers le réseau local, réservés aux tests (variable ALLOW_PRIVATE_FETCH_PORTS, jamais définie en production). */
const allowedPrivatePorts = () => new Set((process.env.ALLOW_PRIVATE_FETCH_PORTS ?? "").split(",").map((p) => p.trim()).filter(Boolean));

export async function assertPublicHttpUrl(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new BlockedUrlError("Seuls les liens http(s) sont acceptés");
  if (url.username || url.password) throw new BlockedUrlError("Lien avec identifiants refusé");
  if (allowedPrivatePorts().has(url.port)) return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new BlockedUrlError("Adresse non autorisée");
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw new BlockedUrlError("Site introuvable");
  if (addresses.some((a) => isPrivateIp(a.address))) throw new BlockedUrlError("Adresse non autorisée");
}

export type FetchedPage = { status: number; url: string; headers: Headers; text: string };

/**
 * Télécharge une page web pour l'analyser : seulement des sites publics, redirections vérifiées une à une, durée et taille limitées.
 */
export async function safeFetchText(
  input: string,
  opts: { timeoutMs?: number; maxBytes?: number; accept?: string } = {}
): Promise<FetchedPage> {
  const { timeoutMs = 8000, maxBytes = 1_500_000, accept = "text/html,application/xhtml+xml,application/json,application/xml;q=0.9,*/*;q=0.5" } = opts;
  const signal = AbortSignal.timeout(timeoutMs);
  let url = new URL(input);
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicHttpUrl(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { "user-agent": "Mozilla/5.0 (compatible; ParcelCRM/1.0; +https://parcel-ia.com)", accept, "accept-language": "fr,en;q=0.8" },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = res.body?.getReader();
    while (reader) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      if (size >= maxBytes) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
    const text = new TextDecoder().decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
    return { status: res.status, url: url.toString(), headers: res.headers, text };
  }
  throw new Error("Trop de redirections");
}

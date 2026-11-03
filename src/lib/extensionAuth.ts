import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";

/**
 * Clé personnelle de l'extension Chrome LinkedIn : une par personne, affichée une seule fois, stockée hachée (jamais en clair).
 * Elle ne sert qu'aux routes /api/extension/* et /api/gpt/* (ChatGPT) ; en créer une nouvelle remplace l'ancienne, la révoquer la rend inutilisable.
 */
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const byHash = (h: string) => `extToken:${h}`;
const ofUser = (userId: string) => `extTokenOf:${userId}`;

export async function createExtensionToken(userId: string): Promise<string> {
  await revokeExtensionToken(userId);
  const token = `pcrm_${randomBytes(24).toString("hex")}`;
  const h = hash(token);
  await prisma.$transaction([
    prisma.setting.create({ data: { key: byHash(h), value: JSON.stringify({ userId, createdAt: new Date().toISOString() }) } }),
    prisma.setting.create({ data: { key: ofUser(userId), value: JSON.stringify({ hash: h, createdAt: new Date().toISOString() }) } }),
  ]);
  return token;
}

export async function revokeExtensionToken(userId: string) {
  const row = await prisma.setting.findUnique({ where: { key: ofUser(userId) } });
  if (!row) return;
  try {
    const { hash: h } = JSON.parse(row.value) as { hash: string };
    await prisma.setting.deleteMany({ where: { key: { in: [byHash(h), ofUser(userId)] } } });
  } catch {
    await prisma.setting.delete({ where: { key: ofUser(userId) } }).catch(() => {});
  }
}

/** Date de création de la clé active de l'utilisateur (pour l'afficher dans Gestion), ou null. */
export async function extensionTokenInfo(userId: string): Promise<{ createdAt: string } | null> {
  const row = await prisma.setting.findUnique({ where: { key: ofUser(userId) } });
  if (!row) return null;
  try {
    return { createdAt: (JSON.parse(row.value) as { createdAt: string }).createdAt };
  } catch {
    return null;
  }
}

/** Utilisateur d'une requête de l'extension (en-tête « Authorization: Bearer pcrm_… »), ou null. */
export async function userFromExtensionRequest(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!/^pcrm_[0-9a-f]{48}$/.test(token)) return null;
  const row = await prisma.setting.findUnique({ where: { key: byHash(hash(token)) } });
  if (!row) return null;
  try {
    const { userId } = JSON.parse(row.value) as { userId: string };
    return prisma.user.findUnique({ where: { id: userId }, select: { id: true, displayName: true, role: true } });
  } catch {
    return null;
  }
}

/** Utilisateur d'une requête ChatGPT (routes /api/gpt/*) : même clé que l'extension, réservé aux administrateurs (un profil restreint ne voit pas tout le CRM). */
export async function gptUser(request: Request) {
  const user = await userFromExtensionRequest(request);
  return user?.role === "ADMIN" ? user : null;
}
export const gptDenied = () => Response.json({ error: "Clé invalide, révoquée ou sans droits d'administrateur : crée une clé dans la page Extension LinkedIn du CRM." }, { status: 401 });

/** En-têtes CORS des routes de l'extension : appel depuis la page LinkedIn, sans cookie (la clé suffit). */
export const EXTENSION_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

export const extJson = (data: unknown, status = 200) => Response.json(data, { status, headers: EXTENSION_CORS });
export const extOptions = () => new Response(null, { status: 204, headers: EXTENSION_CORS });

/** URL de profil LinkedIn réduite à sa forme stable : https://www.linkedin.com/in/<identifiant> (sans paramètres ni sous-page). */
export function normalizeLinkedinProfile(raw: string | null | undefined): string | null {
  const m = String(raw ?? "").match(/linkedin\.com\/in\/([^/?#]+)/i);
  return m ? `https://www.linkedin.com/in/${decodeURIComponent(m[1]).toLowerCase()}` : null;
}

/** URL de page entreprise LinkedIn réduite à sa forme stable : https://www.linkedin.com/company/<identifiant>. */
export function normalizeLinkedinCompany(raw: string | null | undefined): string | null {
  const m = String(raw ?? "").match(/linkedin\.com\/company\/([^/?#]+)/i);
  return m ? `https://www.linkedin.com/company/${decodeURIComponent(m[1]).toLowerCase()}` : null;
}

/**
 * Adresse du CRM à coller dans l'extension : celle de production (APP_URL). Une adresse Vercel (déploiement précis, prévisualisation)
 * est protégée par une connexion Vercel et refuse les appels de l'extension : on donne alors le domaine du CRM.
 */
export async function crmPublicUrl() {
  if (process.env.APP_URL) return process.env.APP_URL;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  if (host.endsWith(".vercel.app")) return "https://crm.parcel-ia.com";
  return `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
}

/** Utilisateur de l'extension pour le code appelé depuis une route /api/extension/* (clé lue dans les en-têtes de la requête en cours). */
export async function extensionUserFromHeaders() {
  try {
    const auth = (await headers()).get("authorization") ?? "";
    if (!auth) return null;
    return userFromExtensionRequest(new Request("http://extension.local", { headers: { authorization: auth } }));
  } catch {
    return null;
  }
}

/** Mots qui signalent un décideur dans un intitulé de poste (mêmes règles que l'extension). */
export const DECIDER_RE = /\b(ceo|cmo|coo|cto|founder|co-?founder|fondat|cofondat|co-fondat|président|president|directeur|directrice|director|head of|vp\b|g[ée]rant|owner|dirigeant|associ[ée]|responsable e-?commerce|e-?commerce manager|dg\b|pdg)/i;

/**
 * Appel à Claude (API Anthropic) pour la rédaction assistée. Clé : ANTHROPIC_API_KEY (Vercel › Settings › Environment Variables).
 * Modèle : AI_MODEL (par défaut claude-sonnet-5-5). Sur la base de test locale, un faux serveur répond à la place (aucun appel réel).
 */
const TEST_DB = (process.env.DATABASE_URL ?? "").includes("localhost:54329") && process.env.NODE_ENV !== "production";

export function aiConfigured() {
  return !!process.env.ANTHROPIC_API_KEY || TEST_DB;
}

export class AiNotConfiguredError extends Error {
  constructor() {
    super("Rédaction IA non configurée : ajoute la variable ANTHROPIC_API_KEY (clé de l'API Claude) dans Vercel, puis redéploie.");
  }
}

export async function askClaude(opts: { system: string; prompt: string; maxTokens?: number; timeoutMs?: number }): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY || (TEST_DB ? "test-key" : "");
  if (!key) throw new AiNotConfiguredError();
  const base = process.env.ANTHROPIC_BASE_URL || (TEST_DB ? "http://localhost:54330/anthropic" : "https://api.anthropic.com");
  const res = await fetch(`${base}/v1/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: process.env.AI_MODEL || "claude-sonnet-5-5",
      max_tokens: opts.maxTokens ?? 1200,
      system: opts.system,
      messages: [{ role: "user", content: opts.prompt }],
    }),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
  });
  const data = (await res.json().catch(() => null)) as { content?: { type: string; text?: string }[]; error?: { message?: string } } | null;
  if (!res.ok) throw new Error(`IA indisponible (${res.status}) : ${data?.error?.message ?? "réponse inattendue"}`);
  const text = (data?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("").trim();
  if (!text) throw new Error("IA : réponse vide");
  return text;
}

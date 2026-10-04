/**
 * Appel à Claude (API Anthropic) pour la rédaction assistée. Clé : ANTHROPIC_API_KEY (Vercel › Settings › Environment Variables).
 * Modèle : AI_MODEL (par défaut claude-sonnet-5-5). Sur la base de test locale, un faux serveur répond à la place (aucun appel réel).
 */
import Anthropic from "@anthropic-ai/sdk";

const TEST_DB = (process.env.DATABASE_URL ?? "").includes("localhost:54329") && process.env.NODE_ENV !== "production";

export function aiConfigured() {
  return !!process.env.ANTHROPIC_API_KEY || TEST_DB;
}

export class AiNotConfiguredError extends Error {
  constructor() {
    super("Rédaction IA non configurée : ajoute la variable ANTHROPIC_API_KEY (clé de l'API Claude) dans Vercel, puis redéploie.");
  }
}

let client: Anthropic | null = null;
function claude() {
  const apiKey = process.env.ANTHROPIC_API_KEY || (TEST_DB ? "test-key" : "");
  if (!apiKey) throw new AiNotConfiguredError();
  client ??= new Anthropic({ apiKey, baseURL: process.env.ANTHROPIC_BASE_URL || (TEST_DB ? "http://localhost:54330/anthropic" : undefined) });
  return client;
}

/**
 * Une question à Claude, une réponse texte. `schema` impose une réponse JSON conforme (sorties structurées) ; `effort` règle la
 * réflexion (bas pour un tri rapide). Si le modèle décline la demande, un modèle de secours choisi par Anthropic prend le relais
 * (fallbacks « default ») ; un refus final lève une erreur.
 */
export async function askClaude(opts: {
  system: string;
  prompt: string;
  maxTokens?: number;
  timeoutMs?: number;
  model?: string;
  effort?: "low" | "medium" | "high";
  schema?: Record<string, unknown>;
}): Promise<string> {
  try {
    const res = await claude().beta.messages.create(
      {
        model: opts.model ?? (process.env.AI_MODEL || "claude-sonnet-5-5"),
        max_tokens: opts.maxTokens ?? 16000,
        system: opts.system,
        messages: [{ role: "user", content: opts.prompt }],
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        ...(opts.effort || opts.schema
          ? { output_config: { ...(opts.effort ? { effort: opts.effort } : {}), ...(opts.schema ? { format: { type: "json_schema" as const, schema: opts.schema } } : {}) } }
          : {}),
      },
      { timeout: opts.timeoutMs ?? 45_000 }
    );
    if (res.stop_reason === "refusal") throw new Error("IA : demande déclinée par le modèle");
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
    if (!text) throw new Error("IA : réponse vide");
    return text;
  } catch (e) {
    if (e instanceof Anthropic.APIError) throw new Error(`IA indisponible (${e.status ?? "réseau"}) : ${e.message}`);
    throw e;
  }
}

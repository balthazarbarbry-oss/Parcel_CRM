import * as actions from "@/app/actions";
import * as authActions from "@/app/auth-actions";
import * as todoActions from "@/app/todo-actions";
import * as jobs from "@/lib/jobs";

export const dynamic = "force-dynamic";

/**
 * Harnais des tests de scénarios (scripts/flows.mjs) : appelle une action serveur par son nom, avec la session du testeur.
 * N'existe que sur la base de test locale (port 54329) hors production : partout ailleurs, la route répond 404.
 * Un argument { __form: { clé: valeur } } est transformé en FormData.
 */
const enabled = () => process.env.NODE_ENV !== "production" && (process.env.DATABASE_URL ?? "").includes("localhost:54329");

type Arg = unknown;

function revive(arg: Arg): Arg {
  if (arg && typeof arg === "object" && "__form" in arg) {
    const fd = new FormData();
    for (const [k, v] of Object.entries((arg as { __form: Record<string, unknown> }).__form)) {
      // Fichier : { __file: { name, content } } (texte, ex. un CSV), ou { __file: { name, base64 } } (ex. un Excel).
      if (v && typeof v === "object" && "__file" in v) {
        const f = (v as { __file: { name: string; content?: string; base64?: string } }).__file;
        fd.set(k, new File([f.base64 ? Buffer.from(f.base64, "base64") : (f.content ?? "")], f.name, { type: f.base64 ? "application/octet-stream" : "text/csv" }));
      } else if (Array.isArray(v)) for (const x of v) fd.append(k, String(x));
      else if (v !== undefined && v !== null) fd.set(k, typeof v === "string" ? v : JSON.stringify(v));
    }
    return fd;
  }
  return arg;
}

export async function POST(request: Request) {
  if (!enabled()) return new Response("Not found", { status: 404 });
  const { action, args = [] } = (await request.json()) as { action: string; args?: Arg[] };
  const fn = (actions as Record<string, unknown>)[action] ?? (authActions as Record<string, unknown>)[action] ?? (todoActions as Record<string, unknown>)[action] ?? (jobs as Record<string, unknown>)[action];
  if (typeof fn !== "function") return Response.json({ ok: false, error: `Action inconnue : ${action}` }, { status: 400 });
  try {
    const result = await (fn as (...a: Arg[]) => Promise<unknown>)(...args.map(revive));
    return Response.json({ ok: true, result: result ?? null });
  } catch (e) {
    const digest = (e as { digest?: string }).digest ?? "";
    // redirect() lève une erreur spéciale : c'est un succès, on renvoie la destination.
    if (digest.startsWith("NEXT_REDIRECT")) return Response.json({ ok: true, redirect: digest.split(";")[2] ?? null });
    return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}

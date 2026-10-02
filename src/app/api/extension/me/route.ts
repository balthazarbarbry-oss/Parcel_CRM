import { extJson, extOptions, userFromExtensionRequest } from "@/lib/extensionAuth";

export const dynamic = "force-dynamic";

export const OPTIONS = extOptions;

/** Vérifie la clé de l'extension (bouton « Tester » de l'extension). */
export async function GET(request: Request) {
  const user = await userFromExtensionRequest(request);
  if (!user) return extJson({ ok: false, error: "Clé invalide ou révoquée : crée une nouvelle clé dans Gestion › Extension LinkedIn." }, 401);
  return extJson({ ok: true, user: { name: user.displayName } });
}

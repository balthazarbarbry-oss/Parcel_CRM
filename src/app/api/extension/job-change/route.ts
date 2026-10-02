import { applyLinkedinJobChange } from "@/app/actions";
import { extJson, extOptions, userFromExtensionRequest } from "@/lib/extensionAuth";

export const dynamic = "force-dynamic";

export const OPTIONS = extOptions;

/** Un contact a changé d'entreprise (vu sur son profil) : il suit sa nouvelle entreprise, l'ancienne arrête de le prospecter. */
export async function POST(request: Request) {
  const user = await userFromExtensionRequest(request);
  if (!user) return extJson({ ok: false, error: "Clé invalide ou révoquée" }, 401);
  const body = (await request.json().catch(() => null)) as { contactId?: string; role?: string; companyId?: string; newCompany?: { name?: string; linkedin?: string } } | null;
  if (!body?.contactId) return extJson({ ok: false, error: "Contact manquant" }, 400);
  try {
    const r = await applyLinkedinJobChange({ contactId: body.contactId, role: body.role, companyId: body.companyId, newCompany: body.newCompany });
    return extJson({ ...r, url: `${new URL(request.url).origin}/companies/${r.companyId}` });
  } catch (e) {
    return extJson({ ok: false, error: e instanceof Error ? e.message : "Mise à jour impossible" }, 400);
  }
}

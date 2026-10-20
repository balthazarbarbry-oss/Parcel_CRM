import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { cleanEmail, cleanPhone } from "@/lib/contactInput";
import { extJson, extOptions, normalizeLinkedinProfile, userFromExtensionRequest } from "@/lib/extensionAuth";

export const dynamic = "force-dynamic";

export const OPTIONS = extOptions;

type Body = { profile?: string; name?: string; role?: string; company?: string; email?: string; phone?: string };

const line = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max) || null;

/** Ajoute le profil LinkedIn ouvert aux relations proches de la personne connectée (jamais en double chez elle). */
export async function POST(request: Request) {
  const user = await userFromExtensionRequest(request);
  if (!user) return extJson({ ok: false, error: "Clé invalide ou révoquée" }, 401);
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return extJson({ ok: false, error: "Requête illisible" }, 400);
  }
  const origin = new URL(request.url).origin;
  const profile = normalizeLinkedinProfile(body.profile);
  const name = line(body.name, 120);
  if (!profile) return extJson({ ok: false, error: "Ouvre un profil LinkedIn (linkedin.com/in/…)" }, 400);
  if (!name) return extJson({ ok: false, error: "Nom manquant" }, 400);

  const slug = profile.split("/in/")[1];
  const already = await prisma.relation.findFirst({ where: { ownerId: user.id, linkedin: { contains: `/in/${slug}`, mode: "insensitive" } }, select: { id: true } });
  if (already) return extJson({ ok: false, duplicate: true, error: `${name} est déjà dans tes relations`, url: `${origin}/relations/${already.id}` }, 409);

  const relation = await prisma.relation.create({
    data: {
      ownerId: user.id,
      name,
      role: line(body.role, 160),
      company: line(body.company, 120),
      linkedin: profile,
      email: cleanEmail(body.email),
      phone: cleanPhone(body.phone),
    },
  });
  revalidatePath("/relations");
  return extJson({ ok: true, url: `${origin}/relations/${relation.id}` });
}

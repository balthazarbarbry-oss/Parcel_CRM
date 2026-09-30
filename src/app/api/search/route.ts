import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { phonesOf, pickForChannel } from "@/lib/contactPlan";
import { reachOf, statusKey } from "@/lib/labels";

export const dynamic = "force-dynamic";

export type SearchCompany = {
  id: string;
  name: string;
  city: string | null;
  sector: string | null;
  status: string;
  /** Meilleur contact à appeler / à écrire / à joindre sur LinkedIn, s'il y en a un. */
  phone: string | null;
  callName: string | null;
  email: string | null;
  linkedin: string | null;
};
export type SearchContact = {
  id: string;
  name: string;
  role: string | null;
  companyId: string;
  companyName: string;
  phone: string | null;
  email: string | null;
  linkedin: string | null;
};

/** Recherche globale (⌘K) : entreprises et contacts, avec de quoi lancer un appel, un mail ou un message LinkedIn. */
export async function GET(request: Request) {
  if (!(await currentUser())) return Response.json({ companies: [], contacts: [] }, { status: 401 });
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return Response.json({ companies: [], contacts: [] });

  const [companies, contacts] = await Promise.all([
    prisma.company.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { legalName: { contains: q, mode: "insensitive" } },
          { city: { contains: q, mode: "insensitive" } },
          { sector: { contains: q, mode: "insensitive" } },
          { siren: { contains: q, mode: "insensitive" } },
          { website: { contains: q, mode: "insensitive" } },
          { tags: { has: q } },
        ],
      },
      orderBy: [{ relevance: { sort: "asc", nulls: "last" } }, { score: { sort: "desc", nulls: "last" } }, { name: "asc" }],
      take: 30,
      include: { contacts: true },
    }),
    prisma.contact.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
          { email2: { contains: q, mode: "insensitive" } },
          { phone: { contains: q } },
          { phone2: { contains: q } },
          { role: { contains: q, mode: "insensitive" } },
        ],
      },
      orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }],
      take: 6,
      include: { company: { select: { id: true, name: true, linkedin: true } } },
    }),
  ]);

  // Les noms qui commencent par la saisie, puis ceux qui la contiennent, passent avant les correspondances par secteur, ville, site…
  const norm = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const needle = norm(q);
  const rank = (name: string) => (norm(name).startsWith(needle) ? 0 : norm(name).includes(needle) ? 1 : 2);
  const ranked = [...companies].sort((a, b) => rank(a.name) - rank(b.name)).slice(0, 8);

  return Response.json({
    companies: ranked.map((c): SearchCompany => {
      const call = pickForChannel(c.contacts, "CALL");
      const mail = pickForChannel(c.contacts, "EMAIL");
      const li = pickForChannel(c.contacts, "LINKEDIN");
      return {
        id: c.id,
        name: c.name,
        city: c.city,
        sector: c.sector,
        // Statut affiché : calculé pour un prospect (à contacter, à appeler, les deux ou sans statut), « ARCHIVED » pour une pertinence « Peu ».
        status: statusKey(c, reachOf(c.contacts)),
        phone: call ? (phonesOf(call)[0] ?? null) : null,
        callName: call?.name ?? null,
        email: mail ? (mail.email ?? mail.email2) : null,
        linkedin: li?.linkedin ?? c.linkedin,
      };
    }),
    contacts: contacts.map(
      (k): SearchContact => ({
        id: k.id,
        name: k.name,
        role: k.role,
        companyId: k.company.id,
        companyName: k.company.name,
        phone: phonesOf(k)[0] ?? null,
        email: k.email ?? k.email2,
        linkedin: k.linkedin ?? k.company.linkedin,
      })
    ),
  });
}

import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { reachOf, statusKey } from "@/lib/labels";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!(await currentUser())) return new Response("Non connecté", { status: 401 });
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return Response.json([]);

  const companies = await prisma.company.findMany({
    where: {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { city: { contains: q, mode: "insensitive" } },
        { sector: { contains: q, mode: "insensitive" } },
        { siren: { contains: q, mode: "insensitive" } },
        { website: { contains: q, mode: "insensitive" } },
        { tags: { has: q } },
        { contacts: { some: { name: { contains: q, mode: "insensitive" } } } },
        { contacts: { some: { email: { contains: q, mode: "insensitive" } } } },
      ],
    },
    orderBy: [{ score: "desc" }, { name: "asc" }],
    take: 15,
    select: {
      id: true,
      name: true,
      city: true,
      sector: true,
      score: true,
      status: true,
      relevance: true,
      contacts: { select: { id: true, name: true, email: true, email2: true, phone: true, phone2: true, stoppedChannels: true }, orderBy: { createdAt: "asc" } },
    },
  });
  // Statut affiché : calculé pour un prospect, « ARCHIVED » pour une pertinence « Peu » (on ne renvoie pas les coordonnées).
  return Response.json(
    companies.map(({ relevance, contacts, ...c }) => ({ ...c, contacts: contacts.map((k) => ({ id: k.id, name: k.name })), status: statusKey({ status: c.status, relevance }, reachOf(contacts)) }))
  );
}

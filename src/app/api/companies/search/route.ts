import { prisma } from "@/lib/prisma";
import { displayStatus } from "@/lib/labels";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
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
      contacts: { select: { id: true, name: true }, orderBy: { createdAt: "asc" } },
    },
  });
  // « ARCHIVED » pour une entreprise de pertinence « Peu » (hors pipeline).
  return Response.json(companies.map(({ relevance, ...c }) => ({ ...c, status: displayStatus({ status: c.status, relevance }) })));
}

import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return Response.json([]);

  const companies = await prisma.company.findMany({
    where: { OR: [{ name: { contains: q, mode: "insensitive" } }, { city: { contains: q, mode: "insensitive" } }] },
    orderBy: [{ score: "desc" }, { name: "asc" }],
    take: 15,
    select: {
      id: true,
      name: true,
      city: true,
      contacts: { select: { id: true, name: true }, orderBy: { createdAt: "asc" } },
    },
  });
  return Response.json(companies);
}

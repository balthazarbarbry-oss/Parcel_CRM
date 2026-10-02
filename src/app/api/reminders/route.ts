import { prisma } from "@/lib/prisma";
import { entrySummary } from "@/lib/labels";
import { currentUser } from "@/lib/currentUser";

export const dynamic = "force-dynamic";

/** Ancien point d'accès des rappels (pages restées ouvertes) : désormais limité à ses propres rendez-vous. Voir /api/notifications. */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json([]);
  const mine = user.role === "RESTRICTED" ? { ownerId: user.uid } : { OR: [{ ownerId: user.uid }, { ownerId: null }] };
  const now = new Date();
  const soon = new Date(now.getTime() + 15 * 60000);
  const entries = await prisma.calendarEntry.findMany({
    where: { status: "PLANNED", type: { in: ["DEMO", "VISIT", "OTHER"] }, date: { gte: new Date(now.getTime() - 5 * 60000), lte: soon }, ...mine },
    orderBy: { date: "asc" },
    include: { company: true, contact: true },
  });
  return Response.json(
    entries.map((e) => ({
      id: e.id,
      at: e.date.toISOString(),
      title: entrySummary({ ...e, contact: null }),
      body: e.contact ? `Avec ${e.contact.name}` : e.notes ?? "",
      companyId: e.companyId,
    }))
  );
}

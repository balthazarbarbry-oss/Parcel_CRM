import { prisma } from "@/lib/prisma";
import { calendarEntryTypeLabels } from "@/lib/labels";

export const dynamic = "force-dynamic";

export async function GET() {
  const now = new Date();
  const soon = new Date(now.getTime() + 15 * 60000);
  const entries = await prisma.calendarEntry.findMany({
    where: { status: "PLANNED", type: { in: ["DEMO", "VISIT", "OTHER"] }, date: { gte: new Date(now.getTime() - 5 * 60000), lte: soon } },
    orderBy: { date: "asc" },
    include: { company: true, contact: true },
  });
  return Response.json(
    entries.map((e) => ({
      id: e.id,
      at: e.date.toISOString(),
      title: `${calendarEntryTypeLabels[e.type]} – ${e.company.name}`,
      body: e.contact ? `Avec ${e.contact.name}` : e.notes ?? "",
      companyId: e.companyId,
    }))
  );
}

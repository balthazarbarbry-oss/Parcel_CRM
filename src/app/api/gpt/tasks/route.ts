import { prisma } from "@/lib/prisma";
import { gptDenied, gptUser } from "@/lib/extensionAuth";
import { calendarEntryTypeLabels } from "@/lib/labels";

export const dynamic = "force-dynamic";

const DAY = 86_400_000;
const day = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

/** ChatGPT : actions prévues de la personne de la clé, en retard comprises, jusqu'à `days` jours après aujourd'hui (0 : aujourd'hui). */
export async function GET(request: Request) {
  const user = await gptUser(request);
  if (!user) return gptDenied();
  const days = Math.min(Math.max(Number(new URL(request.url).searchParams.get("days")) || 0, 0), 30);
  const today = day(new Date());
  const last = day(new Date(Date.now() + days * DAY));
  const entries = await prisma.calendarEntry.findMany({
    where: { status: "PLANNED", date: { lt: new Date(Date.now() + (days + 1) * DAY) }, OR: [{ ownerId: user.id }, { participants: { some: { id: user.id } } }] },
    orderBy: { date: "asc" },
    take: 200,
    include: { company: { select: { id: true, name: true } }, contact: { select: { name: true } } },
  });
  const origin = new URL(request.url).origin;
  return Response.json({
    user: user.displayName,
    tasks: entries
      .filter((e) => day(e.date) <= last)
      .map((e) => ({
        date: e.date,
        overdue: day(e.date) < today,
        type: calendarEntryTypeLabels[e.type],
        title: e.title,
        company: e.company?.name ?? null,
        contact: e.contact?.name ?? null,
        notes: e.notes,
        url: e.company ? `${origin}/companies/${e.company.id}` : null,
      })),
  });
}

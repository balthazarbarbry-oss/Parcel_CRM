import { prisma } from "@/lib/prisma";
import { KanbanBoard } from "@/components/KanbanBoard";
import { pipelineStatusOrder } from "@/lib/labels";

export const dynamic = "force-dynamic";

const PER_COLUMN = 30;

export default async function PipelinePage() {
  const [columns, totals] = await Promise.all([
    Promise.all(
      pipelineStatusOrder.map((status) =>
        prisma.company.findMany({
          where: { status },
          orderBy: [{ score: "desc" }, { updatedAt: "desc" }],
          take: PER_COLUMN,
          select: { id: true, name: true, sector: true, city: true, score: true, status: true },
        })
      )
    ),
    prisma.company.groupBy({ by: ["status"], _count: true }),
  ]);

  const totalByStatus = Object.fromEntries(totals.map((t) => [t.status, t._count]));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Pipeline</h1>
        <p className="text-sm text-slate-500">
          Glisse une entreprise dans une colonne pour changer son statut. Les {PER_COLUMN} meilleurs scores de chaque
          étape sont affichés.
        </p>
      </div>
      <KanbanBoard companies={columns.flat()} totals={totalByStatus} perColumn={PER_COLUMN} />
    </div>
  );
}

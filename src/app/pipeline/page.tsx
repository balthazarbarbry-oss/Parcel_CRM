import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { KanbanBoard } from "@/components/KanbanBoard";
import { calendarEntryTypeLabels, hasTime, pipelineStatusLabels, pipelineStatusOrder, pipelineStatusSolid } from "@/lib/labels";
import { FILTER_KEYS, buildWhere, pickFilters } from "@/lib/companyFilters";
import { format } from "date-fns";

export const dynamic = "force-dynamic";

const PER_COLUMN = 30;
const input = "border border-black/15 rounded-md px-3 py-2 text-sm bg-white";

export default async function PipelinePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const filters = pickFilters(sp);
  const baseWhere = buildWhere(filters);
  const hasFilters = FILTER_KEYS.some((k) => filters[k]);

  const statusHref = (status?: string) => {
    const params = new URLSearchParams();
    for (const k of FILTER_KEYS) {
      if (k === "status") continue;
      if (filters[k]) params.set(k, filters[k]!);
    }
    if (status) params.set("status", status);
    return `/pipeline${params.toString() ? `?${params.toString()}` : ""}`;
  };

  const [columns, totals, sectors, depts, users] = await Promise.all([
    Promise.all(
      pipelineStatusOrder.map((status) =>
        prisma.company.findMany({
          where: { ...baseWhere, status },
          orderBy: [{ score: "desc" }, { updatedAt: "desc" }],
          take: PER_COLUMN,
          select: {
            id: true,
            name: true,
            sector: true,
            city: true,
            score: true,
            status: true,
            calendarEntries: {
              where: { status: "PLANNED" },
              orderBy: { date: "asc" },
              take: 1,
              select: { date: true, type: true },
            },
          },
        })
      )
    ),
    prisma.company.groupBy({ by: ["status"], _count: true, where: baseWhere }),
    prisma.company.groupBy({ by: ["sector"], _count: true, where: { sector: { not: null } }, orderBy: { sector: "asc" } }),
    prisma.company.groupBy({ by: ["department"], where: { department: { not: null } }, orderBy: { department: "asc" } }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
  ]);

  const totalByStatus = Object.fromEntries(totals.map((t) => [t.status, t._count]));
  const cards = columns.flat().map((c) => ({
    id: c.id,
    name: c.name,
    sector: c.sector,
    city: c.city,
    score: c.score,
    status: c.status,
    nextTask: c.calendarEntries[0]
      ? {
          label: calendarEntryTypeLabels[c.calendarEntries[0].type],
          dateLabel: format(c.calendarEntries[0].date, hasTime(c.calendarEntries[0].type) ? "dd/MM HH:mm" : "dd/MM"),
        }
      : null,
  }));

  return (
    <div className="mx-[calc(50%-50vw)] px-6 flex flex-col gap-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Pipeline</h1>
          <p className="text-sm text-slate-500">
            Glisse une entreprise dans une colonne pour changer son statut. Les {PER_COLUMN} meilleurs scores de chaque
            étape sont affichés.
          </p>
        </div>
        <form action="/pipeline" className="flex items-center gap-2">
          {FILTER_KEYS.filter((k) => k !== "q").map((k) => filters[k] && <input key={k} type="hidden" name={k} value={filters[k]} />)}
          <input name="q" defaultValue={filters.q} placeholder="Rechercher (nom, SIREN, contact…)" className={`${input} w-72`} />
          <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">Rechercher</button>
        </form>
      </div>

      <div className="flex gap-4 items-start">
        <aside className="w-64 shrink-0 rounded-lg border border-black/10 bg-white p-4 flex flex-col gap-3 sticky top-4">
          <h2 className="font-medium text-sm text-slate-700">Filtrer les entreprises</h2>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-500">Statut</span>
            <div className="flex flex-wrap gap-1.5">
              <Link
                href={statusHref(undefined)}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold border transition-colors ${
                  !filters.status ? "bg-slate-800 text-white border-slate-800" : "border-black/15 text-slate-600 hover:bg-slate-50"
                }`}
              >
                Tous
              </Link>
              {pipelineStatusOrder.map((s) => {
                const solid = pipelineStatusSolid[s];
                const active = filters.status === s;
                return (
                  <Link
                    key={s}
                    href={statusHref(s)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold border transition-colors ${
                      active ? `${solid.bg} ${solid.text} border-transparent shadow-sm` : "border-black/15 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {pipelineStatusLabels[s]}
                  </Link>
                );
              })}
            </div>
          </div>

          <form action="/pipeline" className="flex flex-col gap-3">
            {filters.status && <input type="hidden" name="status" value={filters.status} />}
            <input name="q" defaultValue={filters.q} placeholder="Rechercher…" className={input} />
            <select name="sector" defaultValue={filters.sector ?? ""} className={input}>
              <option value="">Tous les secteurs</option>
              {sectors.map((s) => (
                <option key={s.sector} value={s.sector ?? ""}>{s.sector} ({s._count})</option>
              ))}
            </select>
            <select name="dept" defaultValue={filters.dept ?? ""} className={input}>
              <option value="">Tous les départements</option>
              {depts.map((d) => (
                <option key={d.department} value={d.department ?? ""}>{d.department}</option>
              ))}
            </select>
            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-500">Score</span>
              <input name="scoreMin" type="number" min={0} max={100} defaultValue={filters.scoreMin} placeholder="min" className={`${input} w-full`} />
              <span className="text-slate-400">–</span>
              <input name="scoreMax" type="number" min={0} max={100} defaultValue={filters.scoreMax} placeholder="max" className={`${input} w-full`} />
            </div>
            <input name="phoneQuery" defaultValue={filters.phoneQuery} placeholder="Numéro de téléphone" className={input} />
            {users.length > 0 && (
              <select name="assignedTo" defaultValue={filters.assignedTo ?? ""} className={input}>
                <option value="">Assigné : tous</option>
                <option value="unassigned">Non assigné</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            )}
            <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">Filtrer</button>
            {hasFilters && (
              <Link href="/pipeline" className="text-sm text-slate-600 underline text-center">Réinitialiser</Link>
            )}
          </form>
        </aside>

        <div className="flex-1 min-w-0">
          <KanbanBoard companies={cards} totals={totalByStatus} perColumn={PER_COLUMN} />
        </div>
      </div>
    </div>
  );
}

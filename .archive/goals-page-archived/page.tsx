import Link from "next/link";
import { addMonths, addWeeks, format, subMonths, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { createGoal, deleteGoal } from "@/app/actions";
import { goalsWithProgress, metricOptions } from "@/lib/goals";
import { GoalBars } from "@/components/GoalBars";

export const dynamic = "force-dynamic";

export default async function GoalsPage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string; date?: string }>;
}) {
  const { p, date } = await searchParams;
  const isMonth = p === "month";
  const period = isMonth ? "MONTH" : "WEEK";
  const parsed = date ? new Date(date) : new Date();
  const anchor = Number.isNaN(parsed.getTime()) ? new Date() : parsed;

  const { start, end, goals } = await goalsWithProgress(period, anchor);

  const q = (d: Date) => `/goals?p=${isMonth ? "month" : "week"}&date=${format(d, "yyyy-MM-dd")}`;
  const prev = isMonth ? subMonths(start, 1) : subWeeks(start, 1);
  const next = isMonth ? addMonths(start, 1) : addWeeks(start, 1);
  const label = isMonth
    ? format(start, "MMMM yyyy", { locale: fr })
    : `${format(start, "d MMM", { locale: fr })} – ${format(end, "d MMM yyyy", { locale: fr })}`;

  const input = "border border-black/15 rounded-md px-3 py-2 text-sm";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Objectifs</h1>
        <p className="text-sm text-slate-500">
          Les objectifs se répètent chaque {isMonth ? "mois" : "semaine"} ; la progression est calculée automatiquement.
        </p>
      </div>

      <div className="flex gap-2 text-sm border-b border-black/10">
        {[
          { key: "week", label: "Semaine" },
          { key: "month", label: "Mois" },
        ].map((t) => (
          <Link
            key={t.key}
            href={`/goals?p=${t.key}`}
            className={`px-4 py-2 -mb-px border-b-2 transition-colors ${
              (t.key === "month") === isMonth
                ? "border-blue-950 font-medium text-blue-950"
                : "border-transparent text-slate-500 hover:text-slate-900"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      <div className="flex items-center gap-2 text-sm">
        <Link href={q(prev)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">←</Link>
        <Link href={`/goals?p=${isMonth ? "month" : "week"}`} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">
          {isMonth ? "Ce mois-ci" : "Cette semaine"}
        </Link>
        <Link href={q(next)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">→</Link>
        <span className="text-slate-600 capitalize ml-2">{label}</span>
      </div>

      <section className="rounded-lg border border-black/10 bg-white p-5">
        {goals.length === 0 ? (
          <p className="text-sm text-slate-500">Aucun objectif {isMonth ? "mensuel" : "hebdomadaire"} pour le moment.</p>
        ) : (
          <GoalBars goals={goals}>
            {(g) => (
              <form action={deleteGoal.bind(null, g.id)}>
                <button className="text-xs text-red-600 hover:underline">Suppr.</button>
              </form>
            )}
          </GoalBars>
        )}
      </section>

      <form action={createGoal} className="rounded-lg border border-black/10 p-5 flex flex-wrap gap-2 items-end">
        <input type="hidden" name="period" value={period} />
        <label className="flex flex-col gap-1 text-xs flex-1 min-w-[220px]">
          <span className="font-medium text-slate-700">Objectif {isMonth ? "du mois" : "de la semaine"}</span>
          <select name="metric" className={input}>
            {metricOptions().map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-slate-700">Cible</span>
          <input type="number" name="target" min={1} defaultValue={10} required className={`${input} w-24`} />
        </label>
        <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 h-[38px] hover:bg-blue-900">Ajouter</button>
      </form>
    </div>
  );
}

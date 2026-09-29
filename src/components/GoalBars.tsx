import { metricLabel } from "@/lib/goals";

export type GoalRow = { id: string; metric: string; target: number; value: number };

/** Rouge sous 50%, orange de 50 à 80%, vert clair jusqu'à juste avant 100%, vert foncé à 100%. */
function barColor(pct: number) {
  if (pct >= 100) return "bg-emerald-700";
  if (pct >= 80) return "bg-emerald-400";
  if (pct >= 50) return "bg-orange-400";
  return "bg-red-500";
}

export function GoalBars({ goals, children }: { goals: GoalRow[]; children?: (goal: GoalRow) => React.ReactNode }) {
  return (
    <ul className="flex flex-col gap-4">
      {goals.map((g) => {
        const pct = Math.min(100, Math.round((g.value / g.target) * 100));
        const done = g.value >= g.target;
        return (
          <li key={g.id}>
            <div className="flex items-center justify-between text-sm mb-1.5">
              <span className="font-medium">{metricLabel(g.metric)}</span>
              <span className="flex items-center gap-3">
                <span className={done ? "text-emerald-700 font-medium" : "text-slate-600"}>
                  {g.value} / {g.target} {done && "✓"}
                </span>
                {children?.(g)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className={`h-full rounded-full transition-all ${barColor(pct)}`} style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

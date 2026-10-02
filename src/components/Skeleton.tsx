/** Squelettes affichés pendant le chargement d'une page : la mise en page apparaît tout de suite, le contenu la remplit ensuite. */
const bar = "animate-pulse rounded-md bg-slate-200/80";

export function Bar({ className = "" }: { className?: string }) {
  return <div className={`${bar} ${className}`} />;
}

export function SkeletonShell({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="flex flex-col gap-6">
      <span className="sr-only">Chargement…</span>
      {title ? <h1 className="text-2xl font-semibold tracking-tight text-slate-300">{title}</h1> : <Bar className="h-8 w-56" />}
      {children}
    </div>
  );
}

export function CardsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-4">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white shadow-sm p-5">
          <Bar className="h-5 w-40" />
          <Bar className="h-4 w-full" />
          <Bar className="h-4 w-4/5" />
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      <div className="flex gap-4 border-b border-slate-200 bg-slate-50 px-4 py-3">
        {[28, 12, 16, 10, 12, 14].map((w, i) => (
          <Bar key={i} className="h-4" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-slate-100 px-4 py-3.5 last:border-0">
          <Bar className="h-4 w-4" />
          <Bar className="h-4 w-48" />
          <Bar className="h-4 w-28" />
          <Bar className="h-4 w-36" />
          <Bar className="ml-auto h-6 w-24 rounded-full" />
        </div>
      ))}
    </div>
  );
}

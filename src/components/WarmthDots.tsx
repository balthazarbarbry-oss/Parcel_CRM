import { Flame } from "lucide-react";

/** Chaleur d'un client à recontacter : 5 flammes, pleines jusqu'à sa note (1 tiède, 5 très chaud) ; « à noter » sans note. */
export function WarmthDots({ value, className = "" }: { value: number | null | undefined; className?: string }) {
  if (!value) return <span className={`shrink-0 text-xs italic text-slate-400 ${className}`}>chaleur à noter</span>;
  return (
    <span className={`inline-flex shrink-0 items-center gap-px ${className}`} role="img" aria-label={`Chaleur ${value} sur 5`} title={`Chaleur ${value}/5`} data-warmth={value}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Flame key={i} aria-hidden className={`h-3.5 w-3.5 ${i <= value ? "fill-current text-slate-800" : "text-slate-300"}`} />
      ))}
    </span>
  );
}

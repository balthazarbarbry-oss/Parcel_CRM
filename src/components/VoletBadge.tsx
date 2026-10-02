import { voletColors, voletSolid, voletLabels } from "@/lib/labels";
import type { Volet } from "@/generated/prisma";

export function VoletBadge({ volet, className = "" }: { volet: Volet; className?: string }) {
  const c = voletSolid[volet];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full ${c.bg} ${c.text} text-sm font-bold px-3 py-1.5 shadow-sm ring-1 ring-slate-900/5 ${className}`}>
      <span className="h-2 w-2 rounded-full bg-white/80" />
      {voletLabels[volet]}
    </span>
  );
}

export function VoletDot({ volet, className = "" }: { volet: Volet; className?: string }) {
  return (
    <span
      title={voletLabels[volet]}
      aria-label={voletLabels[volet]}
      className={`inline-block h-2.5 w-2.5 rounded-full shrink-0 ${voletColors[volet].dot} ${className}`}
    />
  );
}

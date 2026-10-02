import { followUpColor } from "@/lib/followUps";

export function FollowUpBadge({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span
      title={`Relance ${n}`}
      aria-label={`Relance ${n}`}
      className={`inline-flex items-center justify-center h-5 min-w-5 px-1 shrink-0 rounded-full text-white text-xs font-bold ${followUpColor(n)}`}
    >
      {n}
    </span>
  );
}

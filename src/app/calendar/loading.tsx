import { Bar, SkeletonShell } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell title="Calendrier">
      <div className="grid grid-cols-7 gap-3">
        {Array.from({ length: 7 }, (_, i) => (
          <Bar key={i} className="h-72" />
        ))}
      </div>
    </SkeletonShell>
  );
}

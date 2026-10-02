import { Bar, CardsSkeleton, SkeletonShell } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell title="À faire aujourd'hui">
      <Bar className="h-9 w-80" />
      <CardsSkeleton rows={3} />
    </SkeletonShell>
  );
}

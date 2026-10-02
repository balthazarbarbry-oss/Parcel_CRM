import { Bar, CardsSkeleton, SkeletonShell } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell>
      <Bar className="h-5 w-72" />
      <div className="flex gap-2">
        <Bar className="h-10 w-24 rounded-full" />
        <Bar className="h-10 w-32 rounded-full" />
        <Bar className="h-10 w-28 rounded-full" />
      </div>
      <Bar className="h-14 w-full" />
      <CardsSkeleton rows={2} />
    </SkeletonShell>
  );
}

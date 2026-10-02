import { Bar, SkeletonShell, TableSkeleton } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell title="Entreprises">
      <Bar className="h-11 w-full" />
      <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <Bar className="hidden h-96 lg:block" />
        <TableSkeleton />
      </div>
    </SkeletonShell>
  );
}

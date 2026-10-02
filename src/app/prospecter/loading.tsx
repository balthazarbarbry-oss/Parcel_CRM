import { Bar, SkeletonShell } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell title="Prospecter">
      <Bar className="h-4 w-full" />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Bar className="h-96" />
        <div className="flex flex-col gap-4">
          <Bar className="h-40" />
          <Bar className="h-48" />
        </div>
      </div>
    </SkeletonShell>
  );
}

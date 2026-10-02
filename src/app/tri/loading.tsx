import { Bar, SkeletonShell } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell title="Tri">
      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <Bar className="h-96" />
        <Bar className="mx-auto h-96 w-full max-w-2xl" />
      </div>
    </SkeletonShell>
  );
}

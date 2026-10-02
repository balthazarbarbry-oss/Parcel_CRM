import { CardsSkeleton, SkeletonShell } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell title="Suivi">
      <CardsSkeleton rows={3} />
    </SkeletonShell>
  );
}

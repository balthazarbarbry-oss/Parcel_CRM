import { CardsSkeleton, SkeletonShell } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell title="Historique">
      <CardsSkeleton rows={4} />
    </SkeletonShell>
  );
}

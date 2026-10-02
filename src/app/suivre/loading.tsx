import { CardsSkeleton, SkeletonShell } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell title="Clients">
      <CardsSkeleton rows={3} />
    </SkeletonShell>
  );
}

import { CardsSkeleton, SkeletonShell } from "@/components/Skeleton";

export default function Loading() {
  return (
    <SkeletonShell title="Qualité des fiches">
      <CardsSkeleton rows={3} />
    </SkeletonShell>
  );
}

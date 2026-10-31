import { CardsSkeleton, SkeletonShell } from "@/components/Skeleton";

/** Toute page sans squelette propre : la mise en page répond tout de suite au clic, le contenu arrive ensuite. */
export default function Loading() {
  return (
    <SkeletonShell>
      <CardsSkeleton rows={3} />
    </SkeletonShell>
  );
}

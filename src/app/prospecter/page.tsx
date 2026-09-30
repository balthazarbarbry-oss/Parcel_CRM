import { CockpitPage } from "@/components/CockpitPage";

export const dynamic = "force-dynamic";

export default function ProspecterPage({ searchParams }: { searchParams: Promise<{ canal?: string; who?: string; focus?: string; session?: string }> }) {
  return <CockpitPage mode="prospect" searchParams={searchParams} />;
}

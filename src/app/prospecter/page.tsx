import { CockpitPage } from "@/components/CockpitPage";

export const metadata = { title: "Prospecter" };

// Envoi de mails depuis cette page (pièces jointes lourdes comprises) : jusqu'à 60 secondes.
export const maxDuration = 60;

export const dynamic = "force-dynamic";

export default function ProspecterPage({ searchParams }: { searchParams: Promise<{ canal?: string; who?: string; focus?: string; session?: string }> }) {
  return <CockpitPage mode="prospect" searchParams={searchParams} />;
}

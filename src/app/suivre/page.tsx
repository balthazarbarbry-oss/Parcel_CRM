import { CockpitPage } from "@/components/CockpitPage";
import { FollowOverview } from "@/components/FollowOverview";
import { rollOverdueDaily } from "@/lib/rollover";

export const metadata = { title: "Clients" };

// Envoi de mails depuis cette page (pièces jointes lourdes comprises) : jusqu'à 60 secondes.
export const maxDuration = 60;

export const dynamic = "force-dynamic";

/**
 * « Suivre » : les clients de « Call de démo planifié » jusqu'au déploiement (ils ne sont plus dans « Prospecter »).
 * La page montre où en est chaque client et ce qui est à traiter ; « Traiter » ouvre le cockpit sur l'action à faire (?canal=…).
 */
export default async function SuivrePage({ searchParams }: { searchParams: Promise<{ canal?: string; who?: string; focus?: string }> }) {
  const sp = await searchParams;
  // Pipeline : les tâches en retard sont ramenées à aujourd'hui (une fois par jour).
  await rollOverdueDaily();
  if (sp.canal) return <CockpitPage mode="follow" searchParams={searchParams} />;
  return <FollowOverview />;
}

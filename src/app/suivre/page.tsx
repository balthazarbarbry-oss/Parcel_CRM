import { CockpitPage } from "@/components/CockpitPage";
import { FollowOverview } from "@/components/FollowOverview";

export const dynamic = "force-dynamic";

/**
 * « Suivre » : les clients de « Call de démo planifié » jusqu'au déploiement (ils ne sont plus dans « Prospecter »).
 * La page montre directement tous les clients par étape ; « Traiter maintenant » ouvre le cockpit sur l'action à faire (?canal=…).
 */
export default async function SuivrePage({ searchParams }: { searchParams: Promise<{ canal?: string; who?: string; focus?: string; vue?: string }> }) {
  const sp = await searchParams;
  if (sp.canal) return <CockpitPage mode="follow" searchParams={searchParams} />;
  return <FollowOverview />;
}

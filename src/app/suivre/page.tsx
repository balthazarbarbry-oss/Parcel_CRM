import { CockpitPage } from "@/components/CockpitPage";
import { FollowOverview } from "@/components/FollowOverview";

export const dynamic = "force-dynamic";

/**
 * « Suivre » : les clients de « Call de démo planifié » jusqu'au déploiement (ils ne sont plus dans « Prospecter »).
 * Par défaut, leur file de travail du jour (appels, mails, LinkedIn) ; « Tous les clients » donne la vue d'ensemble par étape.
 */
export default async function SuivrePage({ searchParams }: { searchParams: Promise<{ canal?: string; who?: string; focus?: string; vue?: string }> }) {
  const sp = await searchParams;
  if (sp.vue === "tous") return <FollowOverview searchParams={searchParams} />;
  return <CockpitPage mode="follow" searchParams={searchParams} />;
}

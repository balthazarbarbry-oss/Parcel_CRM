import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/currentUser";
import { IN_PIPELINE } from "@/lib/companyFilters";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { pipelineStatusLabels, pipelineStatusSolid } from "@/lib/labels";
import { PnlSimulator } from "@/components/PnlSimulator";
import { SpaceNav } from "@/components/SpaceNav";


/** Clients qui peuvent payer : ceux en suivi, sauf « Chaud à recontacter » et « En veille » (pas le moment, rien à facturer). */
const PNL_STATUSES = FOLLOW_STATUSES.filter((s) => s !== "STANDBY" && s !== "DORMANT");
export const metadata = { title: "P&L" };

export const dynamic = "force-dynamic";

/** P&L organique simulé à partir des clients de la page Clients (Call de démo planifié → Déployé), mois par mois depuis octobre 2026. Réservé aux administrateurs. */
export default async function PnlPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.role === "RESTRICTED") redirect("/");
  const companies = await prisma.company.findMany({
    where: { AND: [{ status: { in: PNL_STATUSES } }, IN_PIPELINE] },
    select: { id: true, name: true, status: true, monthlyPrice: true, billingStart: true },
    orderBy: { name: "asc" },
  });
  // Les statuts dans l'ordre de la page Clients, le plus avancé en dernier.
  const groups = PNL_STATUSES.map((s) => ({ status: s, label: pipelineStatusLabels[s], className: `${pipelineStatusSolid[s].bg} ${pipelineStatusSolid[s].text}` }));
  return (
    <div>
      <div className="mx-auto flex max-w-[1400px] flex-col gap-5">
        <SpaceNav space="pilotage" />
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">P&amp;L</h1>
          <p className="text-sm text-slate-500">
            Simulation du chiffre d&apos;affaires organique, mois par mois depuis octobre 2026, à partir des clients de la page Clients : un tarif mensuel et un premier mois payé par client.
          </p>
        </header>
        <PnlSimulator rows={companies} groups={groups} />
      </div>
    </div>
  );
}

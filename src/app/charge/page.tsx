import { redirect } from "next/navigation";
import { currentUser } from "@/lib/currentUser";
import { workload } from "@/lib/workload";
import { pageTitle, toolPageInner, toolPageOuter } from "@/lib/ui";
import { SpaceNav } from "@/components/SpaceNav";
import { WorkloadView } from "@/components/WorkloadView";

export const metadata = { title: "Charge" };

export const dynamic = "force-dynamic";

/** Pilotage › Charge : ce qui part et ce qu'il y aura à faire les prochaines semaines (lib/workload). */
export default async function ChargePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const admin = user.role !== "RESTRICTED";
  const data = await workload();
  // Accès restreint : sa propre charge seulement.
  const view = admin ? data : { ...data, people: data.people.filter((p) => p.id === user.uid), team: data.byPerson[user.uid] ?? data.team };
  return (
    <div className={toolPageOuter}>
      <div className={`${toolPageInner} flex flex-col gap-5 pb-10`}>
        <SpaceNav space="pilotage" admin={admin} />
        <div className="flex flex-col gap-1">
          <h1 className={pageTitle}>Charge</h1>
          <p className="text-sm text-slate-500">Les fiches qui partent et les mails, appels et messages à faire chaque jour. Survole un graphique pour le détail, « Chiffres » pour le tableau.</p>
        </div>
        <WorkloadView data={view} me={user.uid} />
      </div>
    </div>
  );
}

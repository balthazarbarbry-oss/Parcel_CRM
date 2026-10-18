import { sendMondayReport } from "@/lib/reports";
import { runCron } from "@/lib/cron";
import { settleSubjectTest } from "@/lib/subjectTest";

export const dynamic = "force-dynamic";

/** Rapport du lundi matin (vercel.json) : un mail d'équipe depuis la boîte Gmail choisie (Gestion › Cycle de vente). */
export async function GET(request: Request) {
  return runCron(request, "rapport du lundi", async () => {
    // Test d'objets : le meilleur objet est gardé s'il y a assez d'envois (avant le rapport, qui affiche le résultat).
    const winner = await settleSubjectTest();
    return { ...(await sendMondayReport()), winner };
  });
}

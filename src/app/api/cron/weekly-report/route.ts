import { isSmtpConfigured, sendMail } from "@/lib/mail";
import { buildMondayReports } from "@/lib/reports";
import { runCron } from "@/lib/cron";
import { settleSubjectTest } from "@/lib/subjectTest";

export const dynamic = "force-dynamic";

/** Rapport du lundi matin (vercel.json) : à chacun sa semaine passée et ses objectifs, l'équipe en plus pour les administrateurs. */
export async function GET(request: Request) {
  return runCron(request, "rapport du lundi", async () => {
    // Test d'objets : le meilleur objet est gardé s'il y a assez d'envois (avant le rapport, qui affiche le résultat).
    const winner = await settleSubjectTest();
    if (!isSmtpConfigured()) return { skipped: "SMTP non configuré", winner };
    const reports = await buildMondayReports();
    if (!reports.length) return { skipped: "Aucun utilisateur avec une adresse email" };
    for (const r of reports) await sendMail({ to: r.to, ...r.report });
    return { sent: reports.length, winner };
  });
}

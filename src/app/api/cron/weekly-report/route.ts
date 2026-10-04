import { prisma } from "@/lib/prisma";
import { isSmtpConfigured, sendMail } from "@/lib/mail";
import { buildWeeklyReportText } from "@/lib/weeklyReport";
import { runCron } from "@/lib/cron";

export const dynamic = "force-dynamic";

/** Rapport de la semaine, envoyé le vendredi à toute l'équipe (vercel.json). */
export async function GET(request: Request) {
  return runCron(request, "rapport hebdomadaire", async () => {
    if (!isSmtpConfigured()) return { skipped: "SMTP non configuré" };
    const recipients = await prisma.user.findMany({ where: { email: { not: null } }, select: { email: true } });
    const to = recipients.map((r) => r.email).filter((e): e is string => Boolean(e));
    if (to.length === 0) return { skipped: "Aucun utilisateur avec une adresse email" };
    const { subject, text } = await buildWeeklyReportText();
    await sendMail({ to: to.join(","), subject, text });
    return { sent: to.length };
  });
}

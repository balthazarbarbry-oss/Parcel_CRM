import { prisma } from "@/lib/prisma";
import { isSmtpConfigured, sendMail } from "@/lib/mail";
import { buildWeeklyReportText } from "@/lib/weeklyReport";

export const dynamic = "force-dynamic";

// Le plan Vercel Hobby limite les Cron Jobs à un seul déclenchement par jour : le cron est donc
// programmé une fois, à 12h UTC (= 14h à Paris en heure d'été). En heure d'hiver (novembre-mars),
// 12h UTC correspond à 13h à Paris — décalage d'une heure inévitable sans plan Pro (qui permettrait
// un cron plus précis ou plusieurs déclenchements pour vérifier l'heure locale exacte).
export async function GET(request: Request) {
  if (process.env.CRON_SECRET) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      return Response.json({ error: "Non autorisé" }, { status: 401 });
    }
  }

  if (!isSmtpConfigured()) {
    return Response.json({ skipped: true, reason: "SMTP non configuré" });
  }

  const recipients = await prisma.user.findMany({ where: { email: { not: null } }, select: { email: true } });
  const to = recipients.map((r) => r.email).filter((e): e is string => Boolean(e));
  if (to.length === 0) {
    return Response.json({ skipped: true, reason: "Aucun utilisateur avec une adresse email configurée" });
  }

  const { subject, text } = await buildWeeklyReportText();
  await sendMail({ to: to.join(","), subject, text });

  return Response.json({ sent: true, to });
}

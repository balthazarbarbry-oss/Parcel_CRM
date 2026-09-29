import { prisma } from "@/lib/prisma";
import { isSmtpConfigured, sendMail } from "@/lib/mail";
import { buildWeeklyReportText } from "@/lib/weeklyReport";

export const dynamic = "force-dynamic";

// Vercel Cron déclenche cette route en UTC ; on vérifie ici l'heure locale (Europe/Paris,
// forcée process-wide dans instrumentation.ts) pour n'envoyer qu'à 14h heure de Paris,
// que ce soit l'heure d'été ou d'hiver. Programmer le cron à 12h ET 13h UTC pour couvrir les deux cas.
export async function GET(request: Request) {
  if (process.env.CRON_SECRET) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
      return Response.json({ error: "Non autorisé" }, { status: 401 });
    }
  }

  if (new Date().getHours() !== 14) {
    return Response.json({ skipped: true, reason: "Pas encore 14h heure de Paris" });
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

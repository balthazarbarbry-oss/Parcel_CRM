import { prisma } from "@/lib/prisma";
import { isSmtpConfigured, sendMail } from "@/lib/mail";

const lastSent = new Map<string, number>();
const QUIET_MS = 30 * 60_000;

/**
 * Prévient les administrateurs par mail d'une panne (erreur serveur, synchro ou tâche planifiée en échec).
 * Toujours écrit dans les journaux ; un même sujet n'est envoyé qu'une fois par demi-heure.
 * ponytail: limite par instance du serveur (mémoire), une table d'alertes si les doublons gênent.
 */
export async function alertAdmins(subject: string, detail: string) {
  console.error(`[alerte] ${subject}\n${detail}`);
  if (!isSmtpConfigured() || process.env.NODE_ENV !== "production") return;
  const key = subject.slice(0, 160);
  if (Date.now() - (lastSent.get(key) ?? 0) < QUIET_MS) return;
  lastSent.set(key, Date.now());
  try {
    const admins = await prisma.user.findMany({ where: { role: "ADMIN", email: { not: null } }, select: { email: true } });
    const to = admins.map((a) => a.email).filter(Boolean).join(",");
    if (to) await sendMail({ to, subject: `[CRM] ${subject}`, text: `${detail}\n\n(Même alerte au plus une fois par demi-heure.)` });
  } catch (e) {
    console.error("[alerte] envoi impossible", e);
  }
}

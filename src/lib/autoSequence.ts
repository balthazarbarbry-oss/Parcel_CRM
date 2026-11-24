import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { runAs } from "@/lib/currentUser";
import { sendProspectMail } from "@/lib/mailDraft";
import { personalizeCompany } from "@/lib/pitchVars";
import { IN_PIPELINE, RATED } from "@/lib/companyFilters";
import { workday, addWorkdays } from "@/lib/dates";
import { eligibleFor, pickForChannel } from "@/lib/contactPlan";
import { getGoogleAccount, hasGmailAccess } from "@/lib/google";
import type { UserRole } from "@/generated/prisma";

/**
 * Séquence automatique des petits Shopify (Tier 3, boutique Shopify, cycle pas démarré) : trois mails du playbook, envoyés chaque matin de semaine depuis
 * le Gmail du responsable de la fiche (ou la boîte choisie pour les fiches sans responsable), sans temps commercial :
 *   1. « Mail 1 · Premier contact · Petit marchand Shopify » (essai de l'application sur thème brouillon),
 *   2. « Mail 2 · Relance 1 · Shopify » 5 jours ouvrés plus tard, dans le même fil,
 *   3. « Mail 3 · Relance 3 · Clôture élégante » 10 jours ouvrés plus tard.
 * Arrêt dès que le prospect répond (la réponse arrive dans le cockpit du responsable), change de statut, quitte le Tier 3 ou entre dans le cycle de prospection.
 * Jamais plus de DAILY_CAP mails par boîte et par jour ; un mail qui garderait un crochet à compléter n'est pas envoyé.
 * Désactivée tant qu'un administrateur ne l'a pas activée (Gestion › Cycle de vente).
 */
export const AUTO_SEQUENCE_KEY = "auto-sequence";
export const AUTO_SENDER_KEY = "auto-sequence-sender";
export const DAILY_CAP = 30;
const STEPS = [
  { id: "seed-playbook-09", name: "Mail 1 · Premier contact · Petit marchand Shopify", gapDays: 5 },
  { id: "seed-playbook-23", name: "Mail 2 · Relance 1 · Shopify", gapDays: 10 },
  { id: "seed-playbook-27", name: "Mail 3 · Relance 3 · Clôture élégante", gapDays: 0 },
] as const;
export const AUTO_STEPS = STEPS.length;
/** Consigne de la tâche (terminée) qui garde la trace de chaque mail automatique. */
export const AUTO_NOTE = "Séquence automatique (petits Shopify)";

export async function autoSequenceEnabled() {
  return (await prisma.setting.findUnique({ where: { key: AUTO_SEQUENCE_KEY } }))?.value === "on";
}

/** Fiches de la séquence : petits Shopify (Tier 3) en prospection, classées, pas en pause, que personne ne prospecte à la main. */
export const AUTO_WHERE = { AND: [IN_PIPELINE, RATED, { tier: "T3", cms: "SHOPIFY" as const, cycleStartedAt: null, status: { in: ["TO_CONTACT" as const, "TO_CALL" as const] } }] };

type Report = { sent: number; stopped: number; skipped: Record<string, number> };

export async function runAutoSequence(now = new Date()): Promise<Report | "désactivée"> {
  if (!(await autoSequenceEnabled())) return "désactivée";
  const report: Report = { sent: 0, stopped: 0, skipped: {} };
  const skip = (why: string) => (report.skipped[why] = (report.skipped[why] ?? 0) + 1);

  // Arrêts : réponse reçue depuis le premier envoi, ou fiche sortie de la séquence (statut, niveau, CMS).
  const running = await prisma.company.findMany({ where: { autoStep: { gt: 0 }, autoNextAt: { not: null } }, select: { id: true, autoStartedAt: true, tier: true, cms: true, status: true, cycleStartedAt: true } });
  for (const c of running) {
    const replied = c.autoStartedAt && (await prisma.interaction.count({ where: { companyId: c.id, subject: "Réponse reçue", date: { gte: c.autoStartedAt } } })) > 0;
    if (replied || c.tier !== "T3" || c.cycleStartedAt || c.cms !== "SHOPIFY" || !["TO_CONTACT", "TO_CALL"].includes(c.status)) {
      await prisma.company.update({ where: { id: c.id }, data: { autoNextAt: null } });
      report.stopped++;
    }
  }

  const fallbackSender = (await prisma.setting.findUnique({ where: { key: AUTO_SENDER_KEY } }))?.value ?? null;
  const due = await prisma.company.findMany({
    where: {
      autoStep: { lt: STEPS.length },
      AND: [...AUTO_WHERE.AND, { OR: [{ snoozedUntil: null }, { snoozedUntil: { lt: now } }] }, { OR: [{ autoStep: 0 }, { autoNextAt: { lte: now } }] }],
    },
    include: { contacts: true },
    orderBy: [{ autoStep: "desc" }, { createdAt: "asc" }],
    take: 500,
  });
  const templates = await prisma.emailTemplate.findMany({ where: { OR: STEPS.map((s) => ({ OR: [{ id: s.id }, { name: s.name, channel: "EMAIL" as const }] })) }, select: { id: true, name: true } });
  const sentBy = new Map<string, number>();
  type Sender = { id: string; name: string; displayName: string; role: UserRole };
  const users = new Map<string, Sender | null>();

  for (const c of due) {
    const senderId = c.assignedToId ?? fallbackSender;
    if (!senderId) {
      skip("sans responsable ni boîte par défaut");
      continue;
    }
    if ((sentBy.get(senderId) ?? 0) >= DAILY_CAP) {
      skip("limite du jour atteinte pour la boîte");
      continue;
    }
    if (!users.has(senderId)) {
      const u = await prisma.user.findUnique({ where: { id: senderId }, select: { id: true, name: true, displayName: true, role: true } });
      const account = u ? await getGoogleAccount(u.id, "MAIL") : null;
      users.set(senderId, u && hasGmailAccess(account) ? u : null);
    }
    const sender = users.get(senderId);
    if (!sender) {
      skip("Gmail de l'expéditeur non connecté");
      continue;
    }
    const contact = pickForChannel(c.contacts.filter((k) => eligibleFor(k, "EMAIL")), "EMAIL");
    if (!contact) {
      skip("aucune adresse mail");
      continue;
    }
    const step = STEPS[c.autoStep];
    const template = templates.find((t) => t.id === step.id) ?? templates.find((t) => t.name === step.name);
    if (!template) {
      skip("modèle introuvable");
      continue;
    }
    // Les crochets à observer ([CATÉGORIE]…) se remplissent d'après le site avant le premier envoi.
    if (!c.pitchAt) await personalizeCompany(c.id).catch(() => null);
    const res = await runAs(sender, () => sendProspectMail({ companyId: c.id, contactId: contact.id, templateId: template.id, thread: c.autoStep > 0 }));
    if (!res.ok) {
      skip(res.error.startsWith("À compléter") ? "crochet à compléter (site illisible ou variable manquante)" : "envoi refusé par Gmail");
      continue;
    }
    sentBy.set(senderId, (sentBy.get(senderId) ?? 0) + 1);
    report.sent++;
    const next = step.gapDays ? workday(addWorkdays(now, step.gapDays)) : null;
    if (next) next.setHours(8, 0, 0, 0);
    const entryId = randomUUID();
    await prisma.$transaction([
      prisma.company.update({
        where: { id: c.id },
        data: { autoStep: c.autoStep + 1, autoStartedAt: c.autoStartedAt ?? now, autoNextAt: next, firstContactDate: c.firstContactDate ?? now },
      }),
      prisma.calendarEntry.create({
        data: { id: entryId, companyId: c.id, contactId: contact.id, ownerId: null, type: "EMAIL", date: now, status: "DONE", completedAt: now, outcome: "SENT", notes: AUTO_NOTE, volet: "SALES" },
      }),
      // Historique : au nom de l'expéditeur (sa boîte), sans compter comme un envoi de sa main ; rattaché à sa tâche (pas de seconde ligne
      // « Email fait » sans personne).
      prisma.interaction.create({
        data: {
          companyId: c.id,
          contactId: contact.id,
          type: "EMAIL",
          subject: res.subject,
          content: `Mail automatique ${c.autoStep + 1}/${STEPS.length} (petits Shopify) envoyé à ${res.to} — « ${res.subject} »`,
          authorName: sender.displayName,
          calendarEntryId: entryId,
          date: now,
        },
      }),
    ]);
  }
  return report;
}

/** Chiffres de la séquence pour Gestion et la page Semaine. */
export async function autoSequenceStats(since: Date) {
  const [eligible, running, done, sent, replies] = await Promise.all([
    prisma.company.count({ where: { ...AUTO_WHERE, autoStep: 0 } }),
    prisma.company.count({ where: { autoStep: { gt: 0 }, autoNextAt: { not: null } } }),
    prisma.company.count({ where: { autoStep: { gt: 0 }, autoNextAt: null } }),
    prisma.calendarEntry.count({ where: { notes: AUTO_NOTE, completedAt: { gte: since } } }),
    prisma.interaction.count({ where: { subject: "Réponse reçue", date: { gte: since }, company: { autoStep: { gt: 0 } } } }),
  ]);
  return { eligible, running, done, sent, replies };
}

import { findMissingDeciders } from "@/lib/decider";
import { personalizeDueMails } from "@/lib/pitchVars";
import { runAutoSequence } from "@/lib/autoSequence";
import { refreshTiers } from "@/lib/tier";
import { prisma } from "@/lib/prisma";
import { runAs } from "@/lib/currentUser";
import { syncMailbox } from "@/app/actions";
import { ensureDayPlan } from "@/lib/dayPlan";
import { markNoTierReady, startReady } from "@/lib/triExit";
import { dailyAutoMerge } from "@/lib/autoMerge";
import { alertAdmins } from "@/lib/alerts";
import { completeToContact, enrichPending, searchRevenuePending } from "@/lib/enrich";
import { leaveOn, sweepLeaves } from "@/lib/leaves";
import { isOffDay } from "@/lib/dates";
import { isSmtpConfigured, sendMail } from "@/lib/mail";
import { buildDailyDigest, dailyDigestEnabled } from "@/lib/reports";
import { rollOverdue } from "@/lib/rollover";
import { sweepDead } from "@/lib/deadContacts";

// Accessibles au harnais de test (/api/test/action) : aperçus des mails, enrichissement d'un lot.
export { buildDailyDigest, buildMondayReport, sendMondayReport } from "@/lib/reports";
export { fillSessions } from "@/lib/dayPlan";
export { enrichPending, completeToContact, searchRevenue } from "@/lib/enrich";

/**
 * Tâches planifiées, appelées par les routes /api/cron/* (rythmes dans vercel.json) : le CRM tourne seul, même quand personne
 * n'a l'onglet ouvert. Chaque personne est traitée « à son nom » (runAs), et une panne chez l'une ne bloque pas les autres.
 */
async function forEachUser<T>(users: { id: string; name: string; displayName: string; role: "ADMIN" | "RESTRICTED" }[], label: string, job: (u: (typeof users)[number]) => Promise<T>) {
  const out: Record<string, T | string> = {};
  for (const u of users) {
    try {
      out[u.name] = await runAs(u, () => job(u));
    } catch (e) {
      out[u.name] = `échec : ${e instanceof Error ? e.message : String(e)}`;
      await alertAdmins(`${label} en échec pour ${u.displayName}`, e instanceof Error ? (e.stack ?? e.message) : String(e));
    }
  }
  return out;
}

/** Boîtes Gmail connectées : réponses, mails envoyés et rejets traités chaque nuit côté serveur (en journée, par l'onglet ouvert). */
export async function syncAllMailboxes() {
  const accounts = await prisma.googleAccount.findMany({ where: { purpose: "MAIL" }, select: { user: { select: { id: true, name: true, displayName: true, role: true } } } });
  return forEachUser(accounts.map((a) => a.user), "Synchro Gmail", async () => {
    const r = await syncMailbox();
    if (r.status === "error" || r.status === "reconnect") throw new Error(r.message ?? r.status);
    return { replies: r.replies, sent: r.sent, bounces: r.bounces };
  });
}

/** Chaque matin de semaine : tâches en retard ramenées à aujourd'hui, journée de prospection de chacun prête avant son arrivée, doublons sûrs fusionnés. */
export async function morningRoutine() {
  const dead = await sweepDead();
  const rolled = await rollOverdue();
  const leaves = await sweepLeaves();
  // Niveaux A/B/C des fiches modifiées la veille (enrichissement de la nuit, classements du Tri) avant de préparer les journées.
  const tiers = await refreshTiers();
  // Fiches A sans décideur nommé : le dirigeant de l'annuaire devient un contact (le mail d'un A ne part qu'à une personne).
  const deciders = await findMissingDeciders();
  // Mails du cycle du jour (fiches A et B) : personnalisés par l'IA d'après le site avant l'arrivée des commerciaux.
  const personalized = await personalizeDueMails().catch((e) => ({ error: (e as Error).message }));
  // Petits Shopify (niveau C) : séquence automatique de mails depuis le Gmail du responsable, si elle est activée (Gestion › Cycle de vente).
  const autoSequence = isOffDay(new Date()) ? "week-end" : await runAutoSequence().catch((e) => ({ error: (e as Error).message }));
  const users = await prisma.user.findMany({ where: { role: "ADMIN", prospects: true }, select: { id: true, name: true, displayName: true, role: true } });
  const plans = await forEachUser(users, "Préparation de la journée", async (u) => {
    // Ses fiches sans Tier qui ont assez de contacts entrent dans la pipeline (J0 aujourd'hui), avant le plan de la journée.
    await markNoTierReady({ assignedToId: u.id });
    await startReady({ assignedToId: u.id }, u.id);
    const plan = await ensureDayPlan({ uid: u.id, role: u.role });
    return plan ? plan.added : "rien à préparer";
  });
  const merged = await dailyAutoMerge();
  // Notifications déjà apparues : on n'en garde la trace que 60 jours.
  await prisma.seenNotice.deleteMany({ where: { at: { lt: new Date(Date.now() - 60 * 86_400_000) } } });
  // Récap du matin par mail (désactivable dans Gestion › Ma journée), pour qui travaille aujourd'hui.
  const digests: Record<string, string> = {};
  if (isSmtpConfigured() && !isOffDay(new Date())) {
    const people = await prisma.user.findMany({ where: { email: { not: null } }, select: { id: true, name: true, displayName: true, email: true } });
    for (const u of people) {
      if (!(await dailyDigestEnabled(u.id)) || (await leaveOn(u.id, new Date()))) continue;
      try {
        const digest = await buildDailyDigest(u);
        if (digest) await sendMail({ to: u.email!, ...digest });
        digests[u.name] = digest ? "envoyé" : "rien à signaler";
      } catch (e) {
        digests[u.name] = "échec";
        await alertAdmins(`Récap du matin non envoyé à ${u.displayName}`, e instanceof Error ? e.message : String(e));
      }
    }
  }
  return { dead, rolled, leaves, tiers: tiers.changed, deciders, personalized, autoSequence, plans, merged: merged?.removed ?? 0, digests };
}

/** Chaque nuit (vercel.json). */
export async function frequentJobs() {
  const t0 = Date.now();
  // Fiches importées pas encore complétées : la nuit, jusqu'à ~3 minutes, 12 à la fois.
  const mail = await syncAllMailboxes();
  const enriched = await enrichPending({ batch: 12, untilMs: t0 + 180_000 });
  // Puis les fiches « À contacter » : mentions légales et Pappers, avec le temps qui reste (la tâche a 5 minutes en tout).
  const toContact = await completeToContact({ untilMs: t0 + 240_000 }).catch((e) => ({ error: (e as Error).message }));
  // Puis le CA des fiches sans CA (recherche approfondie : site, nom dans le département, annuaire, Pappers).
  const revenue = await searchRevenuePending({ untilMs: t0 + 250_000 }).catch((e) => ({ error: (e as Error).message }));
  return { mail, enriched, toContact, revenue };
}

// Tâches lancées aussi une à une (harnais de test, diagnostic).
export { refreshTiers } from "@/lib/tier";
export { runAutoSequence } from "@/lib/autoSequence";
export { reassignIdle } from "@/lib/reassign";

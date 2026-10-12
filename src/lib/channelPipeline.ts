import type { CalendarEntryType, CompanyRelevance, PipelineStatus } from "@/generated/prisma";
import { type Cadence, channelDays, relanceDelays } from "@/lib/cadence";
import { eligibleFor, type PlanContact } from "@/lib/contactPlan";
import { FOLLOW_UP_DELAYS } from "@/lib/followUps";
import { isProspectStatus, pipelineStatusLabels } from "@/lib/labels";
import { CHANNEL_ENTRY_TYPES, LINKEDIN_MESSAGE_NOTE, LINKEDIN_REQUEST_NOTE, isReplyTask, type Channel } from "@/lib/outcomes";

/**
 * État des lieux de la prospection d'une fiche, canal par canal (mail, appel, LinkedIn) : ce qui est fait, la prochaine tâche, et ce que le CRM
 * fera tout seul ensuite (relances prévues par la cadence, démarrage des canaux pas encore lancés, arrêts automatiques).
 * Fonction pure : elle lit ce que la page de la fiche a déjà chargé et reprend les règles de advanceSequence / scheduleFollowUp (actions.ts).
 */
export type PipelineInput = {
  status: PipelineStatus;
  relevance: CompanyRelevance | null;
  contacts: PlanContact[];
  entries: { type: CalendarEntryType; status: string; date: Date; completedAt: Date | null; followUpNumber: number; notes: string | null; contactId: string | null; id: string }[];
  interactions: { content: string; calendarEntryId: string | null }[];
  cadence: Cadence;
  /** Une adresse mail invalide a été retirée de la fiche : elle attend une nouvelle adresse (voir awaitsAddress). */
  awaitsAddress: boolean;
  /** WhatsApp : canal manuel, ouvert dès qu'un numéro existe ; dates des messages déjà notés sur la fiche. */
  whatsapp: { hasNumber: boolean; sent: Date[] };
};

export type ChannelTone = "blue" | "green" | "amber" | "slate" | "red";
export type ChannelBlock = {
  channel: Channel | "WHATSAPP";
  tone: ChannelTone;
  state: string;
  why: string | null;
  attempts: number;
  last: { at: Date; result: string | null } | null;
  next: { at: Date; label: string; who: string | null } | null;
  /** Ce que le CRM fera tout seul ensuite. */
  auto: string[];
};
export type ChannelPipelineResult = { prospect: boolean; channels: ChannelBlock[]; notes: string[] };

const CHANNELS: Channel[] = ["EMAIL", "LINKEDIN", "CALL"];
export const CHANNEL_TITLE: Record<Channel | "WHATSAPP", string> = { EMAIL: "Mail", LINKEDIN: "LinkedIn", CALL: "Appel", WHATSAPP: "WhatsApp" };
const FIRST: Record<Channel, string> = { EMAIL: "Premier mail", LINKEDIN: "Demande de connexion", CALL: "Premier appel" };
const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Nom de l'étape d'une tâche : premier envoi, relance n°, réponse à traiter… */
export function stepLabel(channel: Channel, e: { followUpNumber: number; notes: string | null }): string {
  if (channel === "EMAIL" && isReplyTask(e.notes)) return "Répondre au prospect";
  if (channel === "LINKEDIN" && e.notes === LINKEDIN_REQUEST_NOTE) return "Demande de connexion";
  if (channel === "LINKEDIN" && e.notes === LINKEDIN_MESSAGE_NOTE) return "Message (demande acceptée)";
  const base = e.followUpNumber > 0 ? `Relance n°${e.followUpNumber}` : FIRST[channel];
  return e.notes && !isReplyTask(e.notes) && e.followUpNumber === 0 && channel !== "LINKEDIN" ? `${base} — ${short(e.notes, 50)}` : base;
}

export function channelPipeline(input: PipelineInput): ChannelPipelineResult {
  const { status, relevance, contacts, cadence } = input;
  const prospect = isProspectStatus(status);
  const inQueue = prospect && relevance !== null && relevance !== "LOW";
  const who = (id: string | null) => contacts.find((c) => c.id === id)?.name ?? null;
  const resultOf = (entryId: string) => {
    const content = input.interactions.find((i) => i.calendarEntryId === entryId)?.content;
    return content ? content.split(" — ")[0] : null;
  };

  const channels: ChannelBlock[] = CHANNELS.map((channel) => {
    const types = CHANNEL_ENTRY_TYPES[channel] as readonly string[];
    const mine = input.entries.filter((e) => types.includes(e.type));
    const done = mine.filter((e) => e.status === "DONE").sort((a, b) => (a.completedAt ?? a.date).getTime() - (b.completedAt ?? b.date).getTime());
    const planned = mine.filter((e) => e.status === "PLANNED").sort((a, b) => a.date.getTime() - b.date.getTime());
    const lastDone = done[done.length - 1];
    const next = planned[0];
    const block: ChannelBlock = {
      channel,
      tone: "slate",
      state: "",
      why: null,
      attempts: done.length,
      last: lastDone ? { at: lastDone.completedAt ?? lastDone.date, result: resultOf(lastDone.id) } : null,
      next: next ? { at: next.date, label: stepLabel(channel, next), who: who(next.contactId) } : null,
      auto: [],
    };

    if (!prospect) {
      block.state = "Prospection terminée";
      block.why = `La fiche est passée en « ${pipelineStatusLabels[status]} » : les relances de prospection ne tournent plus.`;
      return block;
    }
    if (relevance === null) {
      block.state = "Pas dans la file";
      block.tone = "amber";
      block.why = "Fiche non classée : à classer dans Tri avant toute prospection.";
      block.auto = ["La séquence démarre une fois la fiche classée (hors « Peu »)."];
      return block;
    }
    if (relevance === "LOW") {
      block.state = "Hors pipeline";
      block.why = "Pertinence « Peu » : la fiche n'est jamais prospectée.";
      return block;
    }

    const eligible = contacts.some((c) => eligibleFor(c, channel));
    const stoppedAll = contacts.length > 0 && contacts.every((c) => c.stoppedChannels.includes(channel));

    // Une tâche est prévue : le canal est en cours, et le CRM prépare la suite.
    if (next) {
      const reply = channel === "EMAIL" && isReplyTask(next.notes);
      block.state = reply ? "Réponse à traiter" : "En cours";
      block.tone = reply ? "green" : "blue";
      if (reply) {
        block.why = "Le prospect a répondu : les relances de ce canal sont arrêtées.";
        return block;
      }
      const delays = cadence.mode === "cadence" ? relanceDelays(cadence, channel) : (FOLLOW_UP_DELAYS[channel === "EMAIL" ? "EMAIL" : channel === "LINKEDIN" ? "LINKEDIN" : "CALL"] ?? []);
      if (channel === "LINKEDIN" && next.notes === LINKEDIN_REQUEST_NOTE) block.auto.push("Une fois la demande envoyée : message LinkedIn 2 jours ouvrés plus tard (si elle est acceptée).");
      const remaining = delays.slice(next.followUpNumber);
      remaining.forEach((d, i) => block.auto.push(`Relance n°${next.followUpNumber + 1 + i} : ${d} jour${d > 1 ? "s" : ""} ouvré${d > 1 ? "s" : ""} après l'étape précédente.`));
      block.auto.push(remaining.length ? "Une réponse arrête les relances de tous les canaux." : "Dernière étape de ce canal : aucune relance ensuite.");
      return block;
    }

    if (!eligible) {
      if (stoppedAll) {
        block.state = "Arrêté";
        block.why = "Arrêté pour tous les contacts (refus, adresse ou profil invalide, ou « ne plus contacter »).";
      } else if (channel === "EMAIL" && input.awaitsAddress) {
        block.state = "Adresse à renouveler";
        block.tone = "red";
        block.why = "Adresse mail invalide retirée de la fiche : la fiche attend une nouvelle adresse dans Tri › Contacts.";
        block.auto = ["Dès qu'une adresse est saisie dans Tri, le premier mail est planifié le lendemain."];
      } else {
        block.state = "Indisponible";
        block.why = channel === "EMAIL" ? "Aucune adresse mail sur la fiche." : channel === "CALL" ? "Aucun numéro de téléphone sur la fiche." : "Aucun profil LinkedIn ni nom de contact.";
      }
      return block;
    }

    if (done.length) {
      block.state = "Terminé, sans réponse";
      block.why = "Toutes les étapes de ce canal ont été faites.";
      return block;
    }

    // Disponible mais pas encore lancé : démarre tout seul, d'après la cadence de l'équipe.
    block.state = "Pas démarré";
    block.tone = "amber";
    const days = channelDays(cadence, channel);
    if (cadence.mode === "cadence" && !days.length) block.auto = ["Ce canal n'est pas dans la cadence de l'équipe : aucune tâche automatique."];
    else block.auto = [cadence.mode === "cadence" ? `Démarre automatiquement à ${days[0] === 0 ? "J0" : `J+${days[0]}`} de la cadence (J0 = premier contact de la fiche).` : "Démarre automatiquement dès que la fiche entre dans la file de prospection."];
    return block;
  });

  // WhatsApp : canal manuel (aucune relance automatique), ouvert dès qu'un numéro existe.
  const waSent = [...input.whatsapp.sent].sort((x, y) => x.getTime() - y.getTime());
  const waLast = waSent[waSent.length - 1];
  channels.push({
    channel: "WHATSAPP",
    tone: !input.whatsapp.hasNumber ? "slate" : waSent.length ? "green" : "blue",
    state: !input.whatsapp.hasNumber ? "Indisponible" : waSent.length ? "Message envoyé" : "Disponible",
    why: !input.whatsapp.hasNumber ? "Aucun numéro de téléphone sur la fiche." : "Écrire depuis la fiche (bouton WhatsApp) ou le cockpit : le message est pré-rempli.",
    attempts: waSent.length,
    last: waLast ? { at: waLast, result: null } : null,
    next: null,
    auto: input.whatsapp.hasNumber ? ["Aucune relance automatique : WhatsApp se lance à la main."] : [],
  });

  const notes: string[] = [];
  if (inQueue) {
    notes.push("Une réponse du prospect arrête toutes les relances et crée une tâche « Répondre ».");
    if (input.awaitsAddress) notes.push("Tant qu'aucune adresse valable n'est saisie, la fiche reste dans Tri › Contacts et n'est pas passée en « Perdu ».");
    else notes.push("Sans réponse à la fin des séquences de tous les canaux : passage automatique en « Perdu ».");
  }
  return { prospect, channels, notes };
}

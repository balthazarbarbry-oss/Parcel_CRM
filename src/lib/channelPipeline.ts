import type { CalendarEntryType, CompanyRelevance, PipelineStatus } from "@/generated/prisma";
import { eligibleFor, type PlanContact } from "@/lib/contactPlan";
import { CYCLE, NO_ANSWER_TRIES, RETRY_DAYS, SNOOZE_DAYS, STEP_DAYS, firstStage, isSnoozed, nextMailStage, nextStage, stageDef, stageLabel, stageOfEntry, type CycleStage } from "@/lib/salesCycle";
import { isProspectStatus, pipelineStatusLabels } from "@/lib/labels";
import { CHANNEL_ENTRY_TYPES, LINKEDIN_MESSAGE_NOTE, LINKEDIN_REQUEST_NOTE, isReplyTask, type Channel } from "@/lib/outcomes";

/**
 * État des lieux de la prospection d'une fiche : son étape du cycle de vente, puis canal par canal (mail, appel, LinkedIn) ce qui est fait, la prochaine
 * tâche, et ce que le CRM fera tout seul ensuite d'après le cycle (salesCycle.ts).
 * Fonction pure : elle lit ce que la page de la fiche a déjà chargé et reprend les règles du cycle (advanceCycle / ensureCycleStep, actions.ts).
 */
export type PipelineInput = {
  status: PipelineStatus;
  relevance: CompanyRelevance | null;
  contacts: PlanContact[];
  entries: { type: CalendarEntryType; status: string; date: Date; completedAt: Date | null; followUpNumber: number; notes: string | null; contactId: string | null; id: string }[];
  interactions: { content: string; calendarEntryId: string | null }[];
  /** Pause du cycle (« pas intéressé », fin de cycle) : cachée jusqu'à cette date. */
  snoozedUntil: Date | null;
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
export type ChannelPipelineResult = {
  prospect: boolean;
  /** Étape du cycle de vente (celle de la prochaine tâche, Cold call pour une fiche jamais prospectée), et pause éventuelle. */
  cycle: { stage: CycleStage | null; at: Date | null; snoozedUntil: Date | null } | null;
  channels: ChannelBlock[];
  notes: string[];
};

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
  const { status, relevance, contacts } = input;
  const can = { CALL: contacts.some((c) => eligibleFor(c, "CALL")), EMAIL: contacts.some((c) => eligibleFor(c, "EMAIL")) };
  /** Ce que le cycle fera après l'étape d'une tâche prévue. */
  const afterStage = (stage: CycleStage, tries: number): string[] => {
    const next = nextStage(stage, can);
    const end = `fin du cycle : pause de ${SNOOZE_DAYS / 7} semaines, puis retour en Cold call`;
    if (stageDef(stage).channel === "CALL") {
      const mail = nextMailStage(stage);
      return [
        `Pas de réponse : nouvel essai à J+${RETRY_DAYS} (${Math.max(0, NO_ANSWER_TRIES - tries - 1)} essai(s) restant(s)), puis ${mail && can.EMAIL ? stageLabel(mail) : next ? stageLabel(next) : end}.`,
        `Veut un mail : ${stageLabel(mail) ?? "Mail 1"} le jour même. Meeting : « Meeting booké ».`,
      ];
    }
    return [`Mail envoyé : ${next ? `${stageLabel(next)} à J+${STEP_DAYS}` : end}.`];
  };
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
      const stage = channel === "LINKEDIN" ? null : stageOfEntry(next);
      if (stage) block.next = { ...block.next!, label: `${stageLabel(stage)}${channel === "CALL" && next.followUpNumber > 0 ? ` (essai ${next.followUpNumber + 1})` : ""}` };
      if (channel === "LINKEDIN") block.auto = next.notes === LINKEDIN_REQUEST_NOTE ? ["Une fois la demande envoyée : message LinkedIn 2 jours ouvrés plus tard (si elle est acceptée)."] : ["Pas de relance LinkedIn automatique."];
      else if (stage) block.auto = [...afterStage(stage, next.followUpNumber), "Pas intéressé : pause de 3 semaines, puis retour en Cold call."];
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
      block.state = "Fait";
      block.why = channel === "LINKEDIN" ? "LinkedIn se relance à la main." : "La prochaine étape du cycle est sur un autre canal.";
      return block;
    }

    // Disponible mais pas encore lancé.
    block.state = "Pas démarré";
    block.tone = "amber";
    const first = firstStage(can);
    const started = input.entries.some((e) => e.status !== "CANCELLED" && (e.type === "CALL" || e.type === "EMAIL" || e.type === "FOLLOW_UP"));
    block.auto = [
      channel === "LINKEDIN"
        ? "LinkedIn ne se lance plus tout seul : à la main, depuis la fiche ou le cockpit."
        : started
          ? "Pas encore d'étape sur ce canal : le cycle y passera à son tour."
          : first && stageDef(first).channel === channel
            ? `Première étape du cycle (${stageLabel(first)}) : la fiche attend dans les Listes de son secteur.`
            : `Arrive à l'étape ${stageLabel(CYCLE.find((x) => x.channel === channel)!.key)} du cycle.`,
    ];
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
    if (input.awaitsAddress) notes.push("Tant qu'aucune adresse valable n'est saisie, la fiche reste dans Tri › Contacts.");
    notes.push("Jamais de passage automatique en « Perdu » : fin du cycle sans meeting = pause de 3 semaines, puis retour en Cold call.");
  }
  // Étape du cycle : celle de la prochaine tâche d'appel ou de mail, Cold call (ou Mail 1 sans numéro) pour une fiche pas encore prospectée.
  const nextCycle = input.entries
    .filter((e) => e.status === "PLANNED" && (e.type === "CALL" || e.type === "EMAIL" || e.type === "FOLLOW_UP"))
    .sort((a, b) => a.date.getTime() - b.date.getTime())[0];
  const cycle = inQueue
    ? { stage: nextCycle ? stageOfEntry(nextCycle) : firstStage(can), at: nextCycle?.date ?? null, snoozedUntil: isSnoozed(input.snoozedUntil) ? input.snoozedUntil : null }
    : null;
  return { prospect, cycle, channels, notes };
}

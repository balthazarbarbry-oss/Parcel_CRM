import type { CalendarEntryType, CompanyRelevance, PipelineStatus } from "@/generated/prisma";
import { eligibleFor, type PlanContact } from "@/lib/contactPlan";
import { CYCLE, LANES, LANE_LABELS, SNOOZE_DAYS, STAND_BY_DAYS, firstStage, isSnoozed, nextInLane, stageDef, stageLabel, stageOfEntry, type CycleChannel, type CycleStage } from "@/lib/salesCycle";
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
  entries: { type: CalendarEntryType; status: string; date: Date; completedAt: Date | null; followUpNumber: number; notes: string | null; contactId: string | null; id: string; cycleStage?: string | null }[];
  interactions: { content: string; calendarEntryId: string | null }[];
  /** Pause du cycle (« pas intéressé », fin de cycle) : cachée jusqu'à cette date. */
  snoozedUntil: Date | null;
  /** Une adresse mail invalide a été retirée de la fiche : elle attend une nouvelle adresse (voir awaitsAddress). */
  awaitsAddress: boolean;
  /** WhatsApp : dates des messages notés sur la fiche (y compris ceux envoyés depuis le bouton de la fiche, sans tâche). */
  whatsapp: { hasNumber: boolean; sent: Date[] };
  /** Niveau A : seul niveau prospecté sur WhatsApp. */
  tierA: boolean;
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
  cycle: {
    stage: CycleStage | null;
    at: Date | null;
    snoozedUntil: Date | null;
    /** Où en est chaque canal du schéma : son étape prévue, ou fini (étapes faites, plus rien de prévu). */
    lanes: { channel: CycleChannel; current: CycleStage | null; finished: boolean }[];
  } | null;
  channels: ChannelBlock[];
  notes: string[];
};

const CHANNELS: Channel[] = ["EMAIL", "LINKEDIN", "CALL", "WHATSAPP"];
export const CHANNEL_TITLE: Record<Channel | "WHATSAPP", string> = { EMAIL: "Mail", LINKEDIN: "LinkedIn", CALL: "Appel", WHATSAPP: "WhatsApp" };
const FIRST: Record<Channel, string> = { EMAIL: "Premier mail", LINKEDIN: "Demande de connexion", CALL: "Premier appel", WHATSAPP: "Message WhatsApp" };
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
  const can = {
    CALL: contacts.some((c) => eligibleFor(c, "CALL")),
    EMAIL: contacts.some((c) => eligibleFor(c, "EMAIL")),
    LINKEDIN: contacts.some((c) => eligibleFor(c, "LINKEDIN")),
    WHATSAPP: input.tierA && contacts.some((c) => eligibleFor(c, "WHATSAPP")),
  };
  /** Ce que le schéma fera après l'étape d'une tâche prévue (son canal seulement : les autres avancent de leur côté). */
  const afterStage = (stage: CycleStage): string[] => {
    const next = nextInLane(stage);
    const channel = stageDef(stage).channel;
    const then = next ? `${stageLabel(next)} à J+${stageDef(next).day}` : `fin du canal ${LANE_LABELS[channel]}`;
    if (channel === "CALL") {
      return [
        `Pas de réponse : ${then}.`,
        `Décroché : les mails et LinkedIn s'arrêtent (veut un mail : mail « après appel » aujourd'hui, puis rappel à J+${STAND_BY_DAYS}).`,
      ];
    }
    if (channel === "WHATSAPP") return ["Message envoyé : pas de relance, sa réponse se note sur la fiche (« Réponse WhatsApp reçue »)."];
    return [`${channel === "EMAIL" ? "Mail envoyé" : "Message envoyé"} : ${then}.`];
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

    if (channel === "WHATSAPP") {
      // Messages envoyés depuis le bouton de la fiche (sans tâche) : comptés aussi.
      const sent = [...input.whatsapp.sent].sort((x, y) => x.getTime() - y.getTime());
      if (sent.length > block.attempts) {
        block.attempts = sent.length;
        block.last = { at: sent[sent.length - 1], result: "Message envoyé" };
      }
      if (!input.tierA && !next) {
        block.state = block.attempts ? "Message envoyé" : "Niveau A seulement";
        block.tone = block.attempts ? "green" : "slate";
        block.why = "WhatsApp fait partie du schéma des fiches A (gros potentiel), vers un portable (06 / 07).";
        return block;
      }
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
      const stage = stageOfEntry(next);
      if (stage) block.next = { ...block.next!, label: stageLabel(stage)! };
      if (stage) block.auto = [...afterStage(stage), "Une réponse, sur n'importe quel canal, arrête les autres. Pas intéressé : « Perdu »."];
      else if (channel === "LINKEDIN") block.auto = ["Hors schéma : pas de relance LinkedIn automatique."];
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
        block.why =
          channel === "EMAIL"
            ? "Aucune adresse mail sur la fiche."
            : channel === "CALL"
              ? "Aucun numéro de téléphone sur la fiche."
              : channel === "WHATSAPP"
                ? "Aucun portable (06 / 07) sur la fiche."
                : "Aucun profil LinkedIn ni nom de contact.";
      }
      return block;
    }

    if (done.length || (channel === "WHATSAPP" && block.attempts)) {
      block.state = channel === "WHATSAPP" ? "Message envoyé" : "Fait";
      block.tone = channel === "WHATSAPP" ? "green" : block.tone;
      block.why =
        channel === "WHATSAPP"
          ? "Un seul message, sans relance : quand il répond, note-le avec « Réponse WhatsApp reçue »."
          : "Ce canal a fini ses étapes du schéma (ou s'est arrêté après un échange).";
      return block;
    }

    // Disponible mais pas encore lancé.
    block.state = "Pas démarré";
    block.tone = "amber";
    const started = input.entries.some((e) => e.status !== "CANCELLED" && ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"].includes(e.type));
    block.auto = [
      started
        ? `Pas d'étape sur ce canal pour l'instant : ${stageLabel(CYCLE.find((x) => x.channel === channel)!.key)} au prochain départ du schéma.`
        : `Le schéma démarre tous les canaux depuis J0, dont ${stageLabel(CYCLE.find((x) => x.channel === channel)!.key)} à J+${CYCLE.find((x) => x.channel === channel)!.day} : la fiche attend dans les Listes de son secteur.`,
    ];
    return block;
  });

  const notes: string[] = [];
  if (inQueue) {
    notes.push("Une réponse du prospect arrête toutes les relances et crée une tâche « Répondre ».");
    if (input.awaitsAddress) notes.push("Tant qu'aucune adresse valable n'est saisie, la fiche reste dans Tri › Contacts.");
    notes.push(
      `Schéma : appels J0, J+1, J+3 · WhatsApp J+1 (fiches A) · LinkedIn J0, J+3, J+7 · mails J0, J+2, J+5, J+7. Pas intéressé : « Perdu ». Sans aucune réponse : pause de ${SNOOZE_DAYS / 7} semaines, puis nouveau J0.`
    );
  }
  // Étape du cycle : celle de la prochaine tâche d'appel ou de mail, Cold call (ou Mail 1 sans numéro) pour une fiche pas encore prospectée.
  const nextCycle = input.entries
    .filter((e) => e.status === "PLANNED" && ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP"].includes(e.type))
    .sort((a, b) => a.date.getTime() - b.date.getTime())[0];
  const lanes = LANES.map((channel) => {
    const stagesOf = (status: string) =>
      input.entries
        .filter((e) => e.status === status)
        .map((e) => stageOfEntry(e))
        .filter((st): st is CycleStage => !!st && stageDef(st).channel === channel);
    const planned = stagesOf("PLANNED").sort((a, b) => stageDef(a).day - stageDef(b).day);
    return { channel, current: planned[0] ?? null, finished: !planned.length && stagesOf("DONE").length > 0 };
  });
  const cycle = inQueue
    ? { stage: nextCycle ? stageOfEntry(nextCycle) : firstStage(can), at: nextCycle?.date ?? null, snoozedUntil: isSnoozed(input.snoozedUntil) ? input.snoozedUntil : null, lanes }
    : null;
  return { prospect, cycle, channels, notes };
}

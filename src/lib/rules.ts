import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";
import type { CalendarEntryType, PipelineStatus, Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { runAs } from "@/lib/currentUser";
import { addWorkdays, workday } from "@/lib/dates";
import { pickForChannel, sortContacts } from "@/lib/contactPlan";
import { calendarEntryTypeLabels, pipelineStatusLabels } from "@/lib/labels";
import { REPLY_CATEGORIES, replyCategoryLabels, type ReplyCategory } from "@/lib/aiAssist";
import { alertAdmins } from "@/lib/alerts";
import { TEAM } from "@/lib/messages";
import { setStatus } from "@/lib/status";

/**
 * Automatisations « Quand… alors… » (Gestion › Automatisations) : un évènement sur une fiche déclenche les règles actives qui le visent.
 * Elles s'exécutent après l'action qui les a déclenchées (jamais au milieu d'un traitement), au nom de la personne qui a agi,
 * et laissent une note sur la fiche. Une règle peut en déclencher une autre, sur deux niveaux au plus (pas de boucle).
 */
export const TRIGGERS = ["STATUS_CHANGED", "TASK_DONE", "REPLY_RECEIVED", "COMPANY_CREATED"] as const;
export const ACTIONS = ["CREATE_TASK", "SET_STATUS", "ADD_TAG", "ASSIGN_TO", "NOTIFY"] as const;
export type Trigger = (typeof TRIGGERS)[number];
export type RuleAction = (typeof ACTIONS)[number];
export type RuleEvent = { trigger: Trigger; value?: string | null; companyId: string; actorId: string | null };
export type RuleParams = { type?: CalendarEntryType; days?: number; notes?: string; owner?: string; status?: PipelineStatus; tag?: string; userId?: string; text?: string };

const RULE_STATUSES: PipelineStatus[] = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT", "STANDBY", "DORMANT", "ON_HOLD", "LOST"];
const RULE_TASKS: CalendarEntryType[] = ["CALL", "EMAIL", "LINKEDIN", "DEMO", "VISIT", "FOLLOW_UP"];

/** Déclencheurs proposés dans le formulaire : « valeur » = précision (statut, type de tâche, catégorie de réponse). */
export const TRIGGER_OPTIONS: { trigger: Trigger; value: string | null; label: string }[] = [
  ...RULE_STATUSES.map((s) => ({ trigger: "STATUS_CHANGED" as const, value: s, label: `le statut passe à « ${pipelineStatusLabels[s]} »` })),
  ...RULE_TASKS.map((t) => ({ trigger: "TASK_DONE" as const, value: t, label: `une tâche « ${calendarEntryTypeLabels[t]} » est faite` })),
  { trigger: "REPLY_RECEIVED", value: null, label: "un prospect répond par mail" },
  ...REPLY_CATEGORIES.map((c) => ({ trigger: "REPLY_RECEIVED" as const, value: c, label: `un prospect répond « ${replyCategoryLabels[c]} » (lu par l'IA)` })),
  { trigger: "COMPANY_CREATED", value: null, label: "une entreprise est ajoutée au CRM" },
];
export const triggerLabel = (trigger: string, value: string | null) =>
  TRIGGER_OPTIONS.find((o) => o.trigger === trigger && o.value === value)?.label ?? trigger;
export const ACTION_LABELS: Record<RuleAction, string> = {
  CREATE_TASK: "créer une tâche",
  SET_STATUS: "changer le statut",
  ADD_TAG: "ajouter un tag",
  ASSIGN_TO: "attribuer à",
  NOTIFY: "prévenir l'équipe (message)",
};
export { RULE_STATUSES, RULE_TASKS };

export function actionLabel(action: string, params: RuleParams, users: { id: string; displayName: string }[]) {
  const who = (id?: string) => (id === "owner" || !id ? "son responsable" : id === "actor" ? "la personne qui a agi" : (users.find((u) => u.id === id)?.displayName ?? "?"));
  switch (action) {
    case "CREATE_TASK":
      return `créer une tâche « ${calendarEntryTypeLabels[params.type ?? "CALL"]} » à J+${params.days ?? 0} (jours ouvrés) pour ${who(params.owner)}${params.notes ? ` : ${params.notes}` : ""}`;
    case "SET_STATUS":
      return `passer le statut à « ${pipelineStatusLabels[params.status ?? "DEPLOYMENT"]} »`;
    case "ADD_TAG":
      return `ajouter le tag « ${params.tag} »`;
    case "ASSIGN_TO":
      return `attribuer la fiche à ${who(params.userId)}`;
    case "NOTIFY":
      return `prévenir l'équipe${params.text ? ` : « ${params.text} »` : ""}`;
    default:
      return action;
  }
}

const depth = new AsyncLocalStorage<number>();

/** Déclenche les automatisations après l'action en cours (ou tout de suite si l'on est déjà dans une automatisation). */
export function fireRules(ev: RuleEvent) {
  if (depth.getStore() != null) {
    void runRules(ev);
    return;
  }
  try {
    after(() => runRules(ev));
  } catch {
    // Hors requête (script) : on exécute directement.
    void runRules(ev);
  }
}

export async function runRules(ev: RuleEvent) {
  const level = depth.getStore() ?? 0;
  if (level >= 2) return;
  const rules = await prisma.rule.findMany({
    where: { enabled: true, trigger: ev.trigger, OR: [{ value: null }, ...(ev.value ? [{ value: ev.value }] : [])] },
    orderBy: { createdAt: "asc" },
  });
  if (!rules.length) return;
  const actor = ev.actorId ? await prisma.user.findUnique({ where: { id: ev.actorId }, select: { id: true, name: true, displayName: true, role: true } }) : null;
  for (const rule of rules) {
    try {
      const run = () => depth.run(level + 1, () => apply(rule, ev));
      const done = actor ? await runAs(actor, run) : await run();
      if (!done) continue;
      await prisma.$transaction([
        prisma.rule.update({ where: { id: rule.id }, data: { runs: { increment: 1 }, lastRunAt: new Date() } }),
        prisma.interaction.create({ data: { companyId: ev.companyId, type: "NOTE", subject: "Automatisation", content: `« ${rule.name} » : ${done}` } }),
      ]);
    } catch (e) {
      await alertAdmins(`Automatisation « ${rule.name} » en échec`, e instanceof Error ? (e.stack ?? e.message) : String(e));
    }
  }
}

/** Exécute l'action d'une règle sur la fiche ; renvoie ce qui a été fait (pour la note), ou null si rien à faire. */
async function apply(rule: { name: string; action: string; params: Prisma.JsonValue }, ev: RuleEvent): Promise<string | null> {
  const params = (rule.params ?? {}) as RuleParams;
  const company = await prisma.company.findUnique({ where: { id: ev.companyId }, include: { contacts: true } });
  if (!company) return null;
  switch (rule.action) {
    case "CREATE_TASK": {
      const type = params.type && RULE_TASKS.includes(params.type) ? params.type : "CALL";
      const channel = type === "EMAIL" || type === "FOLLOW_UP" ? "EMAIL" : type === "LINKEDIN" ? "LINKEDIN" : "CALL";
      const contact = pickForChannel(company.contacts, channel) ?? sortContacts(company.contacts)[0] ?? null;
      const ownerId = params.owner === "actor" ? ev.actorId : !params.owner || params.owner === "owner" ? (company.assignedToId ?? ev.actorId) : params.owner;
      const date = workday(addWorkdays(new Date(), Math.max(0, Math.min(60, Number(params.days) || 0))));
      date.setHours(9, 0, 0, 0);
      await prisma.calendarEntry.create({
        data: { companyId: company.id, contactId: contact?.id ?? null, ownerId, volet: "SALES", type, date, notes: params.notes?.trim() || rule.name },
      });
      return `tâche « ${calendarEntryTypeLabels[type]} » créée pour le ${date.toLocaleDateString("fr-FR")}`;
    }
    case "SET_STATUS": {
      if (!params.status || !RULE_STATUSES.includes(params.status)) return null;
      return (await setStatus(company.id, params.status)) ? `statut passé à « ${pipelineStatusLabels[params.status]} »` : null;
    }
    case "ADD_TAG": {
      const tag = params.tag?.trim();
      if (!tag || company.tags.includes(tag)) return null;
      await prisma.company.update({ where: { id: company.id }, data: { tags: { push: tag } } });
      return `tag « ${tag} » ajouté`;
    }
    case "ASSIGN_TO": {
      if (!params.userId || params.userId === company.assignedToId) return null;
      const user = await prisma.user.findUnique({ where: { id: params.userId }, select: { displayName: true } });
      if (!user) return null;
      await prisma.company.update({ where: { id: company.id }, data: { assignedToId: params.userId } });
      return `fiche attribuée à ${user.displayName}`;
    }
    case "NOTIFY": {
      await prisma.message.create({
        data: {
          conv: TEAM,
          fromId: null,
          text: `${rule.name} — ${company.name}${params.text ? ` : ${params.text}` : ""}`,
          ref: { kind: "company", id: company.id, label: company.name, href: `/companies/${company.id}`, detail: company.city },
        },
      });
      return "équipe prévenue";
    }
    default:
      return null;
  }
}

export const isTrigger = (v: string): v is Trigger => (TRIGGERS as readonly string[]).includes(v);
export const isRuleAction = (v: string): v is RuleAction => (ACTIONS as readonly string[]).includes(v);
export const isReplyCategory = (v: string): v is ReplyCategory => (REPLY_CATEGORIES as readonly string[]).includes(v);

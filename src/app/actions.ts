"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addDays, differenceInCalendarDays, endOfDay, format, isToday, startOfDay, startOfWeek, subDays } from "date-fns";
import { fr } from "date-fns/locale";
import { logActivity, prisma } from "@/lib/prisma";
import { CONTACTS_OK_PREFIX } from "@/lib/triQueueShared";
import { sendProspectMail } from "@/lib/mailDraft";
import { getFavoriteTemplate, removeAsset, saveSignature, setAutoAttach, setFavoriteTemplate } from "@/lib/mailAssets";
import {
  CHANNEL_ENTRY_TYPES,
  DOCS_NOTE,
  WANTS_MAIL_NOTE,
  refusalReason,
  REFUSAL_REASONS,
  LINKEDIN_MESSAGE_NOTE,
  LINKEDIN_REQUEST_NOTE,
  OUTCOMES,
  IN_TALKS_DAYS,
  REPLY_NOTE_PREFIX,
  isChannel,
  isReplyTask,
  outcomesForTask,
  LEGACY_OUTCOMES,
  NEXT_STEP_NOTES,
  parseNextSteps,
  withFixedTime,
  isFixedTime,
  type ActionResult,
  type Channel,
  type ExpressKind,
  type UndoToken,
} from "@/lib/outcomes";
import { readCompanyFile, readTable, toNumber } from "@/lib/companyImport";
import { contactsByCompany, planContactImport } from "@/lib/contactImport";
import { parseTargets } from "@/lib/templateTarget";
import { isSmallShop, isTier, tierFor } from "@/lib/tierRules";
import { STAGE_INFO, TEST_DAYS, TEST_END_NOTE, TIMED_STAGES, clientCycle, clientTaskLabel, planFields, planOf, ymdOf, type ClientPlan, type StageSettings } from "@/lib/clientCycle";
import { clientBoard, cycleInputs } from "@/lib/clientBoard";
import { activityFeed } from "@/lib/activityFeed";
import { clientFollowUpType, isFollowStatus } from "@/lib/followUp";
import { treatHref } from "@/lib/treat";
import { setTier } from "@/lib/tier";
import { findDecider } from "@/lib/decider";
import { personalizeCompany } from "@/lib/pitchVars";
import { demoTargetKey, weekOf } from "@/lib/weekly";
import { isSmtpConfigured, sendMail } from "@/lib/mail";
import { CALL_SLOTS_KEY, formatSlots, parseSlots } from "@/lib/callSlots";
import { AUTO_SENDER_KEY, AUTO_SEQUENCE_KEY } from "@/lib/autoSequence";
import { connectCalendly, disconnectCalendly } from "@/lib/calendly";
import { ARCHIVED, calendarEntryTypeLabels, companyCmsLabels, hasTime, interactionTypeLabels, isFilterStatus, isProspectStatus, leadSourceOrder, reachOf, RELATION_CIRCLES, statusName } from "@/lib/labels";
import { askClaude } from "@/lib/ai";
import { interactionWho, whoLabel } from "@/lib/feedTypes";
import { TEAM, deleteMessage, dmConv, markRead, sendMessage, type MessageRef } from "@/lib/messages";
import { addAttendee, addMeetToEvent, createMeetEvent, createMeetInvite, disconnectGoogleAccount, ensureEntryMeet, getGoogleAccount, hasGmailAccess, isGoogleConfigured, listCalendars, pushEntry, removeEvent, saveReadCalendars } from "@/lib/google";
import { GmailAuthError, getMessages, listMessageIds, sendMessage as sendGmail } from "@/lib/gmail";
import { buildDirectory, classifyMessages, type MailEvent } from "@/lib/mailEvents";
import { deleteProductTaskFile, isStorageConfigured, uploadProductTaskFile } from "@/lib/supabaseStorage";
import { RATED, buildWhere, pickFilters, statusWhere, type BulkTarget } from "@/lib/companyFilters";
import { FOLLOW_STATUSES } from "@/lib/followUp";
import { cleanEmail, cleanPhone, parseEmail, parsePhone } from "@/lib/contactInput";
import { currentUser } from "@/lib/currentUser";
import { pickColdCall } from "@/lib/coldCall";
import { hasQueue } from "@/lib/session";
import { addWorkdays, workday } from "@/lib/dates";
import { restoreFromTrash, trashCompanies } from "@/lib/trash";
import { cleanupKeep, cleanupWhere, CLEANUP_SELECT, isCleanupRule } from "@/lib/prestaCleanup";
import { classifyReply, companyBrief, replyCategoryLabels, type ReplyCategory } from "@/lib/aiAssist";
import { NO_END, rescheduleForLeave } from "@/lib/leaves";
import { awaitsAddress, forgetDead, markDead, sweepDead, unmarkDead } from "@/lib/deadContacts";
import { setStatus } from "@/lib/status";
import { RULE_STATUSES, RULE_TASKS, TRIGGER_OPTIONS, fireRules, isRuleAction, isTrigger, type RuleParams } from "@/lib/rules";
import { REPORT_SENDER_KEY, REPORT_TO_KEY, dailyDigestKey, sendMondayReport } from "@/lib/reports";
import { LANE_LABELS, MAX_STAGE_DAY, STAND_BY_DAYS, TIER_DAYS, isCycleStage, laneStages, stageDef, stageLabel, stageOfEntry, type CycleStage, type TierDays } from "@/lib/salesCycle";
import { daysProblem, loadCycleDays, mergeDays, saveCycleDays } from "@/lib/cycleDays";
import { PROSPECTING_TYPES, SEQUENCE_STATUSES, addCycleTask, advanceLane, cycleContact, cyclePool, cycleReach, fillLanes, j0For, settleSchema, startSchema } from "@/lib/cycleEngine";
import { markTrackerSent, setTrackingEnabled } from "@/lib/mailTracking";
import { autoMergeAll, mergeInto } from "@/lib/autoMerge";
import { hashPassword } from "@/lib/auth";
import { domainOf, normalizeName } from "@/lib/dedupe";
import { hasRealName, pickForChannel, sortContacts } from "@/lib/contactPlan";
import { completeFromRegistry, completeFromSite, readCategory } from "@/lib/enrich";
import { backToTri, leaveTri } from "@/lib/triExit";
import { extractSiren } from "@/lib/entreprisesApi";
import { REPORT_TO, SECTION_TITLES, buildWeekReport, getExtras, reportTitle, updateExtras, weekKey } from "@/lib/weekReport";
import { reportPdf } from "@/lib/reportPdf";
import { getPainGrid, updatePainGrid } from "@/lib/painGrid";
import { PAIN_MOMENTS, childrenOf, mergePainRows, parsePains, rootFor, subtree, type CompanyPain, type PainNode, type PainRow } from "@/lib/painPoints";
import { parseCsv } from "@/lib/csv";
import { PNL_START, isMonthKey } from "@/lib/pnl";
import { getMyVars, setMyVars } from "@/lib/myVars";
import { startSubjectTest, stopSubjectTest } from "@/lib/subjectTest";
import { saveProspectSession } from "@/lib/prospectSession";
import { enqueueCandidates } from "@/lib/queue";
import { ensureDayPlan, fillSessions, LATEST_END, MAX_PROSPECT_HOURS, readDayPlan, saveCapacity } from "@/lib/dayPlan";
import { isSessionChannel, SESSION_DEFAULT_MIN, SESSION_LABELS } from "@/lib/dayRules";
import { formatDuration } from "@/lib/sessions";
import { getAgendaColors } from "@/lib/settings";
import { TODO_HUES } from "@/lib/todos";
import { GOOGLE_LOOK_PREFIX, OTHER_CATEGORIES, googleSeries, isAgendaCategory, isHue, parseGoogleLook } from "@/lib/agendaColors";
import { cockpitCompanyWhere, parseCockpitFilters } from "@/lib/cockpitFilters";
import { DECIDER_RE, createExtensionToken, extensionUserFromHeaders, normalizeLinkedinCompany, revokeExtensionToken } from "@/lib/extensionAuth";
import { MAX_STAGE_RELANCES, stageOutcomesFor } from "@/lib/stagePlaybook";
import { getSectorExtras, getSectorOptions, setSectorExtras } from "@/lib/sectorSettings";
import { buildLinks, type OpenLink } from "@/lib/openLinks";
import { NO_GOOGLE_EVENT } from "@/lib/calendarFlags";
import { competitorTag, competitorsOf, isCompetitorTag } from "@/lib/competitors";
import { getCompetitorExtras, setCompetitorExtras } from "@/lib/competitorSettings";
import { exactSector, normalizeText, standardizeSector } from "@/lib/sectors";
import { Prisma } from "@/generated/prisma";
import type {
  GoalPeriod,
  PipelineStatus,
  CalendarEntryType,
  CalendarEntryStatus,
  Volet,
  ProductTaskStatus,
  AdminTaskCategory,
  AdminTaskStatus,
  TaskPriority,
  ProductTaskCategory,
  CompanyRelevance,
  CompanyCms,
  InteractionType,
  LeadSource,
  Contact,
} from "@/generated/prisma";

const VOLETS: Volet[] = ["SALES", "TECH", "ADMIN"];

async function requireAdmin() {
  const me = await currentUser();
  if (!me || me.role === "RESTRICTED") throw new Error("Action réservée aux comptes administrateurs");
  return me;
}

/** Un profil restreint ne touche qu'à ses propres tâches : ses écrans ne lui montrent que celles-là, le serveur le vérifie aussi. */
async function assertOwnEntries(ids: string[]) {
  const me = await currentUser();
  if (me?.role !== "RESTRICTED") return;
  if (await prisma.calendarEntry.count({ where: { id: { in: ids }, NOT: { ownerId: me.uid } } })) throw new Error("Cette tâche n'est pas la tienne");
}

async function blockIfRestricted() {
  const me = await currentUser();
  if (me?.role === "RESTRICTED") throw new Error("Action non autorisée pour ce compte");
}
const PRODUCT_TASK_STATUSES: ProductTaskStatus[] = ["BACKLOG", "IN_PROGRESS", "DONE"];
const PRODUCT_TASK_CATEGORIES: ProductTaskCategory[] = ["SITE", "PARCEL"];

function parseCategory(value: FormDataEntryValue | null): ProductTaskCategory | null {
  const raw = String(value ?? "");
  return (PRODUCT_TASK_CATEGORIES as string[]).includes(raw) ? (raw as ProductTaskCategory) : null;
}

function parseDueDate(value: FormDataEntryValue | null): Date | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}
const ADMIN_TASK_CATEGORIES: AdminTaskCategory[] = ["CRM", "DOCS"];
const ADMIN_TASK_STATUSES: AdminTaskStatus[] = ["BACKLOG", "IN_PROGRESS", "DONE"];
const TASK_PRIORITIES: TaskPriority[] = ["NORMAL", "IMPORTANT", "URGENT"];

function parsePriority(value: FormDataEntryValue | null): TaskPriority {
  const raw = String(value ?? "NORMAL");
  return (TASK_PRIORITIES as string[]).includes(raw) ? (raw as TaskPriority) : "NORMAL";
}

function parseVolet(value: FormDataEntryValue | null): Volet {
  const raw = String(value ?? "SALES");
  return (VOLETS as string[]).includes(raw) ? (raw as Volet) : "SALES";
}

/** Déjà clients : en pilote, en attente de production ou déployés. */
const CLIENT_STATUSES: PipelineStatus[] = ["PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT"];

const STATUSES: PipelineStatus[] = [
  "TO_CONTACT",
  "TO_CALL",
  "DEMO_SCHEDULED",
  "AWAITING_TEST",
  "TESTING",
  "PILOT_1",
  "PILOT_2",
  "AWAITING_PRODUCTION",
  "DEPLOYMENT",
  "STANDBY",
  "DORMANT",
  "ON_HOLD",
  "LOST",
];

function emptyToNull(value: FormDataEntryValue | null): string | null {
  const str = String(value ?? "").trim();
  return str.length ? str : null;
}

function refreshAll() {
  revalidatePath("/", "layout");
}

/** Rafraîchit les pages après une action (le statut d'un prospect se calcule à l'affichage : rien à recalculer). */
async function settle() {
  // Contact ajouté ou corrigé avec une adresse invalide ou un LinkedIn introuvable déjà qualifiés : arrêté tout de suite.
  await sweepDead({ since: new Date(Date.now() - 15 * 60_000) }).catch((e) => console.error("[dead]", (e as Error).message));
  refreshAll();
}

// ---------- Entreprises ----------

/** Champs d'une fiche entreprise lus dans un formulaire (création et modification) : nombres nettoyés, département déduit du code postal. */
function companyFieldsFromForm(formData: FormData) {
  const num = (key: string) => {
    const raw = String(formData.get(key) ?? "").replace(/[\s\u202f\u00a0]/g, "").replace(",", ".");
    return raw && Number.isFinite(Number(raw)) ? Number(raw) : null;
  };
  const int = (key: string) => {
    const n = num(key);
    return n == null ? null : Math.round(n);
  };
  const postalCode = emptyToNull(formData.get("postalCode"));
  const department = postalCode
    ? /^9[78]/.test(postalCode) ? postalCode.slice(0, 3) : postalCode.slice(0, 2)
    : emptyToNull(formData.get("department"));
  const website = emptyToNull(formData.get("website"));
  return {
    name: String(formData.get("name") ?? "").trim(),
    legalName: emptyToNull(formData.get("legalName")),
    // « casambu.com » sans http n'était pas cliquable : on complète.
    website: website && !/^https?:\/\//i.test(website) ? `https://${website}` : website,
    sector: emptyToNull(formData.get("sector")),
    size: emptyToNull(formData.get("size")),
    city: emptyToNull(formData.get("city")),
    score: int("score"),
    siren: emptyToNull(formData.get("siren")),
    naf: emptyToNull(formData.get("naf")),
    revenue: num("revenue"),
    revenueYear: emptyToNull(formData.get("revenueYear")),
    productCount: int("productCount"),
    avgPrice: num("avgPrice"),
    monthlyVisits: int("monthlyVisits"),
    address: emptyToNull(formData.get("address")),
    postalCode,
    department,
    linkedin: emptyToNull(formData.get("linkedin")),
    instagram: emptyToNull(formData.get("instagram")),
    facebook: emptyToNull(formData.get("facebook")),
    demoUrl: emptyToNull(formData.get("demoUrl")),
    notes: emptyToNull(formData.get("notes")),
  };
}

export async function createCompany(formData: FormData) {
  const fields = companyFieldsFromForm(formData);
  if (!fields.name) throw new Error("Le nom de l'entreprise est obligatoire");
  fields.sector = standardizeSector(fields.sector, await getSectorExtras());

  const statusRaw = String(formData.get("status") ?? "");
  const status = STATUSES.includes(statusRaw as PipelineStatus) ? (statusRaw as PipelineStatus) : "TO_CONTACT";
  const relevanceRaw = String(formData.get("relevance") ?? "");
  const cmsRaw = String(formData.get("cms") ?? "");
  const assignedToId = emptyToNull(formData.get("assignedToId"));
  const tags = Array.from(new Set(String(formData.get("tags") ?? "").split(/[,;\n]/).map((t) => t.trim()).filter(Boolean)));

  const contactName = String(formData.get("contactName") ?? "").trim();
  const contact = contactName
    ? {
        name: contactName,
        role: emptyToNull(formData.get("contactRole")),
        email: emptyToNull(formData.get("contactEmail")),
        phone: emptyToNull(formData.get("contactPhone")),
        phone2: emptyToNull(formData.get("contactPhone2")),
        linkedin: emptyToNull(formData.get("contactLinkedin")),
        isDecisionMaker: formData.get("contactDecisionMaker") === "on",
        isPrimary: true,
      }
    : null;

  const company = await prisma.company.create({
    data: {
      ...fields,
      status,
      tags,
      relevance: COMPANY_RELEVANCES.includes(relevanceRaw as CompanyRelevance) ? (relevanceRaw as CompanyRelevance) : null,
      cms: COMPANY_CMS_OPTIONS.includes(cmsRaw as CompanyCms) ? (cmsRaw as CompanyCms) : null,
      source: leadSourceOrder.includes(String(formData.get("source")) as LeadSource) ? (String(formData.get("source")) as LeadSource) : "MANUAL",
      assignedToId: assignedToId && (await prisma.user.findUnique({ where: { id: assignedToId }, select: { id: true } })) ? assignedToId : null,
      ...(contact ? { contacts: { create: [contact] } } : {}),
    },
  });

  // Groupe choisi à la création : la fiche du même nom (hors marque d'un autre groupe), sinon un nouveau groupe à ce nom.
  const groupName = String(formData.get("groupName") ?? "").trim();
  if (groupName) {
    const group = await prisma.company.findFirst({
      where: { id: { not: company.id }, name: { equals: groupName, mode: "insensitive" }, groupId: null },
      orderBy: { members: { _count: "desc" } },
      select: { id: true },
    });
    await (group ? setCompanyGroup(company.id, group.id) : createCompanyGroup(company.id, groupName));
  }

  const creator = (await currentUser())?.uid ?? null;
  await prisma.statusChange.create({ data: { companyId: company.id, status: company.status, userId: creator } });
  fireRules({ trigger: "COMPANY_CREATED", companyId: company.id, actorId: creator });
  await settle();
  redirect(`/companies/${company.id}`);
}

export async function updateCompany(companyId: string, formData: FormData) {
  const fields = companyFieldsFromForm(formData);
  if (!fields.name) throw new Error("Le nom de l'entreprise est obligatoire");
  // Un secteur déjà en base et inchangé reste tel quel (jamais réécrit à l'insu de l'utilisateur) ; un nouveau secteur est standardisé.
  const current = await prisma.company.findUnique({ where: { id: companyId }, select: { sector: true, siren: true, website: true } });
  if (fields.sector !== (current?.sector ?? null)) fields.sector = standardizeSector(fields.sector, await getSectorExtras());
  // Nouveau SIREN ou nouveau site : la fiche repasse par l'enrichissement automatique (champs vides seulement).
  const reEnrich = (fields.siren ?? null) !== (current?.siren ?? null) || (fields.website ?? null) !== (current?.website ?? null);
  await prisma.company.update({ where: { id: companyId }, data: { ...fields, ...(reEnrich ? { enrichedAt: null } : {}) } });
  refreshAll();
}

/** Met la fiche à la corbeille (30 jours) ; la liste affiche ensuite « Annuler ». */
export async function deleteCompany(companyId: string) {
  const me = await requireAdmin();
  const [trashId] = await trashCompanies([companyId], me.uid);
  refreshAll();
  redirect(`/companies?supprime=${trashId}`);
}

/** Brief IA d'une fiche, avant un appel ou une démo. */
export async function generateCompanyBrief(companyId: string): Promise<string> {
  if (!(await currentUser())) throw new Error("Connecte-toi");
  const c = await prisma.company.findUnique({
    where: { id: companyId },
    include: {
      contacts: true,
      interactions: { orderBy: { date: "desc" }, take: 15 },
      calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 5 },
    },
  });
  if (!c) throw new Error("Entreprise introuvable");
  return companyBrief({
    company: { name: c.name, sector: c.sector, city: c.city, website: c.website, cms: c.cms, productCount: c.productCount, revenue: c.revenue, status: statusName(c.status), notes: c.notes, competitors: competitorsOf(c.tags) },
    contacts: sortContacts(c.contacts).map((p) => ({ name: p.name, role: p.role, isDecisionMaker: p.isDecisionMaker })),
    history: c.interactions.map((i) => ({ date: i.date, type: i.subject === "LinkedIn" ? "LinkedIn" : i.type, text: [i.subject, i.content].filter(Boolean).join(" — ").slice(0, 400) })),
    next: c.calendarEntries.map((e) => ({ date: e.date, type: calendarEntryTypeLabels[e.type], notes: e.notes })),
  });
}

/** Récap du matin par mail : activé par défaut, désactivable. */
export async function setDailyDigest(on: boolean) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi");
  const key = dailyDigestKey(me.uid);
  if (on) await prisma.setting.deleteMany({ where: { key } });
  else await prisma.setting.upsert({ where: { key }, create: { key, value: "off" }, update: { value: "off" } });
  refreshAll();
}

// ---------- Automatisations « Quand… alors… » ----------

/** Crée une automatisation (Gestion › Automatisations). Déclencheur au format « TRIGGER|valeur ». */
export async function createRule(formData: FormData) {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim().slice(0, 80);
  const [trigger, rawValue] = String(formData.get("when") ?? "").split("|");
  const action = String(formData.get("action") ?? "");
  if (!name) throw new Error("Donne un nom à l'automatisation");
  if (!isTrigger(trigger) || !isRuleAction(action)) throw new Error("Déclencheur ou action invalide");
  const value = rawValue || null;
  if (!TRIGGER_OPTIONS.some((o) => o.trigger === trigger && o.value === value)) throw new Error("Déclencheur invalide");
  const text = (k: string, max = 200) => String(formData.get(k) ?? "").trim().slice(0, max) || undefined;
  const params: RuleParams =
    action === "CREATE_TASK"
      ? { type: RULE_TASKS.find((t) => t === formData.get("type")) ?? "CALL", days: Math.max(0, Math.min(60, Math.round(Number(formData.get("days")) || 0))), notes: text("notes"), owner: text("owner", 40) ?? "owner" }
      : action === "SET_STATUS"
        ? { status: RULE_STATUSES.find((s) => s === formData.get("status")) }
        : action === "ADD_TAG"
          ? { tag: text("tag", 40) }
          : action === "ASSIGN_TO"
            ? { userId: text("userId", 40) }
            : { text: text("text") };
  if ((action === "SET_STATUS" && !params.status) || (action === "ADD_TAG" && !params.tag) || (action === "ASSIGN_TO" && !params.userId)) {
    throw new Error("Complète le réglage de l'action");
  }
  await prisma.rule.create({ data: { name, trigger, value, action, params } });
  refreshAll();
}

export async function setRuleEnabled(ruleId: string, enabled: boolean) {
  await requireAdmin();
  await prisma.rule.update({ where: { id: ruleId }, data: { enabled } });
  refreshAll();
}

export async function deleteRule(ruleId: string) {
  await requireAdmin();
  await prisma.rule.delete({ where: { id: ruleId } }).catch(() => {});
  refreshAll();
}

// ---------- Congés ----------

/**
 * Pose un congé ou une indisponibilité (pour soi, pour un collègue ou pour toute l'équipe si on est administrateur) :
 * journée entière (sans heures) ou plage horaire, une fois ou chaque semaine. Les tâches de prospection prévues une journée non travaillée
 * passent au jour travaillé suivant ; une plage horaire est seulement retirée du temps de prospection.
 */
export async function createLeave(formData: FormData) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi");
  const who = String(formData.get("userId") || me.uid);
  if (who !== me.uid && me.role === "RESTRICTED") throw new Error("Tu ne peux poser que tes propres congés");
  const weekly = formData.get("weekly") === "on";
  const start = String(formData.get("start") ?? "");
  const end = String(formData.get("end") ?? "") || (weekly ? NO_END : start);
  if (!DAY_RE.test(start) || !DAY_RE.test(end) || end < start) throw new Error("Dates invalides");
  const fromTime = String(formData.get("fromTime") ?? "") || null;
  const toTime = String(formData.get("toTime") ?? "") || null;
  if (!!fromTime !== !!toTime || (fromTime && (!TIME_RE.test(fromTime) || !TIME_RE.test(toTime!) || toTime! <= fromTime))) {
    throw new Error("Heures invalides : indique un début et une fin (ou aucune heure pour la journée entière)");
  }
  const note = String(formData.get("note") ?? "").trim().slice(0, 120) || null;
  const userIds = who === "all" ? (await prisma.user.findMany({ select: { id: true } })).map((u) => u.id) : [who];
  let moved = 0;
  for (const userId of userIds) {
    const leave = await prisma.leave.create({ data: { userId, start, end, note, fromTime, toTime, weekly } });
    moved += await rescheduleForLeave(leave);
  }
  refreshAll();
  return { moved };
}

export async function deleteLeave(leaveId: string) {
  const me = await currentUser();
  const leave = await prisma.leave.findUnique({ where: { id: leaveId } });
  if (!me || !leave) return;
  if (leave.userId !== me.uid && me.role === "RESTRICTED") throw new Error("Tu ne peux retirer que tes propres congés");
  await prisma.leave.delete({ where: { id: leaveId } });
  refreshAll();
}

/** Remet en place une fiche de la corbeille. */
/**
 * Vide la corbeille : les fiches qui y étaient quand la page a été affichée (`shownAt`) sont effacées pour de bon (pas de retour possible).
 * Une fiche supprimée entre-temps reste dans la corbeille. Réservé aux administrateurs.
 */
export async function emptyTrash(shownAt: string): Promise<{ deleted: number }> {
  await requireAdmin();
  const before = new Date(shownAt);
  if (Number.isNaN(before.getTime())) throw new Error("Date invalide");
  const { count } = await prisma.deletedCompany.deleteMany({ where: { deletedAt: { lte: before } } });
  await logActivity({ kind: "history", action: "delete", companyId: null, summary: `Corbeille vidée : ${count} fiche(s) effacée(s) définitivement` });
  refreshAll();
  return { deleted: count };
}

export async function restoreDeletedCompany(trashId: string) {
  await requireAdmin();
  const id = await restoreFromTrash(trashId);
  refreshAll();
  return id;
}

export async function updateCompanyStatus(companyId: string, status: PipelineStatus) {
  if (!STATUSES.includes(status)) throw new Error("Statut invalide");
  await setStatus(companyId, status);
  // Sortie de la prospection (fiche glissée dans le Pipeline, Perdu…) : les étapes du cycle encore prévues tombent, plus de relance.
  if (!isProspectStatus(status)) await prisma.calendarEntry.updateMany({ where: { companyId, status: "PLANNED", cycleStage: { not: null } }, data: { status: "CANCELLED" } });
  await settle();
}

// ---------- Page « Tri » : compléter les fiches une par une (sans recharger la page à chaque geste) ----------

/** Résumé d'un contact renvoyé à la page Tri après un ajout. */
export type TriContact = { id: string; name: string; role: string | null; isDecisionMaker: boolean; phones: string[]; emails: string[]; linkedin: string | null; /** Canaux arrêtés pour ce contact (leurs coordonnées ne comptent plus). */ stopped: string[] };

const triContact = (c: { id: string; name: string; role: string | null; isDecisionMaker: boolean; phone: string | null; phone2: string | null; email: string | null; email2: string | null; linkedin: string | null; stoppedChannels: string[] }): TriContact => ({
  id: c.id,
  name: c.name,
  role: c.role,
  isDecisionMaker: c.isDecisionMaker,
  phones: [c.phone, c.phone2].filter((p): p is string => !!p?.trim()),
  emails: [c.email, c.email2].filter((m): m is string => !!m?.trim()),
  linkedin: c.linkedin,
  stopped: c.stoppedChannels,
});

/** Critère de pertinence choisi depuis « Tri » (vide = retire le critère). Ouvert à tous les profils. */
export async function triSetRelevance(companyId: string, relevance: string) {
  if (!(await currentUser())) throw new Error("Non connecté");
  const value = COMPANY_RELEVANCES.includes(relevance as CompanyRelevance) ? (relevance as CompanyRelevance) : null;
  await prisma.company.update({ where: { id: companyId }, data: { relevance: value } });
}

/** Tier choisi depuis « Tri » (vide = retour au calcul d'après le CA). Ouvert à tous les profils. */
export async function triSetTier(companyId: string, tier: string) {
  if (!(await currentUser())) throw new Error("Non connecté");
  await setTier(companyId, isTier(tier) ? tier : null);
}

/**
 * Tri › À contacter : « Terminé ». La fiche part en prospection avec les contacts qu'elle a (même s'il en manque) : son cycle démarre aujourd'hui
 * (leaveTri) et elle sort de « À contacter » pour de bon (elle y revient si une adresse mail est plus tard retirée). `on` faux : annulation.
 */
export async function triNoMoreContacts(companyId: string, on = true) {
  const user = await currentUser();
  if (!user) throw new Error("Non connecté");
  const key = `${CONTACTS_OK_PREFIX}${companyId}`;
  if (on) {
    if (!(await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }))) throw new Error("Entreprise introuvable");
    await prisma.setting.upsert({ where: { key }, create: { key, value: JSON.stringify({ at: new Date().toISOString(), by: user.displayName }) }, update: {} });
    await logActivity({ kind: "company", action: "update", companyId, summary: "Tri › À contacter : terminée, poussée dans la pipeline avec ses contacts actuels" });
    await leaveTri(companyId, user.uid);
  } else {
    await prisma.setting.deleteMany({ where: { key } });
    await backToTri(companyId);
  }
}

/**
 * « Site inexistant » depuis Tri : supprime la fiche (et ses contacts, tâches prévues…). Réservé aux profils complets, et seulement pour une fiche vierge :
 * un prospect sans historique, sans tâche faite, sans démo ni agenda. Renvoie de quoi la remettre en place (« Annuler »).
 */
export async function triDeleteCompany(companyId: string, force = false): Promise<{ ok: true; snapshot: string } | { ok: false; error: string; confirm?: boolean }> {
  const user = await currentUser();
  if (!user) return { ok: false, error: "Non connecté" };
  if (user.role === "RESTRICTED") return { ok: false, error: "Action non autorisée pour ce compte" };
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    include: { interactions: { select: { type: true } }, calendarEntries: { select: { status: true, type: true, googleEventId: true } } },
  });
  if (!company) return { ok: false, error: "Entreprise introuvable (déjà supprimée ?)" };
  if (!isProspectStatus(company.status)) return { ok: false, error: "Cette fiche est un client : supprime-la depuis sa fiche." };
  // Un vrai échange (appel, mail, tâche faite, démo) demande une confirmation. Les simples notes (doublon fusionné, contact ajouté depuis
  // LinkedIn ou un fichier, adresse invalide retirée, note de Tri) ne bloquent pas : la fiche part de toute façon dans la Corbeille.
  const exchanged = company.interactions.some((i) => i.type !== "NOTE") || company.calendarEntries.some((e) => e.status === "DONE" || e.type === "DEMO" || e.googleEventId);
  if (exchanged && !force) {
    return { ok: false, confirm: true, error: "Cette fiche a déjà eu un échange (appel, mail, tâche faite ou démo). Supprimer quand même ? Elle reste récupérable dans la Corbeille." };
  }
  const [trashId] = await trashCompanies([companyId], user.uid);
  return { ok: true, snapshot: trashId };
}

/** Remet en place une fiche supprimée depuis Tri (annulation) : elle ressort de la corbeille. */
export async function triRestoreCompany(trashId: string): Promise<void> {
  const user = await currentUser();
  if (!user) throw new Error("Non connecté");
  if (user.role === "RESTRICTED") throw new Error("Action non autorisée pour ce compte");
  await restoreFromTrash(trashId);
}

/** Ajoute un contact depuis « Tri » : un nom, un numéro ou un email suffit. */
export async function triAddContact(companyId: string, formData: FormData): Promise<TriContact> {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const text = (k: string) => String(formData.get(k) ?? "").trim();
  const phone = text("phone");
  const email = text("email");
  const name = text("name");
  if (!name && !phone && !email) throw new Error("Renseigne au moins un nom, un numéro ou un email");
  if (phone && phone.replace(/\D/g, "").length < 6) throw new Error("Numéro de téléphone invalide");
  if (email && !EMAIL_RE.test(email)) throw new Error("Adresse email invalide");
  const linkedin = text("linkedin");
  const existing = await prisma.contact.count({ where: { companyId } });
  const created = await prisma.contact.create({
    data: {
      companyId,
      name: name || "Contact",
      role: text("role") || null,
      phone: phone || null,
      email: email || null,
      linkedin: linkedin ? (/^https?:\/\//i.test(linkedin) ? linkedin : `https://${linkedin}`) : null,
      isDecisionMaker: formData.get("isDecisionMaker") === "on",
      isPrimary: existing === 0,
    },
  });
  if (email) await restartMailIfAwaiting(created.id);
  // 2 emails et 1 mobile atteints : la fiche quitte « À contacter » et son cycle démarre.
  await leaveTri(companyId, me.uid);
  return triContact(created);
}

/**
 * Une adresse mail vient d'être ajoutée à un contact dont la précédente était invalide : le mail repart demain (une seule tâche à la fois).
 * Ne concerne que les fiches qui attendaient une nouvelle adresse ; les autres suivent la file de prospection habituelle.
 */
async function restartMailIfAwaiting(contactId: string) {
  const c = await prisma.contact.findUnique({ where: { id: contactId }, include: { company: { select: { id: true, status: true, relevance: true, assignedToId: true } } } });
  if (!c || (!c.email?.trim() && !c.email2?.trim()) || c.stoppedChannels.includes("EMAIL")) return;
  const { company } = c;
  if (!SEQUENCE_STATUSES.includes(company.status) || company.relevance === null || company.relevance === "LOW") return;
  if (!(await awaitsAddress(company.id))) return;
  const open = await prisma.calendarEntry.count({ where: { contactId: c.id, status: "PLANNED", type: { in: [...CHANNEL_ENTRY_TYPES.EMAIL] } } });
  if (open) return;
  await prisma.calendarEntry.create({
    data: { companyId: company.id, contactId: c.id, ownerId: company.assignedToId ?? (await currentUser())?.uid ?? null, volet: "SALES", type: "EMAIL", date: dayAt(1), notes: "Premier mail à la nouvelle adresse (l'ancienne était invalide)" },
  });
}

/** Ajoute un numéro, un email ou un profil LinkedIn à un contact existant depuis « Tri ». */
export async function triSaveContactDetail(contactId: string, field: "phone" | "email" | "linkedin", value: string): Promise<TriContact & { warning: string | null }> {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const { warning } = await applyContactDetail(contactId, field, value);
  if (field === "email") await restartMailIfAwaiting(contactId);
  const contact = await prisma.contact.findUniqueOrThrow({ where: { id: contactId } });
  await leaveTri(contact.companyId, me.uid);
  return { ...triContact(contact), warning };
}

/**
 * Concurrents en place chez une entreprise (liste vide = pas de concurrent) : ils remplacent les tags « concurrent:… » de la fiche,
 * les autres tags ne changent pas. Renvoie la liste enregistrée.
 */
export async function setCompanyCompetitors(companyId: string, names: string[]): Promise<string[]> {
  if (!(await currentUser())) throw new Error("Non connecté");
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { tags: true } });
  if (!company) throw new Error("Entreprise introuvable");
  const clean = Array.from(new Set(names.map((n) => n.trim().replace(/\s+/g, " ").slice(0, 60)).filter(Boolean)));
  const tags = [...company.tags.filter((t) => !isCompetitorTag(t)), ...clean.map(competitorTag)];
  await prisma.company.update({ where: { id: companyId }, data: { tags } });
  return competitorsOf(tags);
}

/** Ajoute un concurrent à la liste proposée dans le pop-up (ouvert à tous les profils). */
export async function addCompetitorOption(name: string): Promise<void> {
  if (!(await currentUser())) throw new Error("Non connecté");
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!clean) throw new Error("Donne un nom de concurrent");
  await setCompetitorExtras([...(await getCompetitorExtras()), clean]);
}

/** Ajoute une note datée sur la fiche depuis « Tri » (elle s'ajoute aux notes générales). Renvoie les notes à jour. */
export async function triAddNote(companyId: string, text: string): Promise<string> {
  const user = await currentUser();
  if (!user) throw new Error("Non connecté");
  const clean = text.trim();
  if (!clean) throw new Error("La note est vide");
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { notes: true } });
  if (!company) throw new Error("Entreprise introuvable");
  const stamp = `${format(new Date(), "d MMM", { locale: fr })} · ${user.displayName.split(" ")[0]}`;
  const notes = `${company.notes?.trim() ? `${company.notes.trim()}\n` : ""}${stamp} : ${clean}`;
  await prisma.company.update({ where: { id: companyId }, data: { notes } });
  return notes;
}

/**
 * « À contacter » : mentions légales du site (contact « Contact », SIREN) puis Pappers / annuaire (voir completeFromSite, completeFromRegistry).
 * Renvoie de quoi mettre la carte à jour : trouvé ou non (à compléter à la main) pour chacun, contacts et infos de la fiche.
 */
export async function triCompleteFiche(companyId: string) {
  if (!(await currentUser())) throw new Error("Non connecté");
  const site = await completeFromSite(companyId);
  // L'annuaire en panne ne doit pas faire perdre ce que les mentions légales ont donné : la recherche Pappers repassera.
  const registry = await completeFromRegistry(companyId, { siteRead: true }).catch(() => null);
  // Toujours sans secteur (code NAF sans secteur correspondant, rien trouvé) : il se déduit du site.
  const sector = await sectorFromSite(companyId);
  return triCard(companyId, [...site.filled, ...(registry?.filled ?? []), ...sector]);
}

/** Fiche toujours sans secteur : lu sur son site (page d'accueil, nom, adresse) ; renvoie « secteur » s'il a été trouvé. */
async function sectorFromSite(companyId: string): Promise<string[]> {
  const c = await prisma.company.findUnique({ where: { id: companyId }, select: { sector: true } });
  if (c?.sector?.trim() && c.sector !== "Autre") return [];
  return (await readCategory(companyId).catch(() => null)) ? ["sector"] : [];
}

/** État de la carte « À contacter » après une recherche : mêmes règles que la page Tri (mentions légales lues, Pappers cherché ou non). */
async function triCard(companyId: string, filled: string[], warning: string | null = null) {
  const c = await prisma.company.findUnique({ where: { id: companyId }, include: { contacts: true } });
  if (!c) throw new Error("Entreprise introuvable");
  return {
    registry: c.registryCheckedAt ? (c.siren ? ("found" as const) : ("none" as const)) : null,
    legal: c.legalFound === null ? null : c.legalFound ? ("found" as const) : ("none" as const),
    siren: c.siren,
    sector: c.sector,
    filled,
    warning,
    contacts: sortContacts(c.contacts).map(triContact),
    facts: {
      companySector: c.sector,
      companyCity: c.city,
      companySize: c.size,
      companyRevenue: c.revenue,
      companyRevenueYear: c.revenueYear,
      companyNetIncome: c.netIncome,
      companyNetIncomeYear: c.netIncomeYear,
    },
  };
}

/**
 * Lien Pappers (ou SIREN) collé à la main, dans « À contacter » ou sur la fiche (Informations). Le SIREN est enregistré (il remplace celui de la fiche),
 * puis la fiche est mise à jour depuis l'annuaire : raison sociale, NAF, adresse, CA, effectif (remplacés : le lien collé fait foi) et dirigeants.
 */
export async function triSetPappers(companyId: string, input: string) {
  if (!(await currentUser())) throw new Error("Non connecté");
  const siren = extractSiren(input);
  if (!siren) throw new Error("Lien Pappers ou SIREN non reconnu (ex. https://www.pappers.fr/entreprise/nom-900315151)");
  await prisma.company.update({ where: { id: companyId }, data: { siren } });
  const r = await completeFromRegistry(companyId, { siteRead: true, overwrite: true });
  const sector = await sectorFromSite(companyId);
  return triCard(companyId, [...r.filled, ...sector], r.known ? null : "SIREN enregistré, mais l'annuaire n'a pas de fiche pour ce numéro : complète le reste à la main.");
}

// ---------- Pain points : grille par segment (Gestion › Pain points) et pain points de chaque fiche ----------

async function adminOnly() {
  const user = await currentUser();
  if (!user || user.role === "RESTRICTED") throw new Error("Réservé aux administrateurs");
  return user;
}
const cleanText = (v: FormDataEntryValue | string | null, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Segment visé : son identifiant, ou « sector:<nom> » pour la racine d'un secteur du CRM (créée au besoin). */
function targetSegment(nodes: PainNode[], parent: string): { nodes: PainNode[]; id: string } {
  if (!parent.startsWith("sector:")) {
    if (!nodes.some((n) => n.id === parent)) throw new Error("Segment introuvable");
    return { nodes, id: parent };
  }
  const name = cleanText(parent.slice(7), 80);
  if (!name) throw new Error("Secteur manquant");
  const root = rootFor(nodes, name);
  if (root) return { nodes, id: root.id };
  const created: PainNode = { id: crypto.randomUUID(), name, parentId: null, problems: [] };
  return { nodes: [...nodes, created], id: created.id };
}

export async function addPainSegment(parent: string, formData: FormData) {
  await adminOnly();
  const name = cleanText(formData.get("name"), 80);
  if (!name) throw new Error("Donne un nom au segment");
  await updatePainGrid((all) => {
    const t = targetSegment(all, parent);
    if (childrenOf(t.nodes, t.id).some((n) => n.name.toLowerCase() === name.toLowerCase())) return t.nodes;
    return [...t.nodes, { id: crypto.randomUUID(), name, parentId: t.id, problems: [] }];
  });
  revalidatePath("/gestion");
}

export async function renamePainSegment(id: string, formData: FormData) {
  await adminOnly();
  const name = cleanText(formData.get("name"), 80);
  if (!name) throw new Error("Donne un nom au segment");
  await updatePainGrid((all) => all.map((n) => (n.id === id && n.parentId !== null ? { ...n, name } : n)));
  revalidatePath("/gestion");
}

/** Supprime un segment et ses sous-segments ; les fiches gardent le texte des problèmes qu'elles avaient retenus. */
export async function deletePainSegment(id: string) {
  await adminOnly();
  await updatePainGrid((all) => {
    const gone = subtree(all, id);
    return all.filter((n) => !gone.has(n.id));
  });
  revalidatePath("/gestion");
}

export async function addPainProblem(parent: string, formData: FormData) {
  await adminOnly();
  const text = cleanText(formData.get("text"), 300);
  if (!text) throw new Error("Décris le problème");
  await updatePainGrid((all) => {
    const t = targetSegment(all, parent);
    return t.nodes.map((n) => (n.id === t.id && !n.problems.some((p) => p.text.toLowerCase() === text.toLowerCase()) ? { ...n, problems: [...n.problems, { id: crypto.randomUUID(), text }] } : n));
  });
  revalidatePath("/gestion");
}

/** Problème de la grille : texte, et (si le formulaire les envoie) moment d'achat, description, question de découverte, apport de Parcel. */
export async function updatePainProblem(id: string, formData: FormData) {
  await adminOnly();
  const text = cleanText(formData.get("text"), 300);
  if (!text) throw new Error("Décris le problème");
  const details = Object.fromEntries(
    (["moment", "description", "question", "answer"] as const).filter((k) => formData.has(k)).map((k) => [k, cleanText(formData.get(k), 1000) || undefined])
  );
  if (details.moment && !PAIN_MOMENTS.includes(details.moment)) throw new Error("Moment inconnu");
  await updatePainGrid((all) => all.map((n) => ({ ...n, problems: n.problems.map((p) => (p.id === id ? { ...p, ...details, text } : p)) })));
  revalidatePath("/gestion");
}

/** Racine d'un secteur : sa pertinence pour Parcel et la vigilance propre au secteur (vide : retirée). */
export async function updatePainSegmentInfo(id: string, formData: FormData) {
  await adminOnly();
  const fit = cleanText(formData.get("fit"), 60) || undefined;
  const caution = cleanText(formData.get("caution"), 1000) || undefined;
  await updatePainGrid((all) => all.map((n) => (n.id === id ? { ...n, fit, caution } : n)));
  revalidatePath("/gestion");
}

/**
 * Gestion › Pain points : importe un fichier CSV de problèmes par secteur (colonnes Secteur ; Pertinence pour Parcel ; Moment ; Problème ;
 * Description ; Question de découverte ; Apport de Parcel ; Vigilance secteur). Un problème déjà dans la grille (même texte) est complété.
 */
export async function importPainCsv(formData: FormData): Promise<string> {
  await adminOnly();
  const file = formData.get("file");
  if (!(file instanceof File) || !file.size) throw new Error("Choisis un fichier CSV");
  const extras = await getSectorExtras();
  const rows: PainRow[] = parseCsv(await file.text()).flatMap((r) => {
    const col = (start: string, max = 1000) => cleanText(Object.entries(r).find(([k]) => normalizeText(k).startsWith(start))?.[1] ?? "", max);
    const sector = exactSector(col("secteur", 80), extras) ?? col("secteur", 80);
    const text = col("probleme", 300);
    if (!sector || !text) return [];
    const moment = PAIN_MOMENTS.find((m) => normalizeText(m) === normalizeText(col("moment"))) ?? "";
    return [{ sector, text, moment, fit: col("pertinence", 60), description: col("description"), question: col("question"), answer: col("apport"), caution: col("vigilance") }];
  });
  if (!rows.length) throw new Error("Aucune ligne lue : il faut au moins les colonnes « Secteur » et « Problème »");
  let result = { added: 0, updated: 0, sectors: 0 };
  await updatePainGrid((all) => {
    const merged = mergePainRows(all, rows, () => crypto.randomUUID());
    result = merged;
    return merged.nodes;
  });
  revalidatePath("/gestion");
  return `${rows.length} ligne(s) lue(s), ${result.sectors} secteur(s) : ${result.added} problème(s) ajouté(s), ${result.updated} complété(s)`;
}

export async function deletePainProblem(id: string) {
  await adminOnly();
  await updatePainGrid((all) => all.map((n) => ({ ...n, problems: n.problems.filter((p) => p.id !== id) })));
  revalidatePath("/gestion");
}

/** Lit, modifie et enregistre les pain points d'une fiche ; renvoie l'état à jour pour l'écran. */
async function editCompanyPains(companyId: string, fn: (c: { segmentId: string | null; points: CompanyPain[] }) => { segmentId: string | null; points: CompanyPain[] }) {
  if (!(await currentUser())) throw new Error("Non connecté");
  const c = await prisma.company.findUnique({ where: { id: companyId }, select: { painSegmentId: true, painPoints: true } });
  if (!c) throw new Error("Entreprise introuvable");
  const next = fn({ segmentId: c.painSegmentId, points: parsePains(c.painPoints) });
  await prisma.company.update({ where: { id: companyId }, data: { painSegmentId: next.segmentId, painPoints: next.points } });
  revalidatePath(`/companies/${companyId}`);
  return next;
}

export async function setCompanyPainSegment(companyId: string, segmentId: string) {
  const grid = await getPainGrid();
  if (segmentId && !grid.some((n) => n.id === segmentId)) throw new Error("Segment introuvable");
  return editCompanyPains(companyId, (c) => ({ ...c, segmentId: segmentId || null }));
}

/** Coche ou décoche un problème de la grille pour la fiche. */
export async function toggleCompanyPain(companyId: string, problemId: string, on: boolean) {
  const problem = (await getPainGrid()).flatMap((n) => n.problems).find((p) => p.id === problemId);
  if (!problem) throw new Error("Problème introuvable dans la grille");
  return editCompanyPains(companyId, (c) => ({
    ...c,
    points: on
      ? c.points.some((p) => p.problemId === problemId)
        ? c.points
        : [...c.points, { id: crypto.randomUUID(), problemId, text: problem.text, note: "" }]
      : c.points.filter((p) => p.problemId !== problemId),
  }));
}

/** Pain point écrit à la main ; avec `toSegment` (administrateur), il est aussi ajouté à la grille de ce segment. */
export async function addCompanyPain(companyId: string, rawText: string, toSegment: string | null) {
  const text = cleanText(rawText, 300);
  if (!text) throw new Error("Décris le pain point");
  let problemId: string | null = null;
  if (toSegment) {
    await adminOnly();
    const id = crypto.randomUUID();
    await updatePainGrid((all) => {
      if (!all.some((n) => n.id === toSegment)) throw new Error("Segment introuvable");
      const existing = all.flatMap((n) => n.problems).find((p) => p.text.toLowerCase() === text.toLowerCase());
      problemId = existing?.id ?? id;
      return existing ? all : all.map((n) => (n.id === toSegment ? { ...n, problems: [...n.problems, { id, text }] } : n));
    });
    revalidatePath("/gestion");
  }
  return editCompanyPains(companyId, (c) => ({ ...c, points: [...c.points, { id: crypto.randomUUID(), problemId, text, note: "" }] }));
}

export async function setCompanyPainNote(companyId: string, painId: string, note: string) {
  return editCompanyPains(companyId, (c) => ({ ...c, points: c.points.map((p) => (p.id === painId ? { ...p, note: note.trim().slice(0, 1000) } : p)) }));
}

export async function removeCompanyPain(companyId: string, painId: string) {
  return editCompanyPains(companyId, (c) => ({ ...c, points: c.points.filter((p) => p.id !== painId) }));
}

// ---------- Compte rendu de la semaine (Pilotage › Semaine › Compte rendu) ----------

/** Administrateurs seulement ; la semaine est donnée par son lundi (« 2026-10-19 »). */
async function reportWeek(week: string) {
  const user = await currentUser();
  if (!user || user.role === "RESTRICTED") throw new Error("Réservé aux administrateurs");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) throw new Error("Semaine invalide");
  return { user, start: weekOf(new Date(`${week}T12:00`)).start };
}

/** Note écrite à la main dans une partie du compte rendu (Tri, Prospection, Clients, notes générales) ; vide = retirée. */
export async function saveReportNote(week: string, section: string, formData: FormData) {
  const { start } = await reportWeek(week);
  if (!Object.hasOwn(SECTION_TITLES, section)) throw new Error("Partie inconnue");
  const text = String(formData.get("text") ?? "").trim().slice(0, 5000);
  await updateExtras(start, (e) => ({ ...e, notes: { ...e.notes, [section]: text } }));
  revalidatePath("/semaine/rapport");
}

export async function addReportImprovement(week: string, formData: FormData) {
  const { user, start } = await reportWeek(week);
  const text = String(formData.get("text") ?? "").trim().slice(0, 500);
  if (!text) throw new Error("Écris l'amélioration");
  await updateExtras(start, (e) =>
    e.improvements.some((i) => i.text === text) ? e : { ...e, improvements: [...e.improvements, { id: crypto.randomUUID(), text, by: user.displayName, at: new Date().toISOString() }] }
  );
  revalidatePath("/semaine/rapport");
}

export async function removeReportImprovement(week: string, id: string) {
  const { start } = await reportWeek(week);
  await updateExtras(start, (e) => ({ ...e, improvements: e.improvements.filter((i) => i.id !== id) }));
  revalidatePath("/semaine/rapport");
}

/** Envoie le compte rendu en PDF (pièce jointe) depuis la boîte Gmail de la personne connectée, sinon par le SMTP du CRM. */
export async function sendWeekReport(week: string, formData: FormData) {
  const { user, start } = await reportWeek(week);
  const to = String(formData.get("to") ?? "").trim() || REPORT_TO;
  if (!EMAIL_RE.test(to)) throw new Error("Adresse email invalide");
  const [report, extras] = await Promise.all([buildWeekReport(start), getExtras(start)]);
  const pdf = Buffer.from(await reportPdf(report, extras));
  const title = reportTitle(report.start, report.end);
  const filename = `compte-rendu-${weekKey(report.start)}.pdf`;
  const link = `${process.env.APP_URL || "https://crm.parcel-ia.com"}/semaine/rapport?s=${weekKey(report.start)}`;
  const body = `Bonjour,\n\nVoici le ${title.charAt(0).toLowerCase()}${title.slice(1)} (PDF en pièce jointe).\n\nÀ voir aussi dans le CRM : ${link}\n\n${user.displayName}`;
  const account = await getGoogleAccount(user.uid, "MAIL");
  if (hasGmailAccess(account)) await sendGmail(user.uid, { to, subject: title, body, attachments: [{ filename, mime: "application/pdf", data: pdf }] });
  else if (isSmtpConfigured()) await sendMail({ to, subject: title, text: body, attachments: [{ filename, content: pdf, contentType: "application/pdf" }] });
  else throw new Error("Aucune boîte mail connectée : connecte Gmail (Gestion) pour envoyer le compte rendu");
  await updateExtras(start, (e) => ({ ...e, sent: { to, at: new Date().toISOString(), by: user.displayName } }));
  revalidatePath("/semaine/rapport");
}

// ---------- Changement de statut avec pop-up (démo planifiée, attente de test, test, pilotes) ----------

/** Statuts pour lesquels le changement de statut ouvre un pop-up (dates, notes, paramétrage, actions à planifier). */
const STATUS_DIALOG: PipelineStatus[] = ["DEMO_SCHEDULED", "AWAITING_TEST", "TESTING", "PILOT_1", "PILOT_2", "AWAITING_PRODUCTION", "DEPLOYMENT", "STANDBY", "DORMANT", "LOST"];

/** Ce que le pop-up propose de choisir : contacts de l'entreprise (adresses d'envoi), équipe, et Google Agenda pour la visio. */
export async function statusDialogData(companyId: string) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const [company, users, demo, mails] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, include: { contacts: true } }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, displayName: true } }),
    // Le dernier call de démo (fait ou prévu) : jour de début d'attente du test par défaut.
    prisma.calendarEntry.findFirst({ where: { companyId, type: "DEMO", status: { not: "CANCELLED" }, date: { lte: endOfDay(new Date()) } }, orderBy: { date: "desc" }, select: { date: true } }),
    prisma.interaction.findMany({ where: { companyId, type: "EMAIL" }, orderBy: { date: "desc" }, take: 10, include: { author: { select: { id: true, displayName: true } } } }),
  ]);
  if (!company) throw new Error("Entreprise introuvable");
  const team = new Map(users.map((u) => [u.displayName, u.id]));
  return {
    tier: tierFor(company),
    demoDay: demo ? format(demo.date, "yyyy-MM-dd") : null,
    contacts: sortContacts(company.contacts).map((c) => ({
      id: c.id,
      name: c.name,
      role: c.role,
      emails: [c.email, c.email2].filter((m): m is string => !!m?.trim()),
    })),
    users,
    assignedToId: company.assignedToId,
    meId: me.uid,
    googleReady: await googleReady(me.uid),
    // À recontacter : chaleur et résumé déjà notés (pour les reprendre), et les derniers échanges de mails.
    warmth: company.warmth,
    recontactSummary: company.recontactSummary,
    mails: mails.map((m) => ({ id: m.id, day: format(m.date, "d MMM yyyy", { locale: fr }), who: whoLabel(interactionWho(m, team)), subject: m.subject, content: m.content })),
  };
}

/**
 * « À recontacter » : résumé de la relation rédigé par l'IA d'après les derniers échanges (mails, appels, notes, rendez-vous), pour le pop-up.
 * Rien d'inventé : seulement ce que disent les échanges.
 */
export async function summarizeForRecontact(companyId: string): Promise<string> {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const [company, items, users] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { name: true, status: true } }),
    prisma.interaction.findMany({ where: { companyId }, orderBy: { date: "desc" }, take: 25, include: { author: { select: { id: true, displayName: true } } } }),
    prisma.user.findMany({ select: { id: true, displayName: true } }),
  ]);
  if (!company) throw new Error("Entreprise introuvable");
  if (!items.length) throw new Error("Aucun échange à résumer pour l'instant");
  const team = new Map(users.map((u) => [u.displayName, u.id]));
  const lines = items
    .reverse()
    .map((i) => `- ${format(i.date, "d MMM yyyy", { locale: fr })} · ${interactionTypeLabels[i.type]}${i.subject ? ` (${i.subject})` : ""} · ${whoLabel(interactionWho(i, team))} : ${i.content.replace(/\s+/g, " ").slice(0, 600)}`)
    .join("\n");
  return askClaude({
    system:
      "Tu rédiges, en français, le résumé d'une relation commerciale pour un client « À recontacter » : intéressé, mais ce n'est pas le moment. 3 à 5 phrases courtes et factuelles : où on en est, pourquoi ce n'est pas le moment, ce qui le fera bouger, quand et comment reprendre contact. N'invente rien : seulement ce que disent les échanges. Texte brut, sans titre ni puces.",
    prompt: `Entreprise : ${company.name}\nÉchanges (du plus ancien au plus récent) :\n${lines}`,
    maxTokens: 800,
    effort: "low",
  });
}

/** Veille d'une date (heure fixée), en sautant le week-end : un mail de confirmation « la veille » d'une démo du lundi part le vendredi. */
function workdayBefore(date: Date, hour: number) {
  const d = new Date(date);
  d.setDate(d.getDate() - 1);
  if (d.getDay() === 0) d.setDate(d.getDate() - 2);
  else if (d.getDay() === 6) d.setDate(d.getDate() - 1);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function workdayAfter(date: Date, hour: number) {
  const d = new Date(date);
  d.setDate(d.getDate() + 1);
  if (d.getDay() === 6) d.setDate(d.getDate() + 2);
  else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  d.setHours(hour, 0, 0, 0);
  return d;
}

/**
 * Passe une entreprise en « Call de démo planifié » ou « En test » avec ce que le pop-up a recueilli :
 * - démo : date, invitation Google Meet, notes, et les tâches de préparation cochées (confirmation, rappel, préparation, récap) ;
 * - en test : prochain contact (date, canal, notes) et responsable.
 */
export async function changeStatusWithDetails(companyId: string, status: string, formData: FormData): Promise<{ summary: string[] }> {
  if (!STATUS_DIALOG.includes(status as PipelineStatus)) throw new Error("Statut invalide");
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const company = await prisma.company.findUnique({ where: { id: companyId }, include: { contacts: true } });
  if (!company) throw new Error("Entreprise introuvable");

  const asked = String(formData.get("assigneeId") ?? "");
  const assigneeOk = asked ? Boolean(await prisma.user.findUnique({ where: { id: asked }, select: { id: true } })) : false;
  const assignee = assigneeOk ? asked : (company.assignedToId ?? me.uid);
  const lead = pickForChannel(company.contacts, "CALL") ?? sortContacts(company.contacts)[0] ?? null;
  const undo: UndoToken = {
    companyId,
    since: new Date().toISOString(),
    previousStatus: company.status,
    previousFirstContactDate: company.firstContactDate?.toISOString() ?? null,
    reopenIds: [],
    cancelledIds: [],
    createdEntryIds: [],
    interactionIds: [],
    statusChangeIds: [],
    contactRestores: [],
  };
  const ctx: DemoContext = {
    base: { companyId, contactId: lead?.id ?? null, ownerId: assignee, volet: "SALES" as Volet },
    undo,
    contact: lead,
    entry: { companyId, company: { name: company.name } },
  };
  const summary: string[] = [];
  const text = (key: string) => String(formData.get(key) ?? "").trim();
  const addTask = async (type: CalendarEntryType, date: Date, notes: string, contactId: string | null = lead?.id ?? null) => {
    await prisma.calendarEntry.create({ data: { companyId, contactId, ownerId: assignee, volet: "SALES", type, date, notes } });
  };
  const note = async (content: string) => {
    await prisma.interaction.create({ data: { companyId, contactId: lead?.id ?? null, type: "NOTE", content, authorName: me.displayName, authorId: me.uid } });
  };

  if (status === "DEMO_SCHEDULED") {
    // Une seule démo prévue à la fois : la nouvelle remplace l'ancienne.
    const olds = await prisma.calendarEntry.findMany({ where: { companyId, type: "DEMO", status: "PLANNED" } });
    if (olds.length) {
      await prisma.calendarEntry.updateMany({ where: { id: { in: olds.map((d) => d.id) } }, data: { status: "CANCELLED" } });
      for (const d of olds) await removeEvent(d.ownerId, d.googleEventId, d.id);
    }
    const demo = await scheduleDemo(ctx, formData);
    summary.push(...demo.text);
    const tbd = dateTbd(formData);
    const at = dateFromForm(formData, 2, 10);
    const future = (d: Date) => d.getTime() > Date.now() && d.getTime() < at.getTime() + 2 * 86400000;
    if (!tbd && formData.get("prepConfirm") === "on") {
      const d = workdayBefore(at, 9);
      if (future(d)) {
        await addTask("EMAIL", d, "Envoyer le mail de confirmation de la démo");
        summary.push(`mail de confirmation le ${dayLabel(d)}`);
      }
    }
    if (!tbd && formData.get("prepCall") === "on") {
      const d = new Date(at);
      d.setHours(9, 0, 0, 0);
      if (future(d) && d.getTime() < at.getTime() - 30 * 60_000) {
        await addTask("CALL", d, "Rappeler le prospect avant la démo");
        summary.push(`appel de rappel le ${dayLabel(d)}`);
      }
    }
    if (!tbd && formData.get("prepReady") === "on") {
      const d = workdayBefore(at, 16);
      if (future(d)) {
        await addTask("OTHER", d, "Préparer la démo");
        summary.push(`préparation le ${dayLabel(d)}`);
      }
    }
    if (!tbd && formData.get("prepRecap") === "on") {
      const d = workdayAfter(at, 9);
      await addTask("EMAIL", d, "Envoyer le récap de la démo (et la proposition)");
      summary.push(`récap le ${dayLabel(d)}`);
    }
    const notes = text("demoNotes");
    await note(`${tbd ? "Démo décrochée, date pas encore définie" : `Démo planifiée le ${dayLabel(at)} à ${format(at, "HH:mm")}`}${notes ? ` — ${notes}` : ""}`);
  } else if (status === "STANDBY" || status === "DORMANT") {
    // Chaud à recontacter (chaleur de 1 à 5 obligatoire) ou En veille : pas le moment. Tout ce qui était prévu (relances, démo) s'arrête ; une seule tâche, à la date choisie,
    // avec la chaleur (1 à 5) et le résumé, gardés aussi sur la fiche.
    const at = dateFromForm(formData, 30, 10);
    const nextType = (["CALL", "EMAIL", "LINKEDIN"] as const).find((t) => t === text("nextType")) ?? "CALL";
    const warm = status === "STANDBY";
    const warmth = Number(text("warmth"));
    if (warm && (!Number.isInteger(warmth) || warmth < 1 || warmth > 5)) throw new Error("Note la chaleur du client, de 1 à 5");
    const notes = text("summary");
    await prisma.company.update({ where: { id: companyId }, data: { ...(warm ? { warmth } : {}), recontactSummary: notes || null } });
    const open = await prisma.calendarEntry.findMany({
      where: { companyId, status: "PLANNED", type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "DEMO"] } },
      select: { id: true, ownerId: true, googleEventId: true, type: true },
    });
    if (open.length) {
      await prisma.calendarEntry.updateMany({ where: { id: { in: open.map((e) => e.id) } }, data: { status: "CANCELLED" } });
      for (const e of open.filter((x) => x.type === "DEMO")) await removeEvent(e.ownerId, e.googleEventId, e.id);
      summary.push(`${open.length} tâche${open.length > 1 ? "s" : ""} prévue${open.length > 1 ? "s" : ""} arrêtée${open.length > 1 ? "s" : ""}`);
    }
    await addTask(nextType, at, `${warm ? `Recontacter (chaleur ${warmth}/5)` : "Reprendre contact (client en veille)"}${notes ? `\n${notes}` : ""}`);
    summary.push(warm ? `à recontacter le ${dayLabel(at)}, chaleur ${warmth}/5` : `en veille, reprise de contact le ${dayLabel(at)}`);
    if (assignee !== company.assignedToId) {
      await prisma.company.update({ where: { id: companyId }, data: { assignedToId: assignee } });
      summary.push("responsable mis à jour");
    }
    await note(`${warm ? `Chaud à recontacter le ${dayLabel(at)} · chaleur ${warmth}/5` : `En veille, reprise de contact le ${dayLabel(at)}`}${notes ? ` — ${notes}` : ""}`);
  } else if (status === "LOST") {
    // Perdu : pas de date, mais la cause (motif en un clic et précisions) ; tout ce qui était prévu s'arrête.
    const reason = REFUSAL_REASONS.find((r) => r.key === text("reason") && r.key !== "WRONG_PERSON");
    const details = text("details");
    if (!reason) throw new Error("Choisis la cause de la perte");
    if (!details) throw new Error("Précise la cause de la perte");
    const open = await prisma.calendarEntry.findMany({
      where: { companyId, status: "PLANNED", type: { in: ["CALL", "EMAIL", "FOLLOW_UP", "LINKEDIN", "WHATSAPP", "DEMO"] } },
      select: { id: true, ownerId: true, googleEventId: true, type: true },
    });
    if (open.length) {
      await prisma.calendarEntry.updateMany({ where: { id: { in: open.map((e) => e.id) } }, data: { status: "CANCELLED" } });
      for (const e of open.filter((x) => x.type === "DEMO")) await removeEvent(e.ownerId, e.googleEventId, e.id);
      summary.push(`${open.length} tâche${open.length > 1 ? "s" : ""} prévue${open.length > 1 ? "s" : ""} arrêtée${open.length > 1 ? "s" : ""}`);
    }
    await note(`Perdu · ${reason.label} — ${details}`);
    summary.push(`cause : ${reason.label.toLowerCase()}`);
  } else {
    // Attente de test, test, attente de pilote, pilote, déployé : pas de date d'appel imposée (proposée seulement si on la demande).
    const tier = tierFor(company);
    const plan = planOf(company.clientPlan);
    const today = format(new Date(), "yyyy-MM-dd");
    const dayOf = (key: string, fallback: string) => (DAY_RE.test(text(key)) ? text(key) : fallback);
    const day = (d: string) => format(new Date(`${d}T12:00`), "d MMM", { locale: fr });
    const lines: string[] = [];
    if (status === "AWAITING_TEST") {
      plan.awaitingSince = dayOf("since", today);
      lines.push(`en attente depuis le ${day(plan.awaitingSince)}`);
      // Chaleur de 1 à 5 (à quel point il est intéressé), gardée sur la fiche.
      const warmth = Number(text("warmth"));
      if (Number.isInteger(warmth) && warmth >= 1 && warmth <= 5) {
        await prisma.company.update({ where: { id: companyId }, data: { warmth } });
        lines.push(`chaleur ${warmth}/5`);
      }
    } else if (status === "TESTING") {
      const start = dayOf("start", today);
      const end = dayOf("end", format(addDays(new Date(`${start}T12:00`), TEST_DAYS), "yyyy-MM-dd"));
      if (end < start) throw new Error("La fin du test doit suivre son début");
      plan.TESTING = { start, end };
      // Notes du test, affichées dans Clients (« En test »).
      if (text("trialNotes")) plan.testNotes = text("trialNotes").slice(0, 600);
      // Nouveau test : un ancien call de fin de test encore prévu ne fixe plus la fin (elle se rallonge dans Clients).
      await prisma.calendarEntry.updateMany({ where: { companyId, status: "PLANNED", notes: TEST_END_NOTE }, data: { status: "CANCELLED" } });
      lines.push(`test du ${day(start)} au ${day(end)}`);
    } else if (status === "PILOT_1") {
      const end = dayOf("testEnd", today);
      plan.TESTING = { ...plan.TESTING, end };
      lines.push(`test fini le ${day(end)}`);
      const opinion = text("opinion");
      if (opinion) lines.push(`avis : ${opinion}`);
      const next = ({ yes: "passage au pilote probable", maybe: "passage au pilote à confirmer", no: "passage au pilote peu probable" } as Record<string, string>)[text("next")];
      if (next) lines.push(next);
    } else if (status === "PILOT_2") {
      const start = dayOf("start", today);
      plan.PILOT_2 = { ...plan.PILOT_2, start };
      lines.push(`pilote depuis le ${day(start)}`);
    }
    // Paramétrage d'un pilote, ou d'un déploiement en Tier 1 et 2 : part du trafic, catégorie, point d'entrée.
    if (status === "PILOT_2" || (status === "DEPLOYMENT" && tier !== "T3")) {
      const pct = Number(text("traffic").replace(",", "."));
      const settings: StageSettings = {
        ...(text("traffic") && Number.isFinite(pct) && pct >= 0 && pct <= 100 ? { traffic: Math.round(pct * 10) / 10 } : {}),
        ...(text("scope") ? { scope: text("scope").slice(0, 120) } : {}),
        ...(text("entry") ? { entry: text("entry").slice(0, 120) } : {}),
      };
      if (Object.keys(settings).length) {
        plan.settings = { ...plan.settings, [status]: settings };
        if (settings.traffic != null) lines.push(`${settings.traffic.toLocaleString("fr-FR")} % du trafic`);
        if (settings.scope) lines.push(`catégorie : ${settings.scope}`);
        if (settings.entry) lines.push(`point d'entrée : ${settings.entry}`);
      }
    }
    if (formData.get("docsField") === "1") lines.push(formData.get("docs") === "on" ? "documentation envoyée" : "documentation pas encore envoyée");
    const notes = text("trialNotes");
    // Appel ou mail à une date : seulement s'il est demandé (pour l'attente de pilote, c'est le call de fin de test).
    if (formData.get("withCall") === "on") {
      const at = dateFromForm(formData, 2, 10);
      const nextType = (["CALL", "EMAIL", "LINKEDIN"] as const).find((t) => t === text("nextType")) ?? "CALL";
      const point = status === "PILOT_1" ? TEST_END_NOTE : status === "PILOT_2" ? "Point pilote" : status === "DEPLOYMENT" ? "Point de suivi" : "Point sur l'essai";
      await prisma.calendarEntry.updateMany({
        where: { companyId, status: "PLANNED", OR: [{ notes: { startsWith: "Point sur l'essai" } }, { notes: { startsWith: "Point pilote" } }, { notes: { startsWith: "Point de suivi" } }, ...(status === "PILOT_1" ? [{ notes: TEST_END_NOTE }] : [])] },
        data: { status: "CANCELLED" },
      });
      await addTask(nextType, at, status === "PILOT_1" ? TEST_END_NOTE : `${point}${notes ? `\n${notes}` : ""}`);
      lines.push(`${status === "PILOT_1" ? "call de fin de test" : "prochain contact"} le ${dayLabel(at)}`);
    }
    await prisma.company.update({ where: { id: companyId }, data: { clientPlan: plan as Prisma.InputJsonValue, ...(assignee !== company.assignedToId ? { assignedToId: assignee } : {}) } });
    if (assignee !== company.assignedToId) summary.push("responsable mis à jour");
    summary.push(...lines);
    await note(`${statusName(status as PipelineStatus)} : ${lines.join(", ") || "statut changé"}${notes ? ` — ${notes}` : ""}`);
  }

  if (await setStatus(companyId, status as PipelineStatus, status === "DEMO_SCHEDULED" ? bookedAt(formData) : undefined)) {
    summary.push(`statut « ${statusName(status as PipelineStatus)} »`);
    if (status === "DEMO_SCHEDULED" && bookedAt(formData)) summary.push("comptée dans les démos de la semaine dernière");
  }
  await settle();
  return { summary };
}

const COMPANY_RELEVANCES: CompanyRelevance[] = ["EXTREMELY", "VERY", "MEDIUM", "LOW"];

export async function updateCompanyRelevance(companyId: string, relevance: string) {
  const value = COMPANY_RELEVANCES.includes(relevance as CompanyRelevance) ? (relevance as CompanyRelevance) : null;
  await prisma.company.update({ where: { id: companyId }, data: { relevance: value } });
  refreshAll();
}

// ---------- Groupes : une fiche de groupe réunit plusieurs marques (un seul niveau) ----------

type GroupResult = { ok: true } | { ok: false; error: string };

/** Rattache une marque à son groupe (une autre fiche du CRM), ou la détache (groupId null). Un groupe n'entre jamais dans un autre groupe. */
export async function setCompanyGroup(companyId: string, groupId: string | null): Promise<GroupResult> {
  if (!(await currentUser())) return { ok: false, error: "Non connecté" };
  if (groupId) {
    if (groupId === companyId) return { ok: false, error: "Une entreprise ne peut pas être son propre groupe." };
    const [group, members] = await Promise.all([
      prisma.company.findUnique({ where: { id: groupId }, select: { name: true, group: { select: { name: true } } } }),
      prisma.company.count({ where: { groupId: companyId } }),
    ]);
    if (!group) return { ok: false, error: "Groupe introuvable." };
    if (group.group) return { ok: false, error: `${group.name} fait déjà partie du groupe ${group.group.name} : choisis plutôt ${group.group.name}.` };
    if (members) return { ok: false, error: "Cette fiche est déjà un groupe (elle a ses marques) : un groupe n'entre pas dans un autre groupe." };
  }
  await prisma.company.update({ where: { id: companyId }, data: { groupId } });
  refreshAll();
  return { ok: true };
}

/** « Retirer du groupe » (fiche de la marque ou liste des marques du groupe). */
export async function detachFromGroup(companyId: string) {
  await setCompanyGroup(companyId, null);
}

/** Crée la fiche du groupe (à classer dans Tri comme toute nouvelle entreprise) et y rattache la marque. */
export async function createCompanyGroup(companyId: string, name: string): Promise<GroupResult & { id?: string }> {
  const me = await currentUser();
  if (!me) return { ok: false, error: "Non connecté" };
  const clean = name.trim().slice(0, 120);
  if (!clean) return { ok: false, error: "Donne le nom du groupe." };
  const brand = await prisma.company.findUnique({ where: { id: companyId }, select: { assignedToId: true, _count: { select: { members: true } } } });
  if (!brand) return { ok: false, error: "Entreprise introuvable." };
  if (brand._count.members) return { ok: false, error: "Cette fiche est déjà un groupe (elle a ses marques)." };
  const group = await prisma.company.create({ data: { name: clean, assignedToId: brand.assignedToId ?? me.uid } });
  await prisma.company.update({ where: { id: companyId }, data: { groupId: group.id } });
  refreshAll();
  return { ok: true, id: group.id };
}

/** Fiche A sans décideur nommé : cherche le dirigeant dans l'annuaire des entreprises et l'ajoute aux contacts. */
export async function findCompanyDecider(companyId: string): Promise<{ name: string | null }> {
  if (!(await currentUser())) throw new Error("Non connecté");
  const name = await findDecider(companyId);
  refreshAll();
  return { name };
}

/** Créneaux d'appels de l'équipe (Gestion › Cycle de vente) : « 10:00 » à « 11:30 », deux au plus. */
export async function saveCallSlots(formData: FormData) {
  await requireAdmin();
  const parts = [0, 1]
    .map((i) => [String(formData.get(`start${i}`) ?? "").trim(), String(formData.get(`end${i}`) ?? "").trim()])
    .filter(([a, b]) => a && b)
    .map(([a, b]) => `${a}-${b}`);
  const value = formatSlots(parseSlots(parts.join(",")));
  await prisma.setting.upsert({ where: { key: CALL_SLOTS_KEY }, create: { key: CALL_SLOTS_KEY, value }, update: { value } });
  refreshAll();
}

/** Branche Calendly (jeton d'accès personnel) : les réservations créent les démos toutes seules. Le jeton n'est jamais réaffiché. */
export async function connectCalendlyAction(formData: FormData): Promise<{ ok: boolean; message: string }> {
  await requireAdmin();
  const token = String(formData.get("token") ?? "").trim();
  if (token.length < 20) return { ok: false, message: "Colle le jeton d'accès personnel Calendly (Intégrations › API et webhooks)." };
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const base = process.env.APP_URL || (host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : null);
  if (!base) return { ok: false, message: "Adresse du CRM inconnue (APP_URL)." };
  const r = await connectCalendly(token, `${base.replace(/\/$/, "")}/api/calendly/webhook`);
  refreshAll();
  return r.ok ? { ok: true, message: "Calendly est branché : les prochaines réservations créeront les démos." } : { ok: false, message: r.error };
}

export async function disconnectCalendlyAction() {
  await requireAdmin();
  await disconnectCalendly();
  refreshAll();
}

/** Séquence automatique des petits Shopify : activée ou non, et la boîte qui écrit aux fiches sans responsable. */
export async function setAutoSequence(formData: FormData) {
  await requireAdmin();
  const on = formData.get("on") === "on" ? "on" : "off";
  const sender = String(formData.get("sender") ?? "");
  await prisma.setting.upsert({ where: { key: AUTO_SEQUENCE_KEY }, create: { key: AUTO_SEQUENCE_KEY, value: on }, update: { value: on } });
  if (sender && (await prisma.user.findUnique({ where: { id: sender }, select: { id: true } })))
    await prisma.setting.upsert({ where: { key: AUTO_SENDER_KEY }, create: { key: AUTO_SENDER_KEY, value: sender }, update: { value: sender } });
  else await prisma.setting.deleteMany({ where: { key: AUTO_SENDER_KEY } });
  refreshAll();
}

/** Rapport du lundi : la boîte Gmail qui l'envoie et ses destinataires (vide : réglage par défaut). */
export async function saveMondayReport(formData: FormData) {
  await requireAdmin();
  const ids = new Set((await prisma.user.findMany({ select: { id: true } })).map((u) => u.id));
  const sender = String(formData.get("sender") ?? "");
  const to = formData.getAll("to").map(String).filter((id) => ids.has(id)).join(",");
  for (const [key, value] of [[REPORT_SENDER_KEY, ids.has(sender) ? sender : ""], [REPORT_TO_KEY, to]]) {
    if (value) await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    else await prisma.setting.deleteMany({ where: { key } });
  }
  refreshAll();
}

/** « Envoyer maintenant » : enregistre le réglage, envoie le rapport et revient sur la page avec le résultat. */
export async function sendMondayReportNow(formData: FormData) {
  await saveMondayReport(formData);
  let message: string;
  try {
    const r = await sendMondayReport();
    message = "sent" in r ? `Rapport envoyé à ${r.to.join(", ")}${r.via === "smtp" ? " (par le SMTP du CRM)" : ""}.` : `Rien n'est parti : ${r.skipped}.`;
  } catch (e) {
    message = `Envoi impossible : ${e instanceof Error ? e.message : String(e)}`;
  }
  redirect(`/gestion?rapport=${encodeURIComponent(message)}#cadence`);
}

/** Objectif de démos par semaine d'un commercial (page Semaine) ; vide : calcul automatique (moyenne des 4 semaines + 10 %). */
export async function setDemoTarget(userId: string, formData: FormData) {
  await requireAdmin();
  const raw = String(formData.get("target") ?? "").trim();
  const value = Number(raw);
  if (!raw || !Number.isFinite(value) || value < 1) await prisma.setting.deleteMany({ where: { key: demoTargetKey(userId) } });
  else {
    const v = String(Math.min(100, Math.round(value)));
    await prisma.setting.upsert({ where: { key: demoTargetKey(userId) }, create: { key: demoTargetKey(userId), value: v }, update: { value: v } });
  }
  refreshAll();
}

/** Personnalisation des mails par l'IA d'après le site de la fiche ([Univers], [Catégorie], [Cas d'usage]…), relancée à la demande. */
export async function personalizeCompanyMails(companyId: string): Promise<{ ok: boolean; filled: number }> {
  if (!(await currentUser())) throw new Error("Non connecté");
  const vars = await personalizeCompany(companyId);
  refreshAll();
  return { ok: !!vars, filled: vars ? Object.keys(vars).length : 0 };
}

/** Niveau de prospection choisi à la main sur la fiche ("" : retour au calcul automatique). */
export async function setCompanyTier(companyId: string, tier: string) {
  if (!(await currentUser())) throw new Error("Non connecté");
  await setTier(companyId, isTier(tier) ? tier : null);
  refreshAll();
}

const COMPANY_CMS_OPTIONS: CompanyCms[] = ["SHOPIFY", "PRESTASHOP", "WOOCOMMERCE", "MAGENTO", "BIGCOMMERCE", "WIX", "SQUARESPACE", "OTHER"];

export async function updateCompanySource(companyId: string, source: string) {
  const value = leadSourceOrder.includes(source as LeadSource) ? (source as LeadSource) : null;
  await prisma.company.update({ where: { id: companyId }, data: { source: value } });
  refreshAll();
}

/** Secteur choisi d'un clic (carte du Tri) : un des secteurs de la liste, vide = retiré. */
export async function updateCompanySector(companyId: string, sector: string) {
  if (!(await currentUser())) throw new Error("Non connecté");
  const value = sector && (await getSectorOptions()).includes(sector) ? sector : null;
  await prisma.company.update({ where: { id: companyId }, data: { sector: value } });
  refreshAll();
}

export async function updateCompanyCms(companyId: string, cms: string) {
  const value = COMPANY_CMS_OPTIONS.includes(cms as CompanyCms) ? (cms as CompanyCms) : null;
  await prisma.company.update({ where: { id: companyId }, data: { cms: value } });
  refreshAll();
}

// ---------- Secteurs standardisés ----------

/**
 * Applique la standardisation des secteurs : chaque ancien intitulé devient le secteur choisi (toutes les fiches concernées).
 * `mapping` : ancien secteur (exact) → nouveau secteur. Les entrées vides ou identiques sont ignorées.
 */
export async function applySectorMapping(mapping: Record<string, string>): Promise<{ companies: number; sectors: number }> {
  await requireAdmin();
  const extras = await getSectorExtras();
  let companies = 0;
  let sectors = 0;
  for (const [from, rawTo] of Object.entries(mapping)) {
    const to = rawTo.trim();
    if (!from || !to || from === to) continue;
    // Seul un secteur de la liste (ou un secteur ajouté) est accepté comme destination : c'est tout l'intérêt de la standardisation.
    if (!exactSector(to, extras)) throw new Error(`« ${to} » n'est pas un secteur de la liste`);
    const target = exactSector(to, extras)!;
    const r = await prisma.company.updateMany({ where: { sector: from }, data: { sector: target } });
    if (r.count) {
      companies += r.count;
      sectors++;
    }
  }
  refreshAll();
  return { companies, sectors };
}

/** Ajoute un secteur à la liste (en plus de la liste standard). */
export async function addSectorOption(name: string) {
  await requireAdmin();
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!clean) throw new Error("Donne un nom de secteur");
  const extras = await getSectorExtras();
  if (exactSector(clean, extras)) throw new Error("Ce secteur existe déjà");
  await setSectorExtras([...extras, clean]);
  refreshAll();
}

/** Retire un secteur ajouté à la main (les fiches qui l'utilisent gardent leur valeur, à standardiser ensuite). */
export async function removeSectorOption(name: string) {
  await requireAdmin();
  await setSectorExtras((await getSectorExtras()).filter((e) => e !== name));
  refreshAll();
}

// ---------- Tags ----------

export async function addCompanyTag(companyId: string, formData: FormData) {
  const raw = String(formData.get("tag") ?? "").trim();
  if (!raw) return;
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { tags: true } });
  if (!company) return;
  const tags = Array.from(new Set([...company.tags, raw]));
  await prisma.company.update({ where: { id: companyId }, data: { tags } });
  refreshAll();
}

export async function removeCompanyTag(companyId: string, tag: string) {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { tags: true } });
  if (!company) return;
  await prisma.company.update({ where: { id: companyId }, data: { tags: company.tags.filter((t) => t !== tag) } });
  refreshAll();
}

// ---------- Ajout rapide depuis LinkedIn ----------

export async function quickAddFromLinkedin(formData: FormData) {
  await blockIfRestricted();
  const me = await currentUser();
  const raw = String(formData.get("urls") ?? "");
  const urls = raw.split(/\r?\n/).map((u) => u.trim()).filter(Boolean);

  let added = 0;
  for (const url of urls) {
    if (!/^https?:\/\//i.test(url)) continue;
    const existing = await prisma.company.findFirst({ where: { linkedin: url } });
    if (existing) continue;

    const slug = url.replace(/\/$/, "").split("/").pop() ?? "";
    const name = slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim() || "Nouveau contact LinkedIn";

    const company = await prisma.company.create({
      data: {
        name,
        linkedin: url,
        status: "TO_CONTACT",
        source: "LINKEDIN",
        notes: "Ajouté rapidement depuis un profil LinkedIn — fiche à compléter.",
      },
    });
    await prisma.statusChange.create({ data: { companyId: company.id, status: "TO_CONTACT", userId: me?.uid ?? null } });
    fireRules({ trigger: "COMPANY_CREATED", companyId: company.id, actorId: me?.uid ?? null });
    added++;
  }

  refreshAll();
  redirect(`/companies?linkedinAdded=${added}`);
}


// ---------- Contacts ----------

export async function createContact(companyId: string, formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Le nom du contact est obligatoire");

  const existing = await prisma.contact.count({ where: { companyId } });
  await prisma.contact.create({
    data: {
      name,
      email: cleanEmail(formData.get("email") as string | null),
      email2: cleanEmail(formData.get("email2") as string | null),
      phone: cleanPhone(formData.get("phone") as string | null),
      phone2: cleanPhone(formData.get("phone2") as string | null),
      linkedin: emptyToNull(formData.get("linkedin")),
      role: emptyToNull(formData.get("role")),
      isDecisionMaker: formData.get("isDecisionMaker") === "on",
      isPrimary: existing === 0,
      companyId,
    },
  });
  await settle();
}

/**
 * Ajoute un contact à l'entreprise depuis la prospection (une personne trouvée au téléphone, sur LinkedIn…).
 * Avec « cibler », la tâche en cours lui est transférée ; sinon il entre dans la séquence dès qu'une place se libère
 * (tout de suite, avec un décalage, pour les entreprises très pertinentes).
 */
export async function addProspectContact(entryId: string, formData: FormData) {
  const entry = await prisma.calendarEntry.findUnique({ where: { id: entryId } });
  if (!entry || !entry.companyId) throw new Error("Tâche introuvable");
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Le nom du contact est obligatoire");
  const me = await currentUser();

  const existing = await prisma.contact.count({ where: { companyId: entry.companyId } });
  const contact = await prisma.contact.create({
    data: {
      name,
      email: emptyToNull(formData.get("email")),
      email2: emptyToNull(formData.get("email2")),
      phone: emptyToNull(formData.get("phone")),
      phone2: emptyToNull(formData.get("phone2")),
      linkedin: emptyToNull(formData.get("linkedin")),
      role: emptyToNull(formData.get("role")),
      isDecisionMaker: formData.get("isDecisionMaker") === "on",
      isPrimary: existing === 0,
      companyId: entry.companyId,
    },
  });

  if (formData.get("target") === "on" && entry.status === "PLANNED") {
    await prisma.calendarEntry.update({ where: { id: entryId }, data: { contactId: contact.id } });
  } else {
    // Séquence déjà entamée : le nouveau contact peut la rejoindre. Sinon elle démarrera au premier résultat enregistré.
    const started = await prisma.calendarEntry.count({ where: { companyId: entry.companyId, status: "DONE", type: { in: PROSPECTING_TYPES } } });
    if (started > 0) {
      await ensureCycleStep(entry.companyId, { ownerId: entry.ownerId ?? me?.uid ?? null, volet: entry.volet, authorName: me?.displayName, authorId: me?.uid });
    }
  }
  await settle();
  return { id: contact.id, name: contact.name };
}

export async function setPrimaryContact(contactId: string) {
  const contact = await prisma.contact.findUnique({ where: { id: contactId } });
  if (!contact) return;
  await prisma.contact.updateMany({ where: { companyId: contact.companyId }, data: { isPrimary: false } });
  await prisma.contact.update({ where: { id: contactId }, data: { isPrimary: true } });
  refreshAll();
}

/** Ma journée › « À appeler » : met ce contact dans ma liste d'appels (on = true) ou l'en retire. Rejouer la même action ne change rien. */
export async function setCallList(contactId: string, on: boolean) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi d'abord");
  if (on) await prisma.callListItem.createMany({ data: [{ userId: me.uid, contactId }], skipDuplicates: true });
  else await prisma.callListItem.deleteMany({ where: { userId: me.uid, contactId } });
  refreshAll();
}

export async function updateContact(contactId: string, formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Le nom du contact est obligatoire");

  // Les champs absents du formulaire (ex. formulaire simplifié) sont laissés tels quels.
  const optional = (key: string) => (formData.has(key) ? emptyToNull(formData.get(key)) : undefined);
  const optionalPhone = (key: string) => (formData.has(key) ? cleanPhone(formData.get(key) as string | null) : undefined);
  const optionalEmail = (key: string) => (formData.has(key) ? cleanEmail(formData.get(key) as string | null) : undefined);
  await prisma.contact.update({
    where: { id: contactId },
    data: {
      name,
      email: cleanEmail(formData.get("email") as string | null),
      phone: cleanPhone(formData.get("phone") as string | null),
      role: emptyToNull(formData.get("role")),
      email2: optionalEmail("email2"),
      phone2: optionalPhone("phone2"),
      linkedin: optional("linkedin"),
      isDecisionMaker: formData.has("decisionField") ? formData.get("isDecisionMaker") === "on" : undefined,
    },
  });
  await settle();
}

/** Un autre contact (d'une autre fiche ou de la même) a déjà ce numéro ou cet email ? Sert à prévenir, pas à refuser. */
async function findDuplicateDetail(field: "phone" | "email", value: string, excludeContactId: string): Promise<string | null> {
  if (field === "email") {
    const dup = await prisma.contact.findFirst({
      where: { id: { not: excludeContactId }, OR: [{ email: { equals: value, mode: "insensitive" } }, { email2: { equals: value, mode: "insensitive" } }] },
      select: { name: true, company: { select: { name: true } } },
    });
    return dup ? `Cette adresse est déjà enregistrée chez ${dup.name} (${dup.company.name}).` : null;
  }
  const tail = value.replace(/\D/g, "").slice(-9);
  if (tail.length < 8) return null;
  const rows = await prisma.$queryRaw<{ name: string; companyName: string }[]>`
    SELECT k."name", c."name" AS "companyName" FROM "Contact" k JOIN "Company" c ON c."id" = k."companyId"
    WHERE k."id" <> ${excludeContactId}
      AND (RIGHT(regexp_replace(COALESCE(k."phone", ''), '\D', '', 'g'), 9) = ${tail} OR RIGHT(regexp_replace(COALESCE(k."phone2", ''), '\D', '', 'g'), 9) = ${tail})
    LIMIT 1`;
  return rows[0] ? `Ce numéro est déjà enregistré chez ${rows[0].name} (${rows[0].companyName}).` : null;
}

/**
 * Valide et applique une coordonnée à un contact (téléphone, email ou profil LinkedIn) sans toucher au reste du contact.
 * Le numéro ou l'adresse est retrouvé dans ce qui est collé et écrit au même format ; un doublon chez un autre contact est signalé (`warning`).
 */
async function applyContactDetail(contactId: string, field: "phone" | "email" | "linkedin", value: string) {
  const v = String(value ?? "").trim();
  if (!v) throw new Error("Rien à enregistrer");
  const contact = await prisma.contact.findUnique({
    where: { id: contactId },
    select: { companyId: true, phone: true, phone2: true, email: true, email2: true },
  });
  if (!contact) throw new Error("Contact introuvable");

  let data: { phone?: string; phone2?: string; email?: string; email2?: string; linkedin?: string };
  let warning: string | null = null;
  if (field === "phone") {
    const parsed = parsePhone(v);
    if ("error" in parsed) throw new Error(parsed.error);
    const same = (stored: string | null) => !!stored && stored.replace(/\D/g, "").slice(-9) === parsed.value.replace(/\D/g, "").slice(-9);
    if (same(contact.phone) || same(contact.phone2)) throw new Error("Ce numéro est déjà enregistré pour ce contact");
    if (!contact.phone?.trim()) data = { phone: parsed.value };
    else if (!contact.phone2?.trim()) data = { phone2: parsed.value };
    else throw new Error("Ce contact a déjà deux numéros : modifie-le depuis la fiche");
    warning = await findDuplicateDetail("phone", parsed.value, contactId);
  } else if (field === "email") {
    const parsed = parseEmail(v);
    if ("error" in parsed) throw new Error(parsed.error);
    if (contact.email?.toLowerCase() === parsed.value || contact.email2?.toLowerCase() === parsed.value) throw new Error("Cette adresse est déjà enregistrée pour ce contact");
    if (!contact.email?.trim()) data = { email: parsed.value };
    else if (!contact.email2?.trim()) data = { email2: parsed.value };
    else throw new Error("Ce contact a déjà deux adresses : modifie-le depuis la fiche");
    warning = await findDuplicateDetail("email", parsed.value, contactId);
  } else if (field === "linkedin") {
    data = { linkedin: /^https?:\/\//i.test(v) ? v : `https://${v}` };
  } else {
    throw new Error("Champ inconnu");
  }
  await prisma.contact.update({ where: { id: contactId }, data });
  return { companyId: contact.companyId, warning };
}

/** Complète une coordonnée d'un contact (téléphone, email ou profil LinkedIn) depuis la fiche, sans toucher au reste du contact. */
export async function saveContactDetail(contactId: string, field: "phone" | "email" | "linkedin", value: string): Promise<{ warning: string | null }> {
  const { warning } = await applyContactDetail(contactId, field, value);
  await settle();
  return { warning };
}

/** Remet un contact arrêté dans la séquence : ses canaux sont réactivés et le moteur peut le relancer. */
export async function resumeContact(contactId: string) {
  // Décision explicite : ses coordonnées ne sont plus considérées comme invalides ou introuvables.
  const before = await prisma.contact.findUnique({ where: { id: contactId }, select: { id: true, email: true, email2: true, linkedin: true } });
  if (before) await forgetDead(before);
  const contact = await prisma.contact.update({ where: { id: contactId }, data: { stoppedChannels: [] }, select: { companyId: true } });
  const company = await prisma.company.findUnique({ where: { id: contact.companyId }, select: { assignedToId: true } });
  await ensureCycleStep(contact.companyId, { ownerId: company?.assignedToId ?? (await currentUser())?.uid ?? null, volet: "SALES" });
  await settle();
}

/** Cible une autre personne de l'entreprise pour une tâche de prospection (depuis le cockpit). */
export async function switchEntryContact(entryId: string, contactId: string) {
  await assertOwnEntries([entryId]);
  const entry = await prisma.calendarEntry.findUnique({ where: { id: entryId }, select: { companyId: true, status: true, type: true } });
  if (!entry || !entry.companyId || entry.status !== "PLANNED") throw new Error("Tâche introuvable");
  const contact = await prisma.contact.findFirst({ where: { id: contactId, companyId: entry.companyId }, select: { id: true, name: true, stoppedChannels: true } });
  if (!contact) throw new Error("Contact introuvable");
  const channel = channelOfEntry(entry.type);
  if (contact.stoppedChannels.includes(channel)) throw new Error(stoppedMessage(contact.name, channel));
  await prisma.calendarEntry.update({ where: { id: entryId }, data: { contactId } });
  refreshAll();
}

export async function deleteContact(contactId: string) {
  const contact = await prisma.contact.findUnique({ where: { id: contactId } });
  await prisma.contact.delete({ where: { id: contactId } });
  if (contact?.isPrimary) {
    const next = await prisma.contact.findFirst({ where: { companyId: contact.companyId }, orderBy: { createdAt: "asc" } });
    if (next) await prisma.contact.update({ where: { id: next.id }, data: { isPrimary: true } });
  }
  await settle();
}

// ---------- Notes & interactions ----------

export async function createNote(companyId: string, formData: FormData) {
  const content = String(formData.get("content") ?? "").trim();
  if (!content) return;
  const contactId = emptyToNull(formData.get("contactId"));
  const user = await currentUser();

  await prisma.interaction.create({
    data: {
      type: "NOTE",
      content,
      companyId,
      contactId: contactId ?? undefined,
      authorName: user?.displayName,
      authorId: user?.uid ?? null,
    },
  });
  refreshAll();
}

export async function deleteInteraction(interactionId: string) {
  await prisma.interaction.delete({ where: { id: interactionId } });
  refreshAll();
}

// ---------- Emails ----------

export async function createEmailTemplate(formData: FormData) {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const raw = String(formData.get("channel") ?? "EMAIL");
  const channel = (["EMAIL", "LINKEDIN", "CALL", "WHATSAPP"].includes(raw) ? raw : "EMAIL") as "EMAIL" | "LINKEDIN" | "CALL" | "WHATSAPP";
  const volet = parseVolet(formData.get("volet"));
  if (!name || !body) throw new Error("Nom et contenu sont obligatoires");
  if (channel === "EMAIL" && !subject) throw new Error("L'objet est obligatoire pour un email");

  const stage = String(formData.get("stage") ?? "");
  await prisma.emailTemplate.create({ data: { name, subject, body, channel, volet, stage: isCycleStage(stage) ? stage : null, ...parseTargets(formData.getAll("roles"), formData.getAll("cms"), formData.getAll("sectors"), formData.getAll("tiers")) } });
  refreshAll();
}

/**
 * Enregistre un modèle depuis l'éditeur (cockpit, fiche ou Gestion) : modifie un de tes modèles, ou en crée un à partir
 * d'un modèle par défaut du CRM (« Personnaliser »). Réservé aux comptes qui gèrent les modèles (pas les profils restreints).
 */
export async function saveTemplate(input: { id?: string; channel: string; name: string; subject: string; body: string; roles?: string[]; cms?: string[]; sectors?: string[]; tiers?: string[]; stage?: string | null }): Promise<{ id: string }> {
  await blockIfRestricted();
  const name = String(input.name ?? "").trim();
  const subject = String(input.subject ?? "").trim();
  const body = String(input.body ?? "").trim();
  const channel = (["EMAIL", "LINKEDIN", "CALL", "WHATSAPP"].includes(input.channel) ? input.channel : "EMAIL") as "EMAIL" | "LINKEDIN" | "CALL" | "WHATSAPP";
  if (!name || !body) throw new Error("Nom et contenu sont obligatoires");
  if (channel === "EMAIL" && !subject) throw new Error("L'objet est obligatoire pour un email");
  // Fonctions, CMS, secteurs et Tiers visés : gardés tels quels quand l'éditeur ne les envoie pas.
  const { roles, cms, sectors, tiers } = parseTargets(input.roles ?? [], input.cms ?? [], input.sectors ?? [], input.tiers ?? []);
  const targets = {
    ...(input.roles || input.cms ? { roles, cms } : {}),
    ...(input.sectors ? { sectors } : {}),
    ...(input.tiers ? { tiers } : {}),
    // Étape du schéma : gardée telle quelle quand l'éditeur ne l'envoie pas.
    ...(input.stage === undefined ? {} : { stage: isCycleStage(input.stage) ? input.stage : null }),
  };

  if (input.id && !input.id.startsWith("builtin:")) {
    await prisma.emailTemplate.update({ where: { id: input.id }, data: { name, subject: channel === "EMAIL" ? subject : "", body, ...targets } });
    refreshAll();
    return { id: input.id };
  }
  const created = await prisma.emailTemplate.create({ data: { name, subject: channel === "EMAIL" ? subject : "", body, channel, volet: "SALES", ...targets } });
  refreshAll();
  return { id: created.id };
}

export async function deleteEmailTemplate(templateId: string) {
  await requireAdmin();
  await prisma.emailTemplate.delete({ where: { id: templateId } });
  refreshAll();
}

// ---------- Calendrier ----------

function combineDateTime(dateStr: string, timeStr: string) {
  return new Date(`${dateStr}T${timeStr || format(new Date(), "HH:mm")}`);
}

export async function createCalendarEntry(formData: FormData) {
  await blockIfRestricted();
  const companyId = String(formData.get("companyId") ?? "");
  const dateStr = String(formData.get("date") ?? "");
  if (!companyId || !dateStr) {
    throw new Error("Entreprise et date sont obligatoires");
  }

  const type = (formData.get("type") as CalendarEntryType) || "CALL";
  const volet = parseVolet(formData.get("volet"));
  const user = await currentUser();
  const ownerId = emptyToNull(formData.get("ownerId")) ?? user?.uid ?? null;
  const created = await prisma.calendarEntry.create({
    data: {
      companyId,
      contactId: emptyToNull(formData.get("contactId")) ?? undefined,
      date: combineDateTime(dateStr, hasTime(type) ? String(formData.get("time") ?? "") : ""),
      type,
      volet,
      notes: emptyToNull(formData.get("notes")),
      ownerId,
      participants: { connect: await participantsFrom(formData, ownerId) },
    },
  });
  if (hasTime(type)) await pushEntry(created.id);
  await settle();
}

/** Crée une invitation Google Meet (événement + visio) et l'envoie directement au prospect si son email est connu. */
export async function createGoogleMeetInvite(companyName: string, attendeeEmail: string | null) {
  const user = await currentUser();
  if (!user) throw new Error("Non connecté");
  const account = await getGoogleAccount(user.uid, "CALENDAR");
  if (!account) throw new Error("Connecte ton Google Agenda (page Gestion) pour créer une invitation Meet.");
  return createMeetInvite(user.uid, { summary: `Meeting Parcel × ${companyName}`, attendeeEmail });
}

export async function planWeek(formData: FormData) {
  await blockIfRestricted();
  const weekStart = String(formData.get("weekStart") ?? "");
  const status = String(formData.get("status") ?? "TO_CONTACT");
  const count = Math.min(500, Math.max(1, Math.floor(Number(formData.get("count") ?? 25))));
  const perDay = Math.max(1, Number(formData.get("perDay") ?? 5));
  const startTime = String(formData.get("startTime") ?? "09:00");
  const slotMinutes = Math.max(5, Number(formData.get("slotMinutes") ?? 30));
  const type = (formData.get("type") as CalendarEntryType) || "CALL";
  if (!weekStart || !isFilterStatus(status) || status === ARCHIVED) {
    throw new Error("Semaine ou statut invalide");
  }

  // « À contacter » = prospects avec un email, « À appeler » = prospects avec un numéro ; les archivées ne sont jamais planifiées.
  // Prospects : mêmes règles que la file de prospection (jamais une entreprise « non classifiée », à classer d'abord dans Tri).
  const prospectPool = status === "TO_CONTACT" || status === "TO_CALL" || status === "NONE";
  const companies = await prisma.company.findMany({
    where: { AND: [statusWhere(status), ...(prospectPool ? [RATED] : [])], calendarEntries: { none: { type, status: "PLANNED" } } },
    orderBy: [{ score: "desc" }, { name: "asc" }],
    take: count,
    select: { id: true },
  });
  if (!companies.length) return;

  const [h, m] = startTime.split(":").map(Number);
  const timed = hasTime(type);
  const monday = new Date(`${weekStart}T00:00`);
  const ownerId = (await currentUser())?.uid ?? null;
  const data = companies.map(({ id: companyId }, index) => {
    const day = Math.floor(index / perDay);
    const slot = index % perDay;
    const date = workday(addWorkdays(monday, day % 5));
    if (timed) date.setHours(h, m + slot * slotMinutes, 0, 0);
    else date.setHours(9, 0, slot % 60, 0);
    return { companyId, date, type, ownerId };
  });

  await prisma.calendarEntry.createMany({ data });
  await settle();
}

export async function updateCalendarEntryStatus(
  entryId: string,
  status: CalendarEntryStatus
) {
  await assertOwnEntries([entryId]);
  const existing = await prisma.calendarEntry.findUnique({ where: { id: entryId } });
  const me = await currentUser();
  const entry = await prisma.calendarEntry.update({
    where: { id: entryId },
    data: {
      status,
      // Remise à faire (« Annuler » après un « Fait » par erreur) : plus de date de fin.
      completedAt: status === "DONE" ? (existing?.completedAt ?? new Date()) : status === "PLANNED" ? null : existing?.completedAt,
      // Tâche sans responsable faite : elle est à celui qui l'a faite (l'historique dit qui).
      ...(status === "DONE" && existing && !existing.ownerId && me ? { ownerId: me.uid } : {}),
    },
  });
  if (status === "CANCELLED") await removeEvent(entry.ownerId, entry.googleEventId, entry.id);
  if (entry.assignedTaskId && (status === "DONE" || status === "PLANNED"))
    await prisma.assignedTask.update({ where: { id: entry.assignedTaskId }, data: { done: status === "DONE" } }).catch(() => {});
  if (status === "DONE" && existing?.status !== "DONE" && entry.companyId) fireRules({ trigger: "TASK_DONE", value: entry.type, companyId: entry.companyId, actorId: me?.uid ?? null });
  await settle();
}

/**
 * « Sans réponse » (anciens boutons des listes de tâches) : même moteur que le cockpit. Un appel sans réponse est relancé ; un mail ou un
 * message LinkedIn envoyé sans réponse planifie la relance suivante. Les autres tâches sont simplement marquées faites.
 */
export async function markNoResponse(entryId: string) {
  await assertOwnEntries([entryId]);
  const entry = await prisma.calendarEntry.findUnique({ where: { id: entryId } });
  if (!entry || !entry.companyId) throw new Error("Tâche introuvable");
  if (entry.status !== "PLANNED") return;
  if (PROSPECTING_TYPES.includes(entry.type)) {
    await processOutcome(entryId, entry.type === "CALL" ? "NO_ANSWER" : "SENT", new FormData());
    return;
  }
  const me = await currentUser();
  await prisma.calendarEntry.update({ where: { id: entryId }, data: { status: "DONE", completedAt: entry.completedAt ?? new Date(), ...(!entry.ownerId && me ? { ownerId: me.uid } : {}) } });
  fireRules({ trigger: "TASK_DONE", value: entry.type, companyId: entry.companyId, actorId: me?.uid ?? null });
  await settle();
}

const CALL_OUTCOMES = ["NO_ANSWER", "ANSWERED", "NOT_INTERESTED"] as const;
type CallOutcome = (typeof CALL_OUTCOMES)[number];

/**
 * Anciens résultats d'appel (Répondu / Pas de réponse / Pas intéressé) : traduits dans les résultats du cockpit, pour que la même action
 * ait partout les mêmes conséquences (relances, règle du décideur, annulation possible).
 */
function legacyCallForm(outcome: CallOutcome, formData: FormData) {
  const fd = new FormData();
  const detail = String(formData.get("detail") ?? "").trim();
  if (detail) fd.set("note", detail);
  for (const k of ["date", "time"]) {
    const v = formData.get(k);
    if (v) fd.set(k, String(v));
  }
  const key = outcome === "ANSWERED" ? "INTERESTED" : outcome;
  return { key, fd };
}

/** Résultat d'un appel rattaché à une tâche planifiée (anciens boutons). */
export async function completeCallOutcome(entryId: string, outcome: string, formData: FormData) {
  await assertOwnEntries([entryId]);
  if (!CALL_OUTCOMES.includes(outcome as CallOutcome)) throw new Error("Résultat invalide");
  const { key, fd } = legacyCallForm(outcome as CallOutcome, formData);
  await processOutcome(entryId, key, fd);
}

/** Résultat d'un appel lancé à la volée depuis la fiche (anciens boutons) : même automatisation que les boutons de la fiche. */
export async function logCallOutcome(companyId: string, contactId: string | null, outcome: string, formData: FormData) {
  if (!CALL_OUTCOMES.includes(outcome as CallOutcome)) throw new Error("Résultat invalide");
  const { key, fd } = legacyCallForm(outcome as CallOutcome, formData);
  if (contactId) fd.set("contactId", contactId);
  await recordCompanyOutcome(companyId, "CALL", key, fd);
}

export async function deleteCalendarEntry(entryId: string) {
  await requireAdmin();
  const entry = await prisma.calendarEntry.findUnique({ where: { id: entryId } });
  await prisma.calendarEntry.delete({ where: { id: entryId } });
  if (entry?.googleEventId) await removeEvent(entry.ownerId, entry.googleEventId);
  await settle();
}

export async function moveEntries(ids: string[], dayKey: string) {
  await assertOwnEntries(ids);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !ids.length) throw new Error("Déplacement invalide");
  const [y, m, d] = dayKey.split("-").map(Number);
  const entries = await prisma.calendarEntry.findMany({ where: { id: { in: ids.slice(0, 1000) } } });
  for (const e of entries) {
    const next = new Date(e.date);
    next.setFullYear(y, m - 1, d);
    await prisma.calendarEntry.update({ where: { id: e.id }, data: { date: next } });
    if (hasTime(e.type)) await pushEntry(e.id);
  }
  await settle();
  return { moved: entries.length };
}

/** Un profil restreint ne touche qu'à ses propres tâches de l'agenda. */
async function agendaEntryFor(entryId: string) {
  const [me, entry] = await Promise.all([currentUser(), prisma.calendarEntry.findUnique({ where: { id: entryId } })]);
  if (!me) throw new Error("Non connecté");
  if (!entry) throw new Error("Tâche introuvable");
  if (me.role === "RESTRICTED" && entry.ownerId !== me.uid) throw new Error("Action non autorisée pour ce compte");
  return entry;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;
const PROSPECT_ENTRY_TYPES: CalendarEntryType[] = ["CALL", "EMAIL", "LINKEDIN", "FOLLOW_UP", "WHATSAPP"];

/**
 * Agenda : déplacer une tâche à un jour et, si on la pose sur la grille horaire, à une heure précise.
 * Un rendez-vous garde son statut d'événement horodaté (et suit dans Google Agenda) ; une tâche de prospection posée à une heure devient
 * un rappel à heure fixe (elle passe en tête de la journée à cette heure-là) ; sans heure, elle garde la sienne.
 */
export async function scheduleEntry(entryId: string, dayKey: string, time?: string | null) {
  await assertOwnEntries([entryId]);
  if (!DAY_RE.test(dayKey) || (time && !TIME_RE.test(time))) throw new Error("Date invalide");
  const entry = await agendaEntryFor(entryId);
  const [y, m, d] = dayKey.split("-").map(Number);
  let next = new Date(entry.date);
  next.setFullYear(y, m - 1, d);
  if (time) {
    const [h, min] = time.split(":").map(Number);
    next.setHours(h, min, 0, 0);
    if (PROSPECT_ENTRY_TYPES.includes(entry.type)) next = withFixedTime(next);
  }
  await prisma.calendarEntry.update({ where: { id: entry.id }, data: { date: next } });
  if (hasTime(entry.type)) await pushEntry(entry.id);
  if (entry.session && entry.ownerId && isToday(next)) await fillSessions(entry.ownerId);
  await settle();
  return { date: next.toISOString() };
}

/** Agenda : lien Google Meet d'un événement du CRM (créé au besoin dans Google Agenda, sans invitation), à rejoindre ou copier. */
export async function createEntryMeet(entryId: string): Promise<{ ok: true; meetLink: string } | { ok: false; error: string }> {
  const entry = await agendaEntryFor(entryId);
  try {
    const meetLink = await ensureEntryMeet(entry.id);
    await settle();
    return { ok: true, meetLink };
  } catch (e) {
    console.error("[meet]", (e as Error).message);
    return { ok: false, error: (e as Error).message };
  }
}

/** Agenda : les agendas Google que le CRM lit pour soi, en plus du principal (Parcel-ia, agendas partagés…), choisis dans la liste de Google. */
export async function saveGoogleCalendars(formData: FormData) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const ids = new Set(formData.getAll("cal").map(String));
  const chosen = (await listCalendars(me.uid)).filter((c) => !c.primary && ids.has(c.id)).map(({ id, name }) => ({ id, name }));
  await saveReadCalendars(me.uid, chosen);
  revalidatePath("/calendar");
}

/** Agenda : visio Google Meet ajoutée à un de ses propres événements Google Agenda (ceux d'un collègue restent à lui). */
export async function createGoogleEventMeet(googleEventId: string, ownerId: string | null): Promise<{ ok: true; meetLink: string } | { ok: false; error: string }> {
  const me = await currentUser();
  if (!me) return { ok: false, error: "Non connecté" };
  if (ownerId && ownerId !== me.uid) return { ok: false, error: "Seule la personne à qui appartient cet événement Google peut y ajouter un lien Meet." };
  try {
    return { ok: true, meetLink: await addMeetToEvent(me.uid, googleEventId) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** Agenda : nouvelle durée d'un événement (bord bas tiré à la souris, comme dans Google Agenda). */
export async function resizeEntry(entryId: string, durationMin: number) {
  await assertOwnEntries([entryId]);
  const minutes = Math.round(durationMin / 5) * 5;
  if (!Number.isFinite(minutes) || minutes < 15 || minutes > 720) throw new Error("Durée invalide");
  const entry = await agendaEntryFor(entryId);
  await prisma.calendarEntry.update({ where: { id: entry.id }, data: { durationMin: minutes } });
  if (hasTime(entry.type)) await pushEntry(entry.id);
  if (entry.session && entry.ownerId && isToday(entry.date)) await fillSessions(entry.ownerId);
  await settle();
  return { durationMin: minutes };
}

/** Agenda : ce qu'il faut pour modifier un événement (contacts de son entreprise). */
export async function agendaEntryOptions(entryId: string) {
  const entry = await agendaEntryFor(entryId);
  const contacts = entry.companyId
    ? await prisma.contact.findMany({ where: { companyId: entry.companyId }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true, name: true, role: true } })
    : [];
  return { contacts, contactId: entry.contactId, title: entry.title, type: entry.type, ownerId: entry.ownerId };
}

/**
 * Agenda : modifier un événement depuis sa fiche (jour, heure, type, titre, contact, responsable, notes).
 * Un rendez-vous reste un rendez-vous (Démo, Visite, Autre) ; une tâche de prospection garde son type et devient à heure fixe.
 * Changer de responsable déplace l'événement Google dans son agenda à lui.
 */
/** « Avec aussi » : autres personnes sur une tâche (identifiants séparés par des virgules ou champs répétés), sans le responsable. */
async function participantsFrom(formData: FormData, ownerId: string | null) {
  const ids = [...new Set(formData.getAll("participantIds").flatMap((v) => String(v).split(",")).map((v) => v.trim()).filter(Boolean))].filter((id) => id !== ownerId);
  if (!ids.length) return [];
  const found = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } });
  if (found.length !== ids.length) throw new Error("Personne introuvable");
  return found;
}

/** Lieu ou lien du site d'un Event. */
const eventField = (v: FormDataEntryValue | null) => String(v ?? "").trim().slice(0, 300) || null;

export async function updateAgendaEntry(entryId: string, formData: FormData) {
  await blockIfRestricted();
  const entry = await agendaEntryFor(entryId);
  const dateStr = String(formData.get("date") ?? "");
  const timeStr = String(formData.get("time") ?? "");
  if (!DAY_RE.test(dateStr) || !TIME_RE.test(timeStr)) throw new Error("Date ou heure invalide");
  const timed = hasTime(entry.type);
  const rawType = String(formData.get("type") ?? entry.type) as CalendarEntryType;
  const type: CalendarEntryType = timed && ["DEMO", "VISIT", "OTHER"].includes(rawType) ? rawType : entry.type;
  if (!entry.companyId && type === "DEMO") throw new Error("Une démo concerne une entreprise");
  let date = combineDateTime(dateStr, timeStr);
  if (PROSPECT_ENTRY_TYPES.includes(entry.type)) date = withFixedTime(date);

  const data: Prisma.CalendarEntryUncheckedUpdateInput = { date, type, ...(timed && !entry.session && (formData.has("category") || formData.has("color")) ? agendaLook(formData, type, null) : {}) };
  if (!entry.companyId) {
    const title = String(formData.get("title") ?? "").trim().slice(0, 200);
    if (!title) throw new Error("Donne un titre");
    data.title = title;
  }
  if (formData.has("contactId") && entry.companyId) {
    const contactId = emptyToNull(formData.get("contactId"));
    if (contactId && !(await prisma.contact.findFirst({ where: { id: contactId, companyId: entry.companyId }, select: { id: true } }))) throw new Error("Contact introuvable");
    data.contactId = contactId;
  }
  if (formData.has("ownerId")) {
    const ownerId = emptyToNull(formData.get("ownerId"));
    if (ownerId && !(await prisma.user.findUnique({ where: { id: ownerId }, select: { id: true } }))) throw new Error("Personne introuvable");
    if (ownerId !== entry.ownerId && entry.googleEventId) await removeEvent(entry.ownerId, entry.googleEventId, entry.id);
    data.ownerId = ownerId;
  }
  const finalOwner = data.ownerId !== undefined ? (data.ownerId as string | null) : entry.ownerId;
  const participants = formData.has("participantIds") ? { participants: { set: await participantsFrom(formData, finalOwner) } } : {};
  if (formData.has("notes")) data.notes = String(formData.get("notes") ?? "").trim().slice(0, 2000) || null;
  if (formData.has("location")) data.location = eventField(formData.get("location"));
  if (formData.has("siteUrl")) data.siteUrl = eventField(formData.get("siteUrl"));
  await prisma.calendarEntry.update({ where: { id: entry.id }, data: { ...data, ...participants } });
  if (hasTime(type)) await pushEntry(entry.id);
  await settle();
}

/**
 * Clients : dates du cycle d'un client (imprévu, latence). Seules les dates changées sont gardées, les autres suivent le cycle standard ;
 * la fin du test est un call de l'agenda, à la date choisie.
 */
export async function saveClientPlan(companyId: string, formData: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  await blockIfRestricted();
  const user = await currentUser();
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { tier: true, status: true, clientPlan: true, assignedToId: true, contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1, select: { id: true } } },
  });
  if (!company) return { ok: false, error: "Entreprise introuvable" };
  const tier = isTier(company.tier) ? company.tier : null;
  const plan = planOf(company.clientPlan);
  const input = (await cycleInputs([companyId])).get(companyId);
  const before = clientCycle({ tier, status: company.status, plan, ...input });

  // Paramétrage (pilote, déploiement) et date d'attente : posés au changement de statut, gardés tels quels ici.
  const next: ClientPlan = { ...(plan.settings ? { settings: plan.settings } : {}), ...(plan.awaitingSince ? { awaitingSince: plan.awaitingSince } : {}) };
  const changes: string[] = [];
  for (const key of TIMED_STAGES) {
    for (const side of ["start", "end"] as const) {
      const value = String(formData.get(`${key}_${side}`) ?? "");
      if (!DAY_RE.test(value)) continue;
      const untouched = value === ymdOf(before.dates[key][side]);
      if (untouched && !plan[key]?.[side]) continue;
      (next[key] ??= {})[side] = value;
      if (!untouched) changes.push(`${STAGE_INFO[key].label} : ${side === "start" ? "début" : "fin"} le ${format(new Date(`${value}T12:00`), "dd/MM/yyyy")}`);
    }
  }
  const after = clientCycle({ tier, status: company.status, plan: next, ...input, testCallAt: null });
  const wrong = TIMED_STAGES.find((key) => after.dates[key].end < after.dates[key].start);
  if (wrong) return { ok: false, error: `${STAGE_INFO[wrong].label} : la fin doit suivre le début` };
  const note = String(formData.get("note") ?? "").trim().slice(0, 300);
  if (note) next.note = note;

  // Call de démo : déplacé dans l'agenda (et Google Agenda), comme depuis l'agenda.
  const demoDate = String(formData.get("demo_date") ?? "");
  const demoTime = String(formData.get("demo_time") ?? "");
  if (input.demoEntryId && input.demoAt && DAY_RE.test(demoDate) && TIME_RE.test(demoTime) && `${demoDate} ${demoTime}` !== format(input.demoAt, "yyyy-MM-dd HH:mm")) {
    const demo = new FormData();
    demo.set("date", demoDate);
    demo.set("time", demoTime);
    await updateAgendaEntry(input.demoEntryId, demo);
    changes.push(`Call de démo le ${format(new Date(`${demoDate}T12:00`), "dd/MM/yyyy")} à ${demoTime}`);
  }

  const testEnd = next.TESTING?.end;
  if (testEnd) {
    const date = combineDateTime(testEnd, "10:00");
    if (input.testCallId) await prisma.calendarEntry.update({ where: { id: input.testCallId }, data: { date } });
    else await prisma.calendarEntry.create({ data: { companyId, type: "CALL", date, notes: TEST_END_NOTE, ownerId: company.assignedToId ?? user?.uid ?? null, contactId: company.contacts[0]?.id ?? null } });
  }
  await prisma.company.update({ where: { id: companyId }, data: { clientPlan: Object.keys(next).length ? next : Prisma.DbNull } });
  if (changes.length || (note && note !== plan.note)) {
    await logActivity({ kind: "company", action: "update", companyId, summary: `Cycle client modifié${changes.length ? ` : ${changes.join(", ")}` : ""}${note ? ` (${note})` : ""}` });
  }
  await settle();
  return { ok: true };
}

/** Clients : retour au cycle standard du Tier (dates modifiées oubliées, call de fin de test retiré de l'agenda). */
export async function resetClientPlan(companyId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await blockIfRestricted();
  await prisma.company.update({ where: { id: companyId }, data: { clientPlan: Prisma.DbNull } });
  await prisma.calendarEntry.updateMany({ where: { companyId, type: "CALL", status: "PLANNED", notes: TEST_END_NOTE }, data: { status: "CANCELLED" } });
  await logActivity({ kind: "company", action: "update", companyId, summary: "Cycle client : retour au cycle standard" });
  await settle();
  return { ok: true };
}

/** Aperçu d'une fiche (panneau ouvert depuis n'importe quelle page) : l'essentiel pour agir sans quitter la page, le cycle pour un client. */
export async function companyPeek(companyId: string) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: {
      name: true,
      tier: true,
      status: true,
      relevance: true,
      website: true,
      sector: true,
      city: true,
      monthlyPrice: true,
      clientPlan: true,
      assignedToId: true,
      assignedTo: { select: { displayName: true } },
      contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], select: { id: true, name: true, role: true, email: true, email2: true, phone: true, phone2: true, linkedin: true, stoppedChannels: true } },
      calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 5, select: { id: true, type: true, date: true, notes: true } },
    },
  });
  const restricted = me.role === "RESTRICTED";
  if (!company || (restricted && company.assignedToId !== me.uid)) throw new Error("Fiche introuvable");
  const tier = isTier(company.tier) ? company.tier : null;
  const client = isFollowStatus(company.status) ? ((await clientBoard({ id: companyId }))[0] ?? null) : null;
  const input = (await cycleInputs([companyId])).get(companyId);
  const cycle = clientCycle({ tier, status: company.status, plan: planOf(company.clientPlan), ...input });
  const [history, ready] = await Promise.all([activityFeed({ companyId, limit: 8, categories: ["exchange", "note", "status"] }), googleReady(me.uid)]);
  return {
    name: company.name,
    tier,
    status: company.status,
    website: company.website,
    owner: company.assignedTo?.displayName ?? null,
    price: restricted ? null : company.monthlyPrice,
    facts: [company.sector, company.city].filter(Boolean).join(" · ") || null,
    reach: reachOf(company.contacts),
    archived: company.relevance === "LOW",
    canEdit: !restricted,
    client,
    contacts: company.contacts,
    tasks: company.calendarEntries.map((e) => ({
      id: e.id,
      label: clientTaskLabel(e),
      notes: e.notes === TEST_END_NOTE ? null : e.notes,
      when: format(e.date, hasTime(e.type) ? "EEE d MMM 'à' HH'h'mm" : "EEE d MMM", { locale: fr }),
      late: e.date < startOfDay(new Date()),
      href: treatHref({ ...e, companyId, company: { status: company.status } }),
    })),
    fields: client ? planFields(cycle, tier, input.demoEntryId, input.demoAt) : [],
    history: history.items,
    googleReady: ready,
  };
}

/** Agenda : notes d'une tâche, modifiées depuis sa fiche dans l'agenda. */
export async function saveEntryNotes(entryId: string, notes: string) {
  await assertOwnEntries([entryId]);
  const entry = await agendaEntryFor(entryId);
  await prisma.calendarEntry.update({ where: { id: entry.id }, data: { notes: notes.trim().slice(0, 2000) || null } });
  if (hasTime(entry.type)) await pushEntry(entry.id);
  await settle();
}

/**
 * Agenda : catégorie (Suivi de client, Perso, Sport : rendez-vous « autre ») et couleur choisie pour l'événement, lues dans le formulaire.
 * Une démo et un Event ont leur catégorie par leur type ; une session de prospection garde la couleur de son canal.
 */
function agendaLook(formData: FormData, type: CalendarEntryType, session: string | null) {
  if (session) return { category: null, color: null };
  const category = String(formData.get("category") ?? "");
  const color = String(formData.get("color") ?? "");
  return {
    category: type === "OTHER" && (OTHER_CATEGORIES as readonly string[]).includes(category) ? category : null,
    color: isHue(color) ? color : null,
  };
}

/** Légende de l'agenda : la couleur d'une catégorie, pour toute l'équipe. */
export async function saveAgendaColor(category: string, hue: string) {
  await blockIfRestricted();
  if (!isAgendaCategory(category) || !isHue(hue)) throw new Error("Couleur inconnue");
  const colors = { ...(await getAgendaColors()), [category]: hue };
  const value = JSON.stringify(colors);
  await prisma.setting.upsert({ where: { key: "agenda-colors" }, create: { key: "agenda-colors", value }, update: { value } });
  refreshAll();
}

/**
 * Événement Google vu dans l'agenda du CRM : sa catégorie et sa couleur (pour toute la série), « fait » (barré, cette occurrence seulement).
 * Seulement l'affichage du CRM : rien n'est changé dans Google Agenda. Un profil restreint ne règle que ses propres événements.
 * Un champ absent ne change pas ; `null` le remet par défaut (pas de catégorie, couleur de l'agenda de la personne).
 */
export async function saveGoogleLook(
  eventId: string,
  ownerId: string | null,
  change: { category?: string | null; hue?: string | null; done?: boolean }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await currentUser();
  if (!me) return { ok: false, error: "Non connecté" };
  if (me.role === "RESTRICTED" && ownerId !== me.uid) return { ok: false, error: "Seule la personne à qui appartient cet événement peut changer son affichage." };
  if (!eventId || eventId.length > 300) return { ok: false, error: "Événement inconnu" };
  if (change.category != null && !isAgendaCategory(change.category)) return { ok: false, error: "Catégorie inconnue" };
  if (change.hue != null && !isHue(change.hue)) return { ok: false, error: "Couleur inconnue" };
  const key = `${GOOGLE_LOOK_PREFIX}${googleSeries(eventId)}`;
  const look = parseGoogleLook((await prisma.setting.findUnique({ where: { key } }))?.value);
  if (change.category !== undefined) look.category = isAgendaCategory(change.category) ? change.category : null;
  if (change.hue !== undefined) look.hue = isHue(change.hue) ? change.hue : null;
  if (change.done !== undefined) look.done = change.done ? [...new Set([...look.done, eventId])] : look.done.filter((d) => d !== eventId);
  if (!look.category && !look.hue && !look.done.length) await prisma.setting.deleteMany({ where: { key } });
  else {
    const value = JSON.stringify(look);
    await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  refreshAll();
  return { ok: true };
}

/**
 * Agenda : création rapide depuis un créneau (clic sur la grille). Une entreprise ou un titre (rendez-vous interne, tâche perso) suffit.
 * Une tâche de prospection avec une heure devient un rappel à heure fixe ; un rendez-vous part dans Google Agenda.
 */
export async function quickAddEntry(formData: FormData) {
  await blockIfRestricted();
  const user = await currentUser();
  // Session de prospection (cold call, mailing, LinkedIn) : un événement « autre » de son responsable, rempli à sa capacité.
  const rawSession = formData.get("session");
  const session = isSessionChannel(rawSession) ? rawSession : null;
  // Créneau réservé à une tâche de la liste « À faire » : son titre et la couleur de sa catégorie ; la tâche passe à ce jour-là, à cette heure.
  const todoId = session ? null : emptyToNull(formData.get("todoId"));
  const todo = todoId ? await prisma.todo.findFirst({ where: { id: todoId, doneAt: null }, select: { id: true, title: true, category: true } }) : null;
  if (todoId && !todo) throw new Error("Cette tâche est introuvable ou déjà faite");
  const companyId = session || todo ? null : emptyToNull(formData.get("companyId"));
  const title = session ? SESSION_LABELS[session].label : todo ? `Tâche · ${todo.title}`.slice(0, 200) : String(formData.get("title") ?? "").trim().slice(0, 200) || null;
  const dateStr = String(formData.get("date") ?? "");
  const timeStr = String(formData.get("time") ?? "");
  const rawType = (session ? "OTHER" : String(formData.get("type") ?? "DEMO")) as CalendarEntryType;
  const type: CalendarEntryType = ["DEMO", "VISIT", "OTHER", ...PROSPECT_ENTRY_TYPES].includes(rawType) ? rawType : "OTHER";
  if (!companyId && !title) throw new Error("Choisis une entreprise ou donne un titre");
  if (!DAY_RE.test(dateStr) || (timeStr && !TIME_RE.test(timeStr))) throw new Error("Date invalide");
  if (!companyId && type !== "OTHER" && type !== "VISIT") throw new Error("Une démo ou une tâche de prospection concerne une entreprise");
  if (companyId && !(await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }))) throw new Error("Entreprise introuvable");
  const contactId = emptyToNull(formData.get("contactId"));
  let date = combineDateTime(dateStr, timeStr || "09:00");
  if (timeStr && PROSPECT_ENTRY_TYPES.includes(type)) date = withFixedTime(date);
  const duration = Math.round(Number(formData.get("duration")) || (session ? SESSION_DEFAULT_MIN : 0));
  const ownerId = emptyToNull(formData.get("ownerId")) ?? user?.uid ?? null;
  const created = await prisma.calendarEntry.create({
    data: {
      ...(duration >= 15 && duration <= 720 ? { durationMin: duration } : {}),
      ...agendaLook(formData, type, session),
      ...(todo && !isHue(String(formData.get("color") ?? "")) ? { color: TODO_HUES[todo.category] ?? null } : {}),
      session,
      companyId,
      title: companyId ? null : title,
      contactId: companyId ? (contactId ?? undefined) : undefined,
      date,
      type,
      volet: parseVolet(formData.get("volet")),
      notes: emptyToNull(formData.get("notes")) ?? (companyId && title ? title : null),
      location: eventField(formData.get("location")),
      siteUrl: eventField(formData.get("siteUrl")),
      ownerId,
      participants: { connect: session ? [] : await participantsFrom(formData, ownerId) },
    },
  });
  if (hasTime(type)) await pushEntry(created.id);
  if (todo) await prisma.todo.update({ where: { id: todo.id }, data: { day: dateStr, time: timeStr || null } });
  const added = session && ownerId && isToday(date) ? await fillSessions(ownerId) : 0;
  // « Ajouter un lien Google Meet » : la visio est créée avec l'événement (sans invitation), le lien est noté dessus.
  let meetLink: string | null = null;
  let meetError: string | null = null;
  if (!session && formData.get("meet") === "on")
    meetLink = await ensureEntryMeet(created.id).catch((e) => {
      meetError = (e as Error).message;
      console.error("[meet]", meetError);
      return null;
    });
  await settle();
  return { id: created.id, added, meetLink, meetError };
}

// ---------- Cockpit Prospecter ----------

const channelOfEntry = (type: CalendarEntryType): Channel =>
  type === "EMAIL" || type === "FOLLOW_UP" ? "EMAIL" : type === "LINKEDIN" ? "LINKEDIN" : type === "WHATSAPP" ? "WHATSAPP" : "CALL";

const CHANNEL_TYPES: Record<Channel, CalendarEntryType[]> = { CALL: ["CALL"], EMAIL: ["EMAIL", "FOLLOW_UP"], LINKEDIN: ["LINKEDIN"], WHATSAPP: ["WHATSAPP"] };

function dateFromForm(formData: FormData, fallbackDays: number, fallbackHour: number) {
  const dateStr = String(formData.get("date") ?? "");
  const timeStr = String(formData.get("time") ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return combineDateTime(dateStr, timeStr || `${String(fallbackHour).padStart(2, "0")}:00`);
  const d = workday(addWorkdays(new Date(), fallbackDays));
  d.setHours(fallbackHour, 0, 0, 0);
  return d;
}

const dayLabel = (d: Date) => format(d, "EEE d MMM", { locale: fr });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Date à J+n jours ouvrés (9 h par défaut) : week-ends et jours fériés ne comptent pas (J+2 un vendredi = mardi), une date off passe au jour ouvré suivant. */
function dayAt(offsetDays: number, hour = 9) {
  const d = workday(addWorkdays(new Date(), offsetDays));
  d.setHours(hour, 0, 0, 0);
  return d;
}

/** Demande de connexion LinkedIn sans réponse depuis plus de 2 semaines : on arrête LinkedIn pour ce contact. */
const PENDING_ACCEPT_DAYS = 14;
const CHANNEL_NAME: Record<Channel, string> = { CALL: "appel", EMAIL: "mail", LINKEDIN: "LinkedIn", WHATSAPP: "WhatsApp" };

/** Tâches du schéma de prospection (appels, LinkedIn, mails). */
const CYCLE_TYPES = PROSPECTING_TYPES;

/**
 * Plus rien de prévu pour une entreprise déjà prospectée (échange resté sans suite, contact arrêté…) : les canaux reprennent là où ils
 * s'étaient arrêtés, ou c'est la fin du schéma (pause de 3 semaines puis nouveau J0). Voir cycleEngine.ts.
 */
const ensureCycleStep = (companyId: string, opts: { ownerId: string | null; volet: Volet; undo?: UndoToken; authorName?: string | null; authorId?: string | null }) =>
  settleSchema(companyId, { ownerId: opts.ownerId, volet: opts.volet }, opts.undo);

/**
 * Le cycle avance sur un seul fil : les relances automatiques d'appel et de mail laissées par l'ancienne séquence (sans étape ni consigne,
 * pas à heure fixe) sont annulées quand le cycle pose l'étape suivante. Rappels promis, réponses à traiter, suites choisies et LinkedIn restent.
 */
async function dropLegacySteps(ctx: CockpitContext) {
  const open = await prisma.calendarEntry.findMany({
    where: { companyId: ctx.entry.companyId, status: "PLANNED", type: { in: CYCLE_TYPES }, cycleStage: null, notes: null },
    select: { id: true, date: true, type: true, notes: true },
  });
  const ids = open.filter((e) => !isFixedTime(e)).map((e) => e.id);
  if (!ids.length) return;
  await prisma.calendarEntry.updateMany({ where: { id: { in: ids } }, data: { status: "CANCELLED" } });
  ctx.undo.cancelledIds.push(...ids);
}

/** Étape suivante du canal de la tâche (pas de réponse, mail ou message envoyé), à sa date depuis J0 ; sinon ce canal est fini. */
async function advanceCycle(ctx: CockpitContext, stage: CycleStage): Promise<string> {
  await dropLegacySteps(ctx);
  const next = await advanceLane({ ...ctx.entry.company, contacts: ctx.contacts }, ctx.base, stage, {
    taskDate: ctx.entry.date,
    justContacted: ctx.base.contactId,
    exclude: [ctx.entry.id],
    undo: ctx.undo,
  });
  return next ? `${stageLabel(next.stage)} le ${dayLabel(next.date)}` : `canal ${LANE_LABELS[stageDef(stage).channel]} terminé`;
}

/**
 * Un contact vient de sortir d'un canal (mauvaise personne, mauvais numéro, adresse invalide, profil introuvable) : chaque personne a sa
 * séquence, donc les autres contacts continuent la leur ; ceux qui n'avaient encore rien de prévu démarrent demain. Renvoie la phrase du résumé.
 */
async function startOtherContacts(ctx: CockpitContext): Promise<string | null> {
  const contacts = await prisma.contact.findMany({ where: { companyId: ctx.entry.companyId } });
  const added = await fillLanes({ ...ctx.entry.company, contacts }, ctx.base, { undo: ctx.undo });
  if (!added.length) return null;
  const who = [...new Set(added.map((t) => contacts.find((c) => c.id === t.contactId)?.name ?? "un autre contact"))];
  return `${[...new Set(added.map((t) => stageLabel(t.stage)))].join(", ")} demain avec ${who.join(", ")}`;
}

/** Charge une tâche du cockpit avec son entreprise et le bon contact (celui de la tâche, sinon le contact principal). */
async function loadCockpitContext(entryId: string) {
  await assertOwnEntries([entryId]);
  const found = await prisma.calendarEntry.findUnique({ where: { id: entryId }, include: { company: true } });
  if (!found) throw new Error("Tâche introuvable");
  // Le cockpit ne traite que des tâches de prospection, toujours liées à une entreprise.
  if (!found.company || !found.companyId) throw new Error("Cette tâche n'est liée à aucune entreprise");
  const entry = { ...found, company: found.company, companyId: found.companyId };
  const contacts = sortContacts(await prisma.contact.findMany({ where: { companyId: entry.companyId } }));
  const contact = contacts.find((c) => c.id === entry.contactId) ?? contacts[0] ?? null;
  const me = await currentUser();
  const undo: UndoToken = {
    companyId: entry.companyId,
    since: new Date().toISOString(),
    previousStatus: entry.company.status,
    previousFirstContactDate: entry.company.firstContactDate?.toISOString() ?? null,
    reopenIds: [],
    cancelledIds: [],
    createdEntryIds: [],
    interactionIds: [],
    statusChangeIds: [],
    contactRestores: [],
  };
  const base = { companyId: entry.companyId, contactId: contact?.id ?? null, ownerId: entry.ownerId ?? me?.uid ?? null, volet: entry.volet };
  return { entry, contact, contacts, me, undo, base, externalId: undefined as string | undefined, at: undefined as Date | undefined };
}
type CockpitContext = Awaited<ReturnType<typeof loadCockpitContext>>;

/** Démo décrochée la semaine dernière (notée en retard) : le passage en « Call de démo planifié » est daté d'il y a 7 jours, pour compter cette semaine-là. */
/** Démo acceptée, date pas encore définie (case « Date pas encore définie »). */
const dateTbd = (formData: FormData) => formData.get("dateTbd") === "on";
const bookedAt = (formData: FormData) => (formData.get("bookedWeek") === "last" ? subDays(new Date(), 7) : undefined);

async function trackStatus(ctx: CockpitContext, status: PipelineStatus, at?: Date) {
  const id = await setStatus(ctx.entry.companyId, status, at);
  if (id) ctx.undo.statusChangeIds.push(id);
  return Boolean(id);
}

async function completeEntry(ctx: CockpitContext, entryId: string, outcome?: string, reason?: string | null) {
  const done = await prisma.calendarEntry.update({ where: { id: entryId }, data: { status: "DONE", completedAt: new Date(), outcome: outcome ?? null, reason: reason ?? null } });
  ctx.undo.reopenIds.push(entryId);
  if (done.companyId) fireRules({ trigger: "TASK_DONE", value: done.type, companyId: done.companyId, actorId: ctx.me?.uid ?? null });
}

/**
 * Un mail envoyé à l'entreprise répond aux réponses en attente : leurs tâches « Répondre » sont terminées (la relance de ce mail suffit, pas de seconde relance).
 * Vaut pour tout mail noté ou envoyé depuis une autre tâche (cockpit, fiche, envoi depuis le CRM) ; la synchro Gmail passe déjà par la tâche « Répondre » d'abord.
 */
async function closeReplyTasks(ctx: CockpitContext, summary: string[]) {
  const open = await prisma.calendarEntry.findMany({
    where: { companyId: ctx.entry.companyId, status: "PLANNED", type: { in: [...CHANNEL_ENTRY_TYPES.EMAIL] }, id: { not: ctx.entry.id } },
    select: { id: true, notes: true, contactId: true },
  });
  const replies = open.filter((e) => isReplyTask(e.notes));
  for (const r of replies) {
    await completeEntry(ctx, r.id);
    const note = await prisma.interaction.create({
      data: {
        companyId: ctx.entry.companyId,
        contactId: r.contactId,
        type: "NOTE",
        content: "Réponse envoyée : ce mail répond au message reçu",
        authorName: ctx.me?.displayName,
        authorId: ctx.me?.uid ?? null,
        calendarEntryId: r.id,
        date: ctx.at,
      },
    });
    ctx.undo.interactionIds.push(note.id);
  }
  if (replies.length) summary.push(`${replies.length} réponse(s) à traiter terminée(s) : ce mail y répond`);
}

async function logInteraction(ctx: CockpitContext, type: InteractionType, content: string, subject: string | null = null) {
  const i = await prisma.interaction.create({
    data: {
      companyId: ctx.entry.companyId,
      contactId: ctx.base.contactId,
      type,
      subject,
      content,
      authorName: ctx.me?.displayName,
      authorId: ctx.me?.uid ?? null,
      calendarEntryId: ctx.entry.id,
      date: ctx.at,
      externalId: ctx.externalId,
    },
  });
  ctx.externalId = undefined; // le message Gmail n'est rattaché qu'à la première entrée de l'historique
  ctx.undo.interactionIds.push(i.id);
}

async function cancelProspecting(ctx: CockpitContext) {
  const open = await prisma.calendarEntry.findMany({
    where: { companyId: ctx.entry.companyId, status: "PLANNED", type: { in: PROSPECTING_TYPES } },
    select: { id: true },
  });
  if (!open.length) return 0;
  const ids = open.map((o) => o.id);
  await prisma.calendarEntry.updateMany({ where: { id: { in: ids } }, data: { status: "CANCELLED" } });
  ctx.undo.cancelledIds.push(...ids);
  return ids.length;
}

type ContactRow = NonNullable<CockpitContext["contact"]>;

/** Mémorise l'état du contact avant modification, pour pouvoir annuler l'action. */
function snapshotContact(ctx: CockpitContext, c: ContactRow) {
  if (ctx.undo.contactRestores.some((r) => r.id === c.id)) return;
  ctx.undo.contactRestores.push({
    id: c.id,
    phone: c.phone,
    phone2: c.phone2,
    email: c.email,
    email2: c.email2,
    stoppedChannels: [...c.stoppedChannels],
  });
}

/** Annule les tâches prévues d'un contact (tout ou partie des canaux). Les tâches sans contact précis comptent pour le contact de tête. */
async function cancelContactEntries(ctx: CockpitContext, c: ContactRow, channels: Channel[]) {
  const isLead = ctx.contacts[0]?.id === c.id;
  const open = await prisma.calendarEntry.findMany({
    where: {
      companyId: ctx.entry.companyId,
      status: "PLANNED",
      type: { in: channels.flatMap((ch) => [...CHANNEL_ENTRY_TYPES[ch]]) },
      OR: [{ contactId: c.id }, ...(isLead ? [{ contactId: null }] : [])],
    },
    select: { id: true },
  });
  if (!open.length) return 0;
  const ids = open.map((o) => o.id);
  await prisma.calendarEntry.updateMany({ where: { id: { in: ids } }, data: { status: "CANCELLED" } });
  ctx.undo.cancelledIds.push(...ids);
  return ids.length;
}

const stoppedMessage = (name: string, channel: Channel) =>
  `${name} n'est plus contacté par ${CHANNEL_NAME[channel]} (arrêté sur sa fiche). Pour le reprendre : fiche › Contacts › « reprendre ».`;

/** Arrête des canaux pour ce contact (numéro / email / profil invalide, ou contact non intéressé). */
async function stopContactChannels(ctx: CockpitContext, channels: Channel[]) {
  const c = ctx.contact;
  if (!c) return 0;
  snapshotContact(ctx, c);
  const stopped = Array.from(new Set([...c.stoppedChannels, ...channels]));
  await prisma.contact.update({ where: { id: c.id }, data: { stoppedChannels: stopped } });
  c.stoppedChannels = stopped;
  return cancelContactEntries(ctx, c, channels);
}

/** Retire l'adresse mail invalide du contact et annule ses mails prévus (le canal reste ouvert pour une nouvelle adresse). */
async function removeContactEmail(ctx: CockpitContext) {
  const c = ctx.contact;
  if (!c) return 0;
  snapshotContact(ctx, c);
  const gone = c.email;
  await prisma.contact.update({ where: { id: c.id }, data: { email: null } });
  c.email = null;
  if (gone) {
    // La fiche repasse dans Tri › À contacter pour trouver une autre adresse, même poussée plus tôt avec « Terminé ».
    await prisma.setting.deleteMany({ where: { key: `${CONTACTS_OK_PREFIX}${ctx.entry.companyId}` } });
    const note = await prisma.interaction.create({
      data: { companyId: ctx.entry.companyId, contactId: c.id, type: "NOTE", subject: "Adresse invalide", content: `Adresse invalide retirée : ${gone}`, authorName: ctx.me?.displayName, authorId: ctx.me?.uid ?? null },
    });
    ctx.undo.interactionIds.push(note.id);
  }
  return cancelContactEntries(ctx, c, ["EMAIL"]);
}

/** Remplace le numéro / l'email invalide par le second, s'il existe. */
async function promoteSecondary(ctx: CockpitContext, field: "phone" | "email") {
  const c = ctx.contact;
  const second = field === "phone" ? c?.phone2 : c?.email2;
  if (!c || !second) return false;
  snapshotContact(ctx, c);
  const data = field === "phone" ? { phone: second, phone2: null } : { email: second, email2: null };
  await prisma.contact.update({ where: { id: c.id }, data });
  Object.assign(c, data);
  return true;
}

/** Tâche « envoyer le message LinkedIn » à J+2, le temps que la demande de connexion soit acceptée. */
async function scheduleLinkedinMessage(ctx: CockpitContext) {
  const date = dayAt(2);
  const created = await prisma.calendarEntry.create({ data: { ...ctx.base, type: "LINKEDIN", date, notes: LINKEDIN_MESSAGE_NOTE } });
  ctx.undo.createdEntryIds.push(created.id);
  return date;
}

/**
 * Date d'envoi de la demande de connexion LinkedIn à ce contact : la tâche « demande de connexion » faite, sinon le premier
 * « En attente d'acceptation » noté dans l'historique, sinon la création de la tâche en cours.
 */
async function linkedinRequestDate(ctx: CockpitContext) {
  const leadId = ctx.contacts[0]?.id ?? null;
  const contactId = ctx.base.contactId;
  const sameContact = contactId === leadId ? { OR: [{ contactId }, { contactId: null }] } : { contactId };
  const [request, firstPending] = await Promise.all([
    prisma.calendarEntry.findFirst({
      where: { companyId: ctx.entry.companyId, type: "LINKEDIN", status: "DONE", notes: LINKEDIN_REQUEST_NOTE, ...sameContact },
      orderBy: { date: "asc" },
      select: { date: true, completedAt: true },
    }),
    prisma.interaction.findFirst({
      where: { companyId: ctx.entry.companyId, subject: "LinkedIn", content: { startsWith: "En attente d'acceptation" }, ...sameContact },
      orderBy: { date: "asc" },
      select: { date: true },
    }),
  ]);
  const dates = [request?.completedAt ?? request?.date, firstPending?.date].filter((d): d is Date => !!d);
  return dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))) : ctx.entry.createdAt;
}

async function continueSequence(ctx: CockpitContext, summary: string[]) {
  summary.push(...(await ensureCycleStep(ctx.entry.companyId, { ...ctx.base, authorName: ctx.me?.displayName, authorId: ctx.me?.uid, undo: ctx.undo })));
}

/**
 * « Et ensuite » : les suites choisies avec le résultat (rappeler, écrire, envoyer la doc, message LinkedIn), plusieurs à la fois.
 * Elles vont dans la liste de celui qui a noté le résultat (c'est lui qui l'a promis). Une heure choisie en fait un rendez-vous à heure fixe.
 * Pas de doublon : une tâche identique déjà prévue le même jour n'est pas recréée.
 */
async function applyNextSteps(ctx: CockpitContext, formData: FormData): Promise<string[]> {
  const steps = parseNextSteps(formData.getAll("then"));
  const out: string[] = [];
  for (const step of steps) {
    const type: CalendarEntryType = step.kind === "CALL" ? "CALL" : step.kind === "LINKEDIN" ? "LINKEDIN" : "EMAIL";
    const fallbackDays = step.kind === "CALL" ? 2 : 0;
    let date: Date;
    if (step.date) {
      date = combineDateTime(step.date, step.time ?? "09:00");
      if (step.time) date = withFixedTime(date);
    } else if (step.time) {
      date = withFixedTime(combineDateTime(format(dayAt(fallbackDays), "yyyy-MM-dd"), step.time));
    } else {
      date = fallbackDays ? dayAt(fallbackDays) : new Date();
    }
    const notes = step.note || NEXT_STEP_NOTES[step.kind];
    const dup = await prisma.calendarEntry.count({
      where: { companyId: ctx.entry.companyId, status: "PLANNED", type, notes, date: { gte: startOfDayLocal(date), lte: endOfDay(date) } },
    });
    if (dup) continue;
    const created = await prisma.calendarEntry.create({
      data: { ...ctx.base, ownerId: ctx.me?.uid ?? ctx.base.ownerId, type, date, notes },
    });
    ctx.undo.createdEntryIds.push(created.id);
    const when = format(date, "yyyy-MM-dd") === format(new Date(), "yyyy-MM-dd") ? "aujourd'hui" : `le ${dayLabel(date)}`;
    const verb = { CALL: "rappel", EMAIL: "mail à envoyer", DOCS: "documentation à envoyer", LINKEDIN: "message LinkedIn" }[step.kind];
    out.push(`${verb} ${when}${step.time ? ` à ${step.time.replace(":", " h ")}`.replace(" h 00", " h") : ""}`);
  }
  return out;
}

function startOfDayLocal(d: Date) {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  return s;
}

/** Ce dont la planification d'une démo a besoin (le contexte du cockpit convient, tout comme un changement de statut sans tâche). */
type DemoContext = Pick<CockpitContext, "base" | "undo" | "contact"> & { entry: { companyId: string; company: { name: string } } };

/** Met à jour (ou crée) l'email du contact si un nouvel email a été saisi. Renvoie l'email à utiliser. */
async function captureEmail(ctx: DemoContext, formData: FormData) {
  const raw = String(formData.get("email") ?? "").trim();
  if (!EMAIL_RE.test(raw)) return ctx.contact?.email ?? null;
  if (ctx.contact && ctx.contact.email !== raw) {
    await prisma.contact.update({ where: { id: ctx.contact.id }, data: { email: raw } });
  } else if (!ctx.contact) {
    const created = await prisma.contact.create({ data: { companyId: ctx.entry.companyId, name: "Contact", email: raw, isPrimary: true } });
    ctx.base.contactId = created.id;
  }
  return raw;
}

async function googleReady(userId: string | null) {
  return Boolean(userId && isGoogleConfigured() && (await getGoogleAccount(userId, "CALENDAR")));
}

/** Planifie la démo et, si demandé, crée l'événement Google Calendar avec Google Meet et invite le prospect. */
async function scheduleDemo(ctx: DemoContext, formData: FormData) {
  // Démo acceptée sans date précise : rien à l'agenda ; elle se date ensuite (Clients › « Call de démo à dater », puis « Reprogrammation »).
  if (dateTbd(formData)) {
    await captureEmail(ctx, formData);
    return { text: ["date de la démo pas encore définie"], meetLink: null };
  }
  const date = dateFromForm(formData, 2, 10);
  const minutes = Math.max(15, Math.min(120, Number(formData.get("minutes")) || 30));
  const demoNotes = String(formData.get("demoNotes") ?? "").trim() || null;
  const demo = await prisma.calendarEntry.create({ data: { ...ctx.base, type: "DEMO", date, notes: demoNotes } });
  ctx.undo.createdEntryIds.push(demo.id);
  const text = [`démo le ${dayLabel(date)} à ${format(date, "HH:mm")}`];
  const email = await captureEmail(ctx, formData);
  let meetLink: string | null = null;

  // « Ajouter à mon agenda » et « Envoyer l'invitation » sont deux choix distincts (l'invitation suppose l'agenda).
  // Les formulaires plus anciens n'avaient qu'une case (« meet ») qui valait pour les deux.
  const newForm = formData.has("agendaForm");
  const legacyMeet = formData.get("meet") === "on";
  const wantAgenda = newForm ? formData.get("agenda") === "on" : legacyMeet;
  const wantInvite = wantAgenda && (newForm ? formData.get("invite") === "on" : legacyMeet);
  const ready = await googleReady(ctx.base.ownerId);

  if (wantAgenda) {
    if (!ready) {
      text.push("agenda et invitation non mis à jour : Google Agenda n'est pas connecté (page Agenda)");
    } else {
      try {
        const contactName = ctx.contact?.name && ctx.contact.name !== "Contact" ? ctx.contact.name : null;
        const r = await createMeetEvent(ctx.base.ownerId!, {
          summary: `Démo Parcel × ${ctx.entry.company.name}`,
          description: `Démo Parcel${contactName ? ` avec ${contactName}` : ""} (${ctx.entry.company.name}).`,
          start: date,
          minutes,
          attendeeEmail: email,
          crmEntryId: demo.id,
          invite: wantInvite,
        });
        meetLink = r.meetLink;
        await prisma.calendarEntry.update({
          where: { id: demo.id },
          data: { googleEventId: r.eventId, notes: [demoNotes, r.meetLink ? `Lien Meet : ${r.meetLink}` : null].filter(Boolean).join("\n") || null },
        });
        text.push(
          wantInvite
            ? email
              ? `ajoutée à ton agenda, invitation Google Meet envoyée à ${email}`
              : "ajoutée à ton agenda, lien Meet créé (aucun email : partage-le au prospect)"
            : "ajoutée à ton agenda avec un lien Meet (invitation non envoyée)"
        );
        return { text, meetLink };
      } catch (e) {
        text.push(`agenda / invitation impossible (${(e as Error).message})`);
      }
    }
  } else if (newForm && ready) {
    // Case décochée : la démo reste dans le CRM, sans événement Google (la synchronisation automatique ne l'y ajoutera pas).
    await prisma.calendarEntry.update({ where: { id: demo.id }, data: { googleEventId: NO_GOOGLE_EVENT } });
    text.push("pas ajoutée à ton agenda Google");
    return { text, meetLink };
  }
  await pushEntry(demo.id);
  return { text, meetLink };
}

/**
 * Enregistre le résultat d'une action de prospection depuis le cockpit et déclenche l'étape suivante :
 * relance automatique, rappel, démo (avec invitation Google Meet), ou passage en Perdu (avec annulation des tâches restantes).
 */
export async function recordProspectOutcome(entryId: string, outcome: string, formData: FormData): Promise<ActionResult> {
  return processOutcome(entryId, outcome, formData);
}

/**
 * Tâche du cycle à traiter maintenant pour une entreprise des Listes : celle du jour (ou en retard), sinon la première étape (Cold call, Mail 1 sans numéro)
 * posée tout de suite à mon nom. Une entreprise sans responsable me revient : deux Sales n'appellent pas la même.
 */
async function currentCycleTask(companyId: string) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const company = await prisma.company.findUnique({ where: { id: companyId }, include: { contacts: true } });
  if (!company) throw new Error("Entreprise introuvable");
  if (me.role === "RESTRICTED" && company.assignedToId && company.assignedToId !== me.uid) throw new Error("Cette entreprise n'est pas la tienne");
  if (!company.assignedToId) await prisma.company.update({ where: { id: companyId }, data: { assignedToId: me.uid } });
  const due = await prisma.calendarEntry.findFirst({
    where: { companyId, status: "PLANNED", type: { in: CYCLE_TYPES }, date: { lte: endOfDay(new Date()) } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  if (due) {
    if (!due.ownerId) await prisma.calendarEntry.update({ where: { id: due.id }, data: { ownerId: me.uid } });
    return due;
  }
  if (await prisma.calendarEntry.count({ where: { companyId, status: "PLANNED", type: { in: CYCLE_TYPES } } })) throw new Error("La prochaine étape de cette entreprise est prévue plus tard");
  // Départ du schéma : J0 aujourd'hui sur chaque canal joignable (appel 1, LinkedIn 1, mail 1).
  const started = await startSchema(company, { companyId, ownerId: me.uid, volet: "SALES" }, new Date());
  if (!started.length) throw new Error(tierFor(company) === "T3" ? "Ni numéro ni adresse : complète la fiche (Tri › Contacts)" : "Ni numéro ni adresse d'une personne nommée : trouve le décideur (fiche › Contacts)");
  return (await prisma.calendarEntry.findFirst({ where: { companyId, status: "PLANNED", type: { in: CYCLE_TYPES } }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }))!;
}

/** Résultats possibles depuis une ligne des Listes, selon l'étape (appel ou mail). Meeting et rédaction du mail passent par le cockpit (openCycleTask). */
const LIST_OUTCOMES: Record<Channel, string[]> = {
  CALL: ["NO_ANSWER", "WANTS_MAIL", "NOT_INTERESTED"],
  EMAIL: ["SENT", "NOT_INTERESTED"],
  LINKEDIN: ["SENT", "INVITE_SENT", "NOT_INTERESTED"],
  WHATSAPP: ["SENT", "NOT_INTERESTED"],
};

/** Résultat noté depuis une ligne des Listes : même moteur que le cockpit (étape suivante du cycle, pause, annulation possible). */
export async function recordCycleOutcome(companyId: string, outcome: string, note = "", reason = ""): Promise<ActionResult> {
  const task = await currentCycleTask(companyId);
  const channel = channelOfEntry(task.type);
  if (!LIST_OUTCOMES[channel].includes(outcome)) throw new Error("Résultat invalide pour cette étape");
  const fd = new FormData();
  if (note.trim()) fd.set("note", note.trim().slice(0, 500));
  if (reason) fd.set("reason", reason);
  return processOutcome(task.id, outcome, fd);
}

/** Ouvre l'étape en cours d'une entreprise des Listes dans le cockpit (rédiger le mail, réserver le meeting). */
export async function openCycleTask(companyId: string): Promise<{ id: string; channel: Channel }> {
  const task = await currentCycleTask(companyId);
  await settle();
  return { id: task.id, channel: channelOfEntry(task.type) };
}

/**
 * Tâche datée liée à une étape du cycle (« revenir dans un mois » = Cold call dans un mois) : elle remplace l'étape prévue de l'entreprise,
 * lève une pause en cours, et apparaît dans « Tâches du jour » à sa date.
 */
export async function planCycleTask(companyId: string, stage: string, day: string, note = "") {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  if (!isCycleStage(stage)) throw new Error("Étape invalide");
  await loadCycleDays();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("Date invalide");
  const company = await prisma.company.findUnique({ where: { id: companyId }, include: { contacts: true } });
  if (!company) throw new Error("Entreprise introuvable");
  if (me.role === "RESTRICTED" && company.assignedToId && company.assignedToId !== me.uid) throw new Error("Cette entreprise n'est pas la tienne");
  const date = new Date(`${day}T09:00`);
  await prisma.calendarEntry.updateMany({ where: { companyId, status: "PLANNED", type: { in: CYCLE_TYPES } }, data: { status: "CANCELLED" } });
  await prisma.company.update({ where: { id: companyId }, data: { snoozedUntil: null, cycleStartedAt: j0For(date, stage), ...(company.assignedToId ? {} : { assignedToId: me.uid }) } });
  const base = { companyId, ownerId: me.uid, volet: "SALES" as Volet };
  // Une première étape (Cold call, LinkedIn 1, Mail 1) relance tout le schéma à cette date ; une autre étape est posée seule.
  if (laneStages(stageDef(stage).channel)[0]?.key === stage) await startSchema(company, base, date, { notes: note.trim().slice(0, 300) || null });
  else await addCycleTask(base, stage, date, { contactId: await cycleContact(company, company.contacts, stageDef(stage).channel), notes: note.trim().slice(0, 300) || null });
  await settle();
  return { text: `${stageLabel(stage)} prévu le ${dayLabel(date)}` };
}

/**
 * Gestion › Cycle de vente : jours des étapes de chaque Tier (champs « T1:MAIL_2 »…). « Rétablir » remet les jours par défaut.
 * Valable pour les étapes posées ensuite ; les tâches déjà prévues gardent leur date.
 */
export async function updateCycleDays(_prev: { ok: boolean; message: string } | null, formData: FormData): Promise<{ ok: boolean; message: string }> {
  await requireAdmin();
  if (formData.get("reset")) {
    await saveCycleDays(null);
    refreshAll();
    return { ok: true, message: "Jours par défaut rétablis." };
  }
  const raw: Record<string, Record<string, number>> = {};
  for (const [t, stages] of Object.entries(TIER_DAYS))
    for (const stage of Object.keys(stages)) {
      const v = Number(String(formData.get(`${t}:${stage}`) ?? "").trim());
      if (!Number.isInteger(v) || v < 0 || v > MAX_STAGE_DAY) return { ok: false, message: `${t.replace("T", "Tier ")} : ${stageLabel(stage as CycleStage)}, un nombre de jours entre 0 et ${MAX_STAGE_DAY}.` };
      (raw[t] ??= {})[stage] = v;
    }
  const days: TierDays = mergeDays(raw);
  const problem = daysProblem(days);
  if (problem) return { ok: false, message: problem };
  await saveCycleDays(days);
  refreshAll();
  return { ok: true, message: "Enregistré : les prochaines étapes suivront ces jours." };
}

/** Cœur de l'enregistrement d'un résultat (cockpit, fiche, ou détection automatique d'un mail envoyé dans Gmail). */
async function processOutcome(
  entryId: string,
  outcome: string,
  formData: FormData,
  source: { externalId?: string; at?: Date } = {}
): Promise<ActionResult> {
  // Résultats propres aux étapes après la prospection (démo, attente de test, test, pilotes, déployé…).
  if (outcome.startsWith("ST_")) return processStageOutcome(entryId, outcome, formData, source);
  const ctx = await loadCockpitContext(entryId);
  ctx.externalId = source.externalId;
  ctx.at = source.at;
  const { entry } = ctx;
  if (entry.status !== "PLANNED") throw new Error("Cette tâche a déjà été traitée");
  // Une étape du cycle (J+2, J+5…) ne se fait jamais avant son jour, quel que soit l'écran (Listes, cockpit, fiche).
  if (isCycleStage(entry.cycleStage) && entry.date > endOfDay(new Date())) throw new Error(`Cette étape est prévue le ${dayLabel(entry.date)} : le cycle ne s'avance pas.`);
  const channel = channelOfEntry(entry.type);
  const def = [...outcomesForTask(channel, entry.notes), ...OUTCOMES[channel], ...LEGACY_OUTCOMES].find((o) => o.key === outcome);
  if (!def) throw new Error("Résultat invalide");
  // Étape du schéma de cette tâche : celle qu'elle porte, ou une tâche d'avant le schéma sans consigne. Un rappel promis, une réponse,
  // une suite choisie ou un mail « après appel » n'en sont pas : leur résultat ne fait pas avancer un canal.
  const stage =
    isProspectStatus(entry.company.status) && (isCycleStage(entry.cycleStage) || (!entry.notes && !isFixedTime(entry)) || entry.notes === LINKEDIN_REQUEST_NOTE)
      ? stageOfEntry(entry)
      : null;

  const note = String(formData.get("note") ?? "").trim();
  const summary: string[] = [];
  let meetLink: string | null = null;
  // « Pas intéressé » : le motif choisi en un clic (déjà équipé, pas de budget…), noté avec le résultat.
  const reason = def.key === "NOT_INTERESTED" ? refusalReason(formData.get("reason")) : null;

  // « En cours » ne fait pas l'étape : elle est décalée avec le reste du schéma (plus bas).
  if (def.key !== "IN_TALKS") await completeEntry(ctx, entry.id, def.key, reason?.key ?? null);
  // Seul un mail réellement envoyé compte dans « Emails envoyés » : les autres résultats d'une réponse à traiter sont de simples notes.
  const interactionType: InteractionType =
    channel === "CALL" ? "CALL" : channel === "EMAIL" ? ((isReplyTask(entry.notes) && def.key !== "REPLIED") || def.key === "IN_TALKS" ? "NOTE" : "EMAIL") : "NOTE";
  const label = reason ? `${def.label} · ${reason.label}` : def.label;
  await logInteraction(
    ctx,
    interactionType,
    note ? `${label} — ${note}` : label,
    channel === "LINKEDIN" ? "LinkedIn" : channel === "WHATSAPP" ? "WhatsApp" : null
  );

  // Un mail envoyé depuis une tâche ordinaire répond aussi à une réponse de prospect restée à traiter sur la même fiche.
  if (channel === "EMAIL" && def.key === "SENT" && !isReplyTask(entry.notes)) await closeReplyTasks(ctx, summary);

  switch (def.key) {
    case "NO_ANSWER":
    case "VOICEMAIL":
    case "GATEKEEPER":
    case "SENT":
      // Schéma : étape suivante du même canal à sa date (appel 2 à J+1, mail 3 à J+5…) ; les autres canaux continuent de leur côté.
      if (stage) summary.push(await advanceCycle(ctx, stage));
      await continueSequence(ctx, summary);
      break;
    case "WANTS_MAIL": {
      // On a eu la personne : les autres canaux s'arrêtent. Seul part le mail « après appel » qu'elle a demandé, puis on la rappelle
      // (s'il ne répond pas à ce rappel, les canaux reprennent là où ils s'étaient arrêtés).
      const cancelled = await cancelProspecting(ctx);
      const contactId = await cycleContact(entry.company, ctx.contacts, "EMAIL", { keep: ctx.base.contactId, exclude: [entry.id] });
      const mail = await prisma.calendarEntry.create({ data: { ...ctx.base, contactId, type: "EMAIL", date: dayAt(0), notes: note ? `${WANTS_MAIL_NOTE} — ${note}` : WANTS_MAIL_NOTE } });
      ctx.undo.createdEntryIds.push(mail.id);
      const back = dayAt(STAND_BY_DAYS);
      const call = await prisma.calendarEntry.create({ data: { ...ctx.base, ownerId: ctx.me?.uid ?? ctx.base.ownerId, type: "CALL", date: back, notes: "Rappeler après le mail demandé (caler la démo)" } });
      ctx.undo.createdEntryIds.push(call.id);
      summary.push(`mail « après appel » à envoyer aujourd'hui, rappel le ${dayLabel(back)}`);
      if (cancelled) summary.push(`${cancelled} autre(s) étape(s) du schéma arrêtée(s)`);
      break;
    }
    case "INVITE_SENT":
    case "PENDING_ACCEPT": {
      // « En attente d'acceptation » : la demande de connexion vient d'être envoyée (première étape), ou n'est toujours pas acceptée.
      const firstRequest = def.key === "INVITE_SENT" || entry.notes === LINKEDIN_REQUEST_NOTE;
      if (firstRequest) {
        // Schéma : LinkedIn 2 à J+3 (une fois la demande acceptée) ; tâche d'avant le schéma : message à J+2.
        if (stage) summary.push(await advanceCycle(ctx, stage));
        else {
          const date = await scheduleLinkedinMessage(ctx);
          summary.push(`message LinkedIn à envoyer le ${dayLabel(date)}, une fois la demande acceptée`);
        }
        await continueSequence(ctx, summary);
        break;
      }
      // Toujours pas acceptée : on revérifie dans quelques jours, et on abandonne LinkedIn pour ce contact au bout de 2 semaines.
      const sentAt = await linkedinRequestDate(ctx);
      const deadline = addDays(sentAt, PENDING_ACCEPT_DAYS);
      if (Date.now() >= deadline.getTime()) {
        await stopContactChannels(ctx, ["LINKEDIN"]);
        summary.push(`demande en attente depuis plus de 2 semaines : LinkedIn arrêté pour ${ctx.contact?.name ?? "ce contact"}`);
      } else {
        // Prochaine vérification dans 3 jours, mais jamais après l'échéance des 2 semaines.
        const limit = new Date(deadline);
        limit.setHours(9, 0, 0, 0);
        const date = dayAt(3) > limit && limit > dayAt(0) ? limit : dayAt(3);
        const created = await prisma.calendarEntry.create({ data: { ...ctx.base, type: "LINKEDIN", date, notes: LINKEDIN_MESSAGE_NOTE, cycleStage: stage } });
        ctx.undo.createdEntryIds.push(created.id);
        summary.push(`à revérifier le ${dayLabel(date)} (demande envoyée le ${dayLabel(sentAt)}, abandon après 2 semaines)`);
      }
      await continueSequence(ctx, summary);
      break;
    }
    case "REPLIED": {
      const date = dayAt(3);
      const created = await prisma.calendarEntry.create({
        data: { ...ctx.base, type: "EMAIL", date, notes: "Relance : pas de nouvelle après ta réponse", followUpNumber: 1 },
      });
      ctx.undo.createdEntryIds.push(created.id);
      summary.push(`relance le ${dayLabel(date)} sans nouvelle`);
      break;
    }
    case "LATER": {
      const date = withFixedTime(dateFromForm(formData, 7, 10));
      const created = await prisma.calendarEntry.create({
        data: { ...ctx.base, type: "EMAIL", date, notes: note || "Recontacter (à sa demande)" },
      });
      ctx.undo.createdEntryIds.push(created.id);
      summary.push(`mail à envoyer le ${dayLabel(date)}`);
      break;
    }
    case "FALSE_ALARM": {
      // Rouvre les relances annulées automatiquement quand la « réponse » a été détectée.
      const reopened = await prisma.calendarEntry.findMany({
        where: { companyId: entry.companyId, status: "CANCELLED", type: { in: PROSPECTING_TYPES }, updatedAt: { gte: entry.createdAt } },
        select: { id: true },
      });
      if (reopened.length) {
        const ids = reopened.map((r) => r.id);
        await prisma.calendarEntry.updateMany({ where: { id: { in: ids } }, data: { status: "PLANNED" } });
        ctx.undo.cancelAgainIds = [...(ctx.undo.cancelAgainIds ?? []), ...ids];
      }
      // Les autres contacts mis en pause par cette « réponse » reprennent aussi.
      // ponytail: tous les canaux de la pause sont rouverts, même un canal déjà arrêté avant (profil LinkedIn introuvable…) ; garder l'état d'avant si ça gêne.
      const paused = await prisma.contact.findMany({
        where: { companyId: entry.companyId!, updatedAt: { gte: new Date(entry.createdAt.getTime() - 60_000) }, stoppedChannels: { hasEvery: REPLY_PAUSE } },
        select: { id: true, stoppedChannels: true },
      });
      for (const c of paused) await prisma.contact.update({ where: { id: c.id }, data: { stoppedChannels: c.stoppedChannels.filter((ch) => !REPLY_PAUSE.includes(ch)) } });
      summary.push(reopened.length ? `${reopened.length} relance(s) reprise(s)` : "aucune relance à reprendre");
      break;
    }
    case "TALKED": {
      // Échange engagé (il a décroché ou répondu) sans que ce soit tranché : les relances automatiques s'arrêtent, la suite est celle choisie.
      const cancelled = await cancelProspecting(ctx);
      if (cancelled) summary.push(`${cancelled} relance(s) automatique(s) arrêtée(s)`);
      if (!parseNextSteps(formData.getAll("then")).length) {
        // Aucune suite choisie : on ne laisse pas le prospect sans rien, point à faire dans 3 jours.
        const date = withFixedTime(dayAt(3, 10));
        const created = await prisma.calendarEntry.create({
          data: { ...ctx.base, ownerId: ctx.me?.uid ?? ctx.base.ownerId, type: "CALL", date, notes: note || "Faire le point suite à l'échange" },
        });
        ctx.undo.createdEntryIds.push(created.id);
        summary.push(`point à faire le ${dayLabel(date)} à 10 h`);
      }
      break;
    }
    case "CALLBACK": {
      // On a eu la personne : les autres canaux s'arrêtent (ils reprendront si le rappel reste sans réponse).
      const cancelled = await cancelProspecting(ctx);
      if (cancelled) summary.push(`${cancelled} autre(s) étape(s) du schéma arrêtée(s)`);
      // Rappel promis : un rendez-vous à heure fixe (notifié avant l'heure, en tête de journée).
      const date = withFixedTime(dateFromForm(formData, 1, 10));
      // Le rappel va dans la liste de celui qui l'a promis (pas forcément le responsable de la tâche d'origine).
      const created = await prisma.calendarEntry.create({
        data: { ...ctx.base, ownerId: ctx.me?.uid ?? ctx.base.ownerId, type: "CALL", date, notes: note || "Rappel demandé" },
      });
      ctx.undo.createdEntryIds.push(created.id);
      summary.push(`rappel le ${dayLabel(date)} à ${format(date, "HH:mm")}`);
      await continueSequence(ctx, summary);
      break;
    }
    case "CLIENT": {
      // Le prospect devient client : premier statut du cycle client (« En attente de test »), plus aucune étape de prospection.
      const cancelled = await cancelProspecting(ctx);
      if (await trackStatus(ctx, "AWAITING_TEST")) summary.push("passe en client (« En attente de test »)");
      if (cancelled) summary.push(`${cancelled} étape(s) de prospection arrêtée(s)`);
      break;
    }
    case "PAUSED": {
      // En discussion, on attend son retour pour confirmer la démo : statut « En attente », plus de prospection automatique,
      // une seule relance à la date choisie (par téléphone si on a son numéro, sinon par mail).
      const cancelled = await cancelProspecting(ctx);
      const date = withFixedTime(dateFromForm(formData, 3, 10));
      const byPhone = cycleReach(entry.company, ctx.contacts).CALL;
      const relance = await prisma.calendarEntry.create({
        data: { ...ctx.base, ownerId: ctx.me?.uid ?? ctx.base.ownerId, type: byPhone ? "CALL" : "EMAIL", date, notes: note || "En pause : relancer pour confirmer la démo" },
      });
      ctx.undo.createdEntryIds.push(relance.id);
      if (await trackStatus(ctx, "ON_HOLD")) summary.push("en pause (« En attente »)");
      summary.push(`${byPhone ? "rappel" : "relance par mail"} le ${dayLabel(date)} à ${format(date, "HH:mm")}`);
      if (cancelled) summary.push(`${cancelled} étape(s) de prospection arrêtée(s)`);
      break;
    }
    case "INTERESTED": {
      // Intéressé sans date de démo : stand-by de 4 jours en « En attente », les autres canaux s'arrêtent, puis relance pour caler la démo
      // (avec la documentation par mail aujourd'hui s'il l'a demandée).
      const next = String(formData.get("next") ?? "");
      if (next === "docs" || next === "later") {
        const cancelled = await cancelProspecting(ctx);
        if (next === "docs") {
          const mailTask = await prisma.calendarEntry.create({ data: { ...ctx.base, type: "EMAIL", date: new Date(), notes: DOCS_NOTE } });
          ctx.undo.createdEntryIds.push(mailTask.id);
          summary.push("documentation à envoyer aujourd'hui (tâche mail)");
        }
        const back = dayAt(STAND_BY_DAYS);
        const byPhone = cycleReach(entry.company, ctx.contacts).CALL;
        const relance = await prisma.calendarEntry.create({
          data: { ...ctx.base, type: byPhone ? "CALL" : "EMAIL", date: back, notes: next === "docs" ? "Rappeler après l'envoi de la documentation (caler la démo)" : "Intéressé : relancer pour caler la démo" },
        });
        ctx.undo.createdEntryIds.push(relance.id);
        if (await trackStatus(ctx, "ON_HOLD")) summary.push("statut « En attente »");
        summary.push(`${byPhone ? "rappel" : "relance par mail"} le ${dayLabel(back)} pour caler la démo`);
        if (cancelled) summary.push(`${cancelled} autre(s) étape(s) du schéma arrêtée(s)`);
        break;
      }
      const demo = await scheduleDemo(ctx, formData);
      meetLink = demo.meetLink;
      summary.push(...demo.text);
      if (await trackStatus(ctx, "DEMO_SCHEDULED", bookedAt(formData))) summary.push(`statut « Call de démo planifié »${bookedAt(formData) ? " (démo de la semaine dernière)" : ""}`);
      const cancelled = await cancelProspecting(ctx);
      if (cancelled) summary.push(`${cancelled} relance(s) devenue(s) inutile(s) annulée(s)`);
      break;
    }
    case "NOT_INTERESTED": {
      // Mauvaise personne : ce contact sort de la prospection ; les autres continuent leur séquence, ceux qui n'avaient rien démarrent
      // demain (sinon : décideur à trouver).
      if (reason?.key === "WRONG_PERSON") {
        if (ctx.contact) await stopContactChannels(ctx, ["CALL", "EMAIL", "LINKEDIN", "WHATSAPP"]);
        const started = await startOtherContacts(ctx);
        const running = await prisma.calendarEntry.count({ where: { companyId: entry.companyId, status: "PLANNED", type: { in: PROSPECTING_TYPES } } });
        summary.push(
          started ? `pas la bonne personne : ${started}` : running ? "pas la bonne personne : les autres contacts continuent leur séquence" : "pas la bonne personne : trouve le bon interlocuteur (fiche › Contacts)"
        );
        break;
      }
      // Pas intéressé : l'entreprise passe en « Perdu » (le motif reste noté) ; plus aucune étape du schéma.
      const cancelled = await cancelProspecting(ctx);
      if (await trackStatus(ctx, "LOST")) summary.push(`passe en « Perdu »${reason && reason.key !== "OTHER" ? ` (${reason.label.toLowerCase()})` : ""}`);
      if (cancelled) summary.push(`${cancelled} étape(s) du schéma arrêtée(s)`);
      break;
    }
    case "IN_TALKS": {
      // On discute déjà avec quelqu'un de la boîte : plus de prospection pendant 2 semaines (« en pause » dans les Listes), puis le schéma
      // reprend où il en était. Cette étape et les suivantes sont décalées d'autant (J0 aussi) ; rappels promis et réponses à faire restent.
      const days = Math.max(0, differenceInCalendarDays(new Date(), entry.date)) + IN_TALKS_DAYS;
      const steps = await prisma.calendarEntry.findMany({
        where: { companyId: entry.companyId, status: "PLANNED", OR: [{ id: entry.id }, { cycleStage: { not: null } }] },
        select: { id: true, date: true },
      });
      for (const e of steps) {
        await prisma.calendarEntry.update({ where: { id: e.id }, data: { date: workday(addDays(e.date, days)) } });
        (ctx.undo.movedEntries ??= []).push({ id: e.id, date: e.date.toISOString() });
      }
      const until = workday(addDays(new Date(), IN_TALKS_DAYS));
      until.setHours(9, 0, 0, 0);
      ctx.undo.snoozedUntilBefore = entry.company.snoozedUntil?.toISOString() ?? null;
      ctx.undo.cycleStartedAtBefore = entry.company.cycleStartedAt?.toISOString() ?? null;
      await prisma.company.update({
        where: { id: entry.companyId },
        data: { snoozedUntil: until, ...(entry.company.cycleStartedAt ? { cycleStartedAt: addDays(entry.company.cycleStartedAt, days) } : {}) },
      });
      summary.push(`prospection en pause jusqu'au ${dayLabel(until)}, puis le schéma reprend où il en était`);
      break;
    }
    case "WRONG_NUMBER":
    case "BOUNCED": {
      const field = def.key === "WRONG_NUMBER" ? "phone" : "email";
      // Adresse invalide : plus jamais proposée, sur aucune fiche (doublons, contacts ajoutés plus tard).
      const badEmail = def.key === "BOUNCED" ? ctx.contact?.email : null;
      if (await promoteSecondary(ctx, field)) {
        const created = await prisma.calendarEntry.create({ data: { ...ctx.base, type: entry.type, date: dayAt(1), cycleStage: entry.cycleStage, followUpNumber: entry.followUpNumber } });
        ctx.undo.createdEntryIds.push(created.id);
        summary.push(`2e ${field === "phone" ? "numéro" : "email"} utilisé, nouvelle tentative demain`);
      } else if (def.key === "BOUNCED") {
        // Pas de 2e adresse : l'adresse invalide sort de la fiche (elle repasse dans Tri › Contacts pour en trouver une autre).
        await removeContactEmail(ctx);
        summary.push(`adresse retirée de la fiche de ${ctx.contact?.name ?? "ce contact"}, mails annulés pour lui`);
      } else {
        await stopContactChannels(ctx, [channel]);
        summary.push(`appels arrêtés pour ${ctx.contact?.name ?? "ce contact"}`);
      }
      // Les autres contacts continuent leur séquence ; ceux qui n'avaient encore rien démarrent demain (sinon : ensureCycleStep plus bas).
      const others = stage ? await startOtherContacts(ctx) : null;
      if (others) summary.push(others);
      const deadKey = badEmail ? await markDead("EMAIL", badEmail, { by: ctx.me?.displayName, reason: "Adresse invalide", quietFor: ctx.contact?.id }) : null;
      if (deadKey) {
        (ctx.undo.deadKeys ??= []).push(deadKey);
        summary.push(`${badEmail} ne sera plus jamais proposée`);
      }
      await continueSequence(ctx, summary);
      break;
    }
    case "NOT_FOUND": {
      // Profil LinkedIn introuvable, ou numéro absent de WhatsApp : ce canal s'arrête pour ce contact.
      const lane = channel === "WHATSAPP" ? "WHATSAPP" : "LINKEDIN";
      await stopContactChannels(ctx, [lane]);
      summary.push(`${lane === "WHATSAPP" ? "WhatsApp" : "LinkedIn"} arrêté pour ${ctx.contact?.name ?? "ce contact"}`);
      // Les autres contacts continuent leur séquence ; ceux qui n'avaient encore rien démarrent demain.
      const others = stage ? await startOtherContacts(ctx) : null;
      if (others) summary.push(others);
      // Profil introuvable : plus jamais proposé, sur aucune fiche.
      const deadKey = lane === "LINKEDIN" ? await markDead("LINKEDIN", ctx.contact?.linkedin, { by: ctx.me?.displayName, reason: "Profil introuvable" }) : null;
      if (deadKey) (ctx.undo.deadKeys ??= []).push(deadKey);
      await continueSequence(ctx, summary);
      break;
    }
    default:
      summary.push("noté sur la fiche");
      await continueSequence(ctx, summary);
  }

  summary.push(...(await applyNextSteps(ctx, formData)));
  await settle();
  return { summary: `${def.label} : ${summary.join(", ")}`, undo: ctx.undo, meetLink };
}

/**
 * Résultat d'une étape après la prospection (confirmation de démo, lancement de l'essai, pilotes, déploiement, réactivation) :
 * même journal, même annulation que la prospection, mais avec les effets propres à l'étape (statut, prochaine tâche, démo).
 */
async function processStageOutcome(
  entryId: string,
  outcome: string,
  formData: FormData,
  source: { externalId?: string; at?: Date } = {}
): Promise<ActionResult> {
  const ctx = await loadCockpitContext(entryId);
  ctx.externalId = source.externalId;
  ctx.at = source.at;
  const { entry } = ctx;
  if (entry.status !== "PLANNED") throw new Error("Cette tâche a déjà été traitée");
  const channel = channelOfEntry(entry.type);
  const def = stageOutcomesFor(entry.company.status, channel, entry.company.tier).find((o) => o.key === outcome);
  if (!def) throw new Error("Résultat invalide pour l'étape en cours de cette entreprise");
  const { effect } = def;

  const note = String(formData.get("note") ?? "").trim();
  const summary: string[] = [];
  let meetLink: string | null = null;

  await completeEntry(ctx, entry.id, outcome);
  const interactionType: InteractionType = channel === "CALL" ? "CALL" : channel === "EMAIL" && effect.sent ? "EMAIL" : "NOTE";
  // L'historique garde l'étape de la pipeline : « Relance » seul ne dirait pas de quoi il s'agit.
  const logged = `${def.label} [${statusName(entry.company.status)}]`;
  await logInteraction(ctx, interactionType, note ? `${logged} — ${note}` : logged, channel === "LINKEDIN" ? "LinkedIn" : null);

  // Démo prévue : réalisée, annulée, non tenue (no show : seulement celle dont l'heure est passée), ou remplacée par une nouvelle date.
  if (effect.demo === "done" || effect.demo === "reschedule" || effect.demo === "cancel" || effect.demo === "noshow") {
    const demos = await prisma.calendarEntry.findMany({
      where: { companyId: entry.companyId, type: "DEMO", status: "PLANNED", ...(effect.demo === "noshow" ? { date: { lte: new Date() } } : {}) },
    });
    if (demos.length) {
      const ids = demos.map((d) => d.id);
      if (effect.demo === "done") {
        await prisma.calendarEntry.updateMany({ where: { id: { in: ids } }, data: { status: "DONE", completedAt: new Date() } });
        ctx.undo.reopenIds.push(...ids);
        summary.push("démo notée comme réalisée");
      } else {
        await prisma.calendarEntry.updateMany({ where: { id: { in: ids } }, data: { status: "CANCELLED" } });
        ctx.undo.cancelledIds.push(...ids);
        // No show : l'événement passé reste dans Google Agenda.
        if (effect.demo !== "noshow") for (const d of demos) await removeEvent(d.ownerId, d.googleEventId, d.id);
        if (effect.demo === "cancel") summary.push("démo annulée");
        if (effect.demo === "noshow") summary.push("démo notée non tenue");
      }
    }
  }
  if (effect.demo === "schedule" || effect.demo === "reschedule") {
    const demo = await scheduleDemo(ctx, formData);
    meetLink = demo.meetLink;
    summary.push(...demo.text);
  }

  if (effect.status && (await trackStatus(ctx, effect.status))) summary.push(`statut « ${statusName(effect.status)} »`);

  // Affaire tranchée : plus de relance ni de démo à faire.
  if (effect.closing) {
    const open = await prisma.calendarEntry.findMany({
      where: { companyId: entry.companyId, status: "PLANNED", type: { in: [...PROSPECTING_TYPES, "DEMO"] } },
      select: { id: true, ownerId: true, googleEventId: true, type: true },
    });
    if (open.length) {
      const ids = open.map((e) => e.id);
      await prisma.calendarEntry.updateMany({ where: { id: { in: ids } }, data: { status: "CANCELLED" } });
      ctx.undo.cancelledIds.push(...ids);
      for (const e of open) if (e.type === "DEMO") await removeEvent(e.ownerId, e.googleEventId, e.id);
      summary.push(`${open.length} tâche(s) devenue(s) inutile(s) annulée(s)`);
    }
  }

  if (effect.next) {
    // Client : plus de mail de suivi automatique, le prochain contact devient un appel.
    const n = { ...effect.next, type: clientFollowUpType(effect.status ?? entry.company.status, effect.next.type) };
    if (n.relance && entry.followUpNumber >= MAX_STAGE_RELANCES) {
      summary.push(`${MAX_STAGE_RELANCES} relances faites : plus de relance prévue`);
    } else if (
      (n.unique || n.relance) &&
      (await prisma.calendarEntry.count({ where: { companyId: entry.companyId, status: "PLANNED", type: n.type, notes: n.note } })) > 0
    ) {
      // Pas de doublon : une relance identique est déjà prévue.
      summary.push(n.relance ? "une relance est déjà prévue" : "la tâche est déjà prévue");
    } else {
      const withDate = def.input === "callback";
      const date = withDate ? withFixedTime(dateFromForm(formData, n.days, 10)) : dayAt(n.days);
      const created = await prisma.calendarEntry.create({
        data: {
          ...ctx.base,
          type: n.type,
          date,
          followUpNumber: n.relance ? entry.followUpNumber + 1 : 0,
          parentId: n.relance ? entry.id : undefined,
          notes: withDate && note ? note : n.note,
        },
      });
      ctx.undo.createdEntryIds.push(created.id);
      const what = n.relance ? `relance n°${entry.followUpNumber + 1}` : n.type === "CALL" ? "rappel" : n.type === "EMAIL" ? "mail" : "message LinkedIn";
      summary.push(`${what} le ${dayLabel(date)}${withDate || n.type === "CALL" ? ` à ${format(date, "HH:mm")}` : ""}`);
    }
  }

  summary.push(...(await applyNextSteps(ctx, formData)));
  await settle();
  return { summary: `${def.label} : ${summary.join(", ") || "noté sur la fiche"}`, undo: ctx.undo, meetLink };
}

/**
 * Résultat d'étape enregistré depuis la fiche client : utilise la tâche prévue sur ce canal si elle existe, sinon en crée une pour
 * l'occasion (comme recordCompanyOutcome), puis applique les effets propres à l'étape de la pipeline.
 */
export async function recordStageOutcome(companyId: string, channel: string, outcome: string, formData: FormData): Promise<ActionResult> {
  if (!isChannel(channel)) throw new Error("Canal invalide");
  // Seule une tâche due (aujourd'hui ou en retard) est clôturée par le résultat : les tâches de préparation à venir (confirmation la veille,
  // récap du lendemain…) restent prévues.
  const plannedAll = await prisma.calendarEntry.findMany({
    where: { companyId, status: "PLANNED", type: { in: CHANNEL_TYPES[channel] }, date: { lte: endOfDay(new Date()) } },
    orderBy: { date: "asc" },
  });
  const contacts = await prisma.contact.findMany({ where: { companyId } });
  const chosen = contacts.find((c) => c.id === String(formData.get("contactId") ?? "")) ?? null;
  // LinkedIn arrêté pour ce contact (profil introuvable, pas intéressé, demande non acceptée en 2 semaines) : on ne le recontacte plus par là.
  if (channel === "LINKEDIN" && chosen?.stoppedChannels.includes("LINKEDIN") && ["SENT", "PENDING_ACCEPT", "INVITE_SENT"].includes(outcome)) {
    throw new Error(stoppedMessage(chosen.name, "LINKEDIN"));
  }
  const preferred = chosen ?? pickForChannel(contacts, channel);
  // Une tâche sans contact précis compte pour le contact de tête.
  const leadId = sortContacts(contacts)[0]?.id;
  const planned = chosen
    ? plannedAll.find((e) => e.contactId === chosen.id || (e.contactId === null && chosen.id === leadId))
    : (plannedAll.find((e) => e.contactId === preferred?.id) ?? plannedAll[0]);
  if (planned) return processStageOutcome(planned.id, outcome, formData);

  const [company, me] = await Promise.all([prisma.company.findUnique({ where: { id: companyId }, select: { assignedToId: true } }), currentUser()]);
  if (!company) throw new Error("Entreprise introuvable");
  const allContacts = contacts;
  const target = chosen ?? pickForChannel(allContacts, channel) ?? sortContacts(allContacts)[0] ?? null;
  const adHoc = await prisma.calendarEntry.create({
    data: { companyId, contactId: target?.id ?? null, ownerId: me?.uid ?? company.assignedToId, type: channel, date: new Date() },
  });
  try {
    const result = await processStageOutcome(adHoc.id, outcome, formData);
    result.undo.createdEntryIds.push(adHoc.id);
    return result;
  } catch (e) {
    await prisma.calendarEntry.delete({ where: { id: adHoc.id } }).catch(() => {});
    throw e;
  }
}

/**
 * Résultat enregistré depuis la fiche client (sans passer par la file du cockpit) : utilise la tâche prévue sur ce canal
 * si elle existe, sinon en crée une pour l'occasion, puis applique exactement la même automatisation que le cockpit.
 */
/** Action notée depuis la fiche ou la séance de cold call alors que la prochaine étape de la cadence est prévue plus tard. */
const OFF_CYCLE_NOTE = "Hors cadence";

export async function recordCompanyOutcome(companyId: string, channel: string, outcome: string, formData: FormData): Promise<ActionResult> {
  if (!isChannel(channel)) throw new Error("Canal invalide");
  const plannedAll = await prisma.calendarEntry.findMany({
    where: { companyId, status: "PLANNED", type: { in: CHANNEL_TYPES[channel] } },
    orderBy: { date: "asc" },
  });
  // Contact choisi dans la fiche (message, invitation LinkedIn, appel, mail : chaque contact de l'entreprise peut être ciblé) ; sinon le meilleur contact du canal.
  const contacts = await prisma.contact.findMany({ where: { companyId } });
  const chosen = contacts.find((c) => c.id === String(formData.get("contactId") ?? "")) ?? null;
  // Plusieurs contacts peuvent avoir une tâche prévue : on traite celle du contact ciblé, ou à défaut celle du contact que la fiche met en avant.
  const preferred = chosen ?? pickForChannel(contacts, channel);
  // Une tâche sans contact précis compte pour le contact de tête.
  const leadId = sortContacts(contacts)[0]?.id;
  // Une étape de la cadence prévue plus tard ne se fait jamais avant son jour : l'appel passé aujourd'hui (séance de cold call, appel à la main
  // noté depuis la fiche) n'est pas cette étape. Il est noté à part, « hors cadence », et la cadence garde ses dates.
  const endToday = endOfDay(new Date());
  const later = plannedAll.filter((e) => isCycleStage(e.cycleStage) && e.date > endToday);
  const usable = plannedAll.filter((e) => !later.includes(e));
  const planned = chosen
    ? usable.find((e) => e.contactId === chosen.id || (e.contactId === null && chosen.id === leadId))
    : (usable.find((e) => e.contactId === preferred?.id) ?? usable[0]);
  if (planned) return recordProspectOutcome(planned.id, outcome, formData);

  const [company, me] = await Promise.all([prisma.company.findUnique({ where: { id: companyId }, select: { assignedToId: true } }), currentUser()]);
  if (!company) throw new Error("Entreprise introuvable");
  const allContacts = contacts;
  const target = chosen ?? pickForChannel(allContacts, channel) ?? sortContacts(allContacts)[0] ?? null;
  const adHoc = await prisma.calendarEntry.create({
    data: {
      companyId,
      contactId: target?.id ?? null,
      ownerId: me?.uid ?? company.assignedToId,
      type: channel,
      date: new Date(),
      // Avec une consigne, la tâche n'est pas prise pour une étape du schéma : son résultat ne fait pas avancer le canal.
      ...(later.length ? { notes: `${OFF_CYCLE_NOTE} (prochaine étape le ${dayLabel(later[0].date)})` } : {}),
    },
  });
  try {
    const result = await recordProspectOutcome(adHoc.id, outcome, formData);
    result.undo.createdEntryIds.push(adHoc.id);
    return result;
  } catch (e) {
    await prisma.calendarEntry.delete({ where: { id: adHoc.id } }).catch(() => {});
    throw e;
  }
}

/**
 * Message WhatsApp envoyé depuis la fiche : l'étape WhatsApp du cycle prévue aujourd'hui (ou en retard) est terminée « Message envoyé »
 * (un seul message, pas de relance) ; sans étape due, simple note sur la fiche.
 */
export async function logWhatsappMessage(companyId: string, contactId: string | null): Promise<void> {
  await blockIfRestricted();
  const user = await currentUser();
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
  if (!company) throw new Error("Entreprise introuvable");
  const due = await prisma.calendarEntry.findFirst({ where: { companyId, status: "PLANNED", type: "WHATSAPP", date: { lte: endOfDay(new Date()) } }, orderBy: { date: "asc" } });
  if (due) {
    await processOutcome(due.id, "SENT", new FormData());
    return;
  }
  const contact = contactId ? await prisma.contact.findFirst({ where: { id: contactId, companyId }, select: { id: true } }) : null;
  await prisma.interaction.create({
    data: { companyId, contactId: contact?.id ?? null, type: "NOTE", subject: "WhatsApp", content: "Message WhatsApp envoyé", authorName: user?.displayName, authorId: user?.uid ?? null },
  });
  await settle();
}

/**
 * Le prospect a répondu sur WhatsApp (après le message, sans relance) : une tâche « Réponse reçue » ouvre le cockpit WhatsApp sur lui pour noter
 * la suite (intéressé : démo ou « En attente » ; pas intéressé : « Perdu » ; à suivre), qui agit sur son statut et sur les autres canaux.
 */
export async function openWhatsappReply(companyId: string) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const last = await prisma.interaction.findFirst({ where: { companyId, subject: "WhatsApp" }, orderBy: { date: "desc" }, select: { contactId: true } });
  const open = await prisma.calendarEntry.findFirst({ where: { companyId, status: "PLANNED", type: "WHATSAPP", notes: { startsWith: REPLY_NOTE_PREFIX } }, select: { id: true } });
  const task =
    open ??
    (await prisma.calendarEntry.create({
      data: { companyId, contactId: last?.contactId ?? null, ownerId: me.uid, type: "WHATSAPP", date: new Date(), volet: "SALES", notes: `${REPLY_NOTE_PREFIX} sur WhatsApp : note sa réponse` },
    }));
  redirect(`/prospecter?canal=WHATSAPP&focus=${task.id}`);
}

/**
 * Action express lancée depuis le cockpit, sans quitter le prospect en cours :
 * mail ou message LinkedIn envoyé (journalisé ; un mail du cycle passe à l'étape suivante), WhatsApp/SMS, ou réunion Google Meet immédiate.
 */
export async function logExpressAction(entryId: string, kind: string, formData: FormData): Promise<ActionResult> {
  const ctx = await loadCockpitContext(entryId);
  const summary: string[] = [];
  let meetLink: string | null = null;
  let label: string;

  switch (kind as ExpressKind) {
    case "EMAIL":
    case "LINKEDIN":
    case "WHATSAPP": {
      const channel = kind as "EMAIL" | "LINKEDIN" | "WHATSAPP";
      label = channel === "EMAIL" ? "Mail envoyé" : channel === "LINKEDIN" ? "Message LinkedIn envoyé" : "Message WhatsApp envoyé";
      await logInteraction(ctx, channel === "EMAIL" ? "EMAIL" : "NOTE", label, channel === "LINKEDIN" ? "LinkedIn" : channel === "WHATSAPP" ? "WhatsApp" : null);
      // Seule l'étape due (aujourd'hui ou en retard) de ce canal est faite : une étape prévue plus tard (J+2, J+5…) ne s'avance jamais.
      const planned = await prisma.calendarEntry.findFirst({
        where: { companyId: ctx.entry.companyId, status: "PLANNED", type: { in: CHANNEL_TYPES[channel] }, date: { lte: endOfDay(new Date()) } },
        orderBy: { date: "asc" },
      });
      // La tâche prévue de ce canal est faite : un mail du cycle fait passer à l'étape suivante (LinkedIn ne se relance plus tout seul).
      const stage = planned && isProspectStatus(ctx.entry.company.status) ? stageOfEntry(planned) : null;
      if (planned) await completeEntry(ctx, planned.id);
      summary.push(planned && stage ? await advanceCycle(ctx, stage) : "noté sur la fiche");
      await continueSequence(ctx, summary);
      break;
    }
    case "LINKEDIN_INVITE": {
      label = "Demande de connexion LinkedIn envoyée";
      await logInteraction(ctx, "NOTE", label, "LinkedIn");
      const planned = await prisma.calendarEntry.findFirst({
        where: { companyId: ctx.entry.companyId, status: "PLANNED", type: "LINKEDIN" },
        orderBy: { date: "asc" },
      });
      if (planned) await completeEntry(ctx, planned.id);
      const date = await scheduleLinkedinMessage(ctx);
      summary.push(`message à envoyer le ${dayLabel(date)}, une fois la demande acceptée`);
      await continueSequence(ctx, summary);
      break;
    }
    case "SMS":
      label = "SMS envoyé";
      await logInteraction(ctx, "NOTE", label, "SMS");
      summary.push("noté sur la fiche");
      break;
    case "MEET_NOW": {
      label = "Réunion Meet immédiate";
      if (!(await googleReady(ctx.base.ownerId))) throw new Error("Connecte Google Agenda (page Agenda) pour créer une réunion Meet.");
      const email = await captureEmail(ctx, formData);
      const r = await createMeetEvent(ctx.base.ownerId!, {
        summary: `Parcel × ${ctx.entry.company.name}`,
        start: new Date(Date.now() + 2 * 60_000),
        attendeeEmail: email,
      });
      if (!r.meetLink) throw new Error("Google n'a pas renvoyé de lien Meet.");
      meetLink = r.meetLink;
      await logInteraction(ctx, "MEETING", `Réunion Google Meet immédiate : ${r.meetLink}`);
      summary.push(email ? `invitation envoyée à ${email}, lien copié` : "lien copié (aucun email connu)");
      break;
    }
    default:
      throw new Error("Action inconnue");
  }

  await settle();
  return { summary: `${label} : ${summary.join(", ")}`, undo: ctx.undo, meetLink };
}

// ---------- Gmail : réponses, mails envoyés et mails rejetés ----------

export type MailSyncResult = {
  status: "off" | "reconnect" | "busy" | "skipped" | "ok" | "error";
  message?: string;
  replies: number;
  sent: number;
  bounces: number;
  auto: number;
  /** Réponses à une invitation d'agenda (call de démo accepté…) : notées, sans tâche « Répondre ». */
  calendar: number;
  /** Vrai si quelque chose a changé dans le CRM (les pages doivent se rafraîchir). */
  changed: boolean;
  details: string[];
};

const MAIL_SYNC_EVERY_MS = 3 * 60_000;
const MAIL_SYNC_FIRST_LOOKBACK_MS = 3 * 86_400_000;
const emptySync = (status: MailSyncResult["status"], message?: string): MailSyncResult => ({
  status,
  message,
  replies: 0,
  sent: 0,
  bounces: 0,
  auto: 0,
  calendar: 0,
  changed: false,
  details: [],
});

/**
 * Lit la boîte Gmail de l'utilisateur connecté (lecture seule) et met le CRM à jour :
 * - un prospect répond → séquence de relances arrêtée, tâche « Répondre » en tête de la file ;
 * - un mail est rejeté → 2e adresse ou contact suivant ;
 * - un mail envoyé (ex. depuis un brouillon du CRM) → tâche mail terminée, relance planifiée.
 * Chaque message n'est traité qu'une fois (identifiant Gmail sur l'historique), même si plusieurs onglets synchronisent en même temps.
 */
export async function syncMailbox(opts: { force?: boolean } = {}): Promise<MailSyncResult> {
  const me = await currentUser();
  if (!me) return emptySync("off");
  const account = await getGoogleAccount(me.uid, "MAIL");
  if (!account) return emptySync("off");
  if (!hasGmailAccess(account)) return emptySync("reconnect", "Reconnecte ton compte Gmail (page Agenda) pour activer les brouillons et la détection des réponses.");

  const now = Date.now();
  const minGap = opts.force ? 10_000 : MAIL_SYNC_EVERY_MS;
  if (account.mailSyncedAt && now - account.mailSyncedAt.getTime() < minGap) return emptySync("skipped");
  const locked = await prisma.googleAccount.updateMany({
    where: { id: account.id, OR: [{ mailSyncStartedAt: null }, { mailSyncStartedAt: { lt: new Date(now - 2 * 60_000) } }] },
    data: { mailSyncStartedAt: new Date(now) },
  });
  if (locked.count === 0) return emptySync("busy");

  try {
    const since = (account.mailSyncedAt?.getTime() ?? now - MAIL_SYNC_FIRST_LOOKBACK_MS) - 60_000;
    const [inbox, sent] = await Promise.all([
      listMessageIds(me.uid, { labelId: "INBOX", afterMs: since, query: "-category:promotions -category:social -category:forums", max: 200 }),
      listMessageIds(me.uid, { labelId: "SENT", afterMs: since, max: 100 }),
    ]);
    const ids = Array.from(new Set([...inbox, ...sent]));
    const known = new Set(
      (await prisma.interaction.findMany({ where: { externalId: { in: ids.map((id) => `gmail:${id}`) } }, select: { externalId: true } })).map((i) => i.externalId)
    );
    const messages = await getMessages(me.uid, ids.filter((id) => !known.has(`gmail:${id}`)));
    // L'annuaire (tous les contacts et sites, ~0,5 Mo) n'est lu que s'il y a de nouveaux mails à trier : la plupart des passages
    // (toutes les 5 minutes, et à chaque retour sur l'onglet) n'en ont aucun.
    const events = messages.length
      ? classifyMessages(
          messages,
          buildDirectory(
            await prisma.contact.findMany({ select: { id: true, companyId: true, email: true, email2: true, isDecisionMaker: true, isPrimary: true, createdAt: true } }),
            await prisma.company.findMany({ select: { id: true, website: true } })
          ),
          account.email
        )
      : [];

    const result = emptySync("ok");
    for (const ev of events) {
      try {
        await applyMailEvent(ev, me, result);
      } catch (e) {
        console.error(`Événement Gmail « ${ev.kind} » non traité`, e);
      }
    }
    result.changed = result.replies + result.sent + result.bounces + result.auto + result.calendar > 0;
    await prisma.googleAccount.update({ where: { id: account.id }, data: { mailSyncedAt: new Date(now), mailSyncStartedAt: null } });
    if (result.changed) await settle();
    return result;
  } catch (e) {
    await prisma.googleAccount.update({ where: { id: account.id }, data: { mailSyncStartedAt: null } }).catch(() => {});
    if (e instanceof GmailAuthError) return emptySync("reconnect", `Gmail : ${e.message}. Reconnecte ton compte (page Agenda).`);
    console.error("Synchronisation Gmail impossible", e);
    return emptySync("error", e instanceof Error ? e.message : "Synchronisation Gmail impossible");
  }
}

/**
 * Adresses invalides retrouvées dans toute la boîte Gmail (12 derniers mois, archivés compris) : chaque mail rejeté (Mailer-Daemon,
 * Postmaster) d'un contact du CRM est traité comme à la synchro : 2e adresse ou contact suivant, adresse mise sur la liste noire.
 * Un message déjà traité ne compte pas deux fois.
 */
export async function scanBounces(): Promise<{ ok: boolean; message: string; found: number; details: string[] }> {
  const me = await currentUser();
  if (!me) return { ok: false, message: "Non connecté", found: 0, details: [] };
  const account = await getGoogleAccount(me.uid, "MAIL");
  if (!account || !hasGmailAccess(account)) return { ok: false, message: "Connecte ton compte Gmail (page Agenda) pour lire ta boîte.", found: 0, details: [] };
  try {
    const lists = await Promise.all(
      // Gmail, Outlook (« Undeliverable »), serveurs français (« non remis »).
      ["from:mailer-daemon", "from:postmaster", 'subject:(undeliverable OR "non remis" OR "delivery status notification")'].map((q) =>
        listMessageIds(me.uid, { query: `${q} newer_than:365d`, max: 500 })
      )
    );
    const ids = Array.from(new Set(lists.flat()));
    const known = new Set(
      (await prisma.interaction.findMany({ where: { externalId: { in: ids.map((id) => `gmail:${id}`) } }, select: { externalId: true } })).map((i) => i.externalId)
    );
    // Les rejets archivés ou rangés hors de la boîte de réception comptent aussi.
    const messages = (await getMessages(me.uid, ids.filter((id) => !known.has(`gmail:${id}`)))).map((m) => ({ ...m, labelIds: [...m.labelIds.filter((l) => l !== "SENT"), "INBOX"] }));
    const directory = buildDirectory(
      await prisma.contact.findMany({ select: { id: true, companyId: true, email: true, email2: true, isDecisionMaker: true, isPrimary: true, createdAt: true } }),
      await prisma.company.findMany({ select: { id: true, website: true } })
    );
    const result = emptySync("ok");
    for (const ev of classifyMessages(messages, directory, account.email)) {
      if (ev.kind !== "bounce") continue;
      await applyMailEvent(ev, me, result).catch((e) => console.error("Rejet Gmail non traité", e));
    }
    if (result.bounces) await settle();
    return {
      ok: true,
      found: result.bounces,
      details: result.details,
      message: `${ids.length} mail(s) rejeté(s) lu(s) dans ta boîte, ${result.bounces} nouvelle(s) adresse(s) invalide(s) de contacts du CRM.`,
    };
  } catch (e) {
    if (e instanceof GmailAuthError) return { ok: false, message: `Gmail : ${e.message}. Reconnecte ton compte (page Agenda).`, found: 0, details: [] };
    console.error("Recherche des mails rejetés impossible", e);
    return { ok: false, message: "Lecture de la boîte impossible, réessaie dans un instant.", found: 0, details: [] };
  }
}

/** Note l'événement dans l'historique en le rattachant au message Gmail ; renvoie null si ce message a déjà été traité. */
async function claimMail(
  ev: MailEvent,
  d: { type: InteractionType; subject: string; content: string; contactId: string | null; authorName?: string | null; authorId?: string | null }
): Promise<string | null> {
  try {
    const i = await prisma.interaction.create({
      data: {
        companyId: ev.companyId,
        contactId: d.contactId,
        type: d.type,
        subject: d.subject,
        content: d.content,
        authorName: d.authorName ?? null,
        authorId: d.authorId ?? null,
        date: new Date(ev.msg.internalDate || Date.now()),
        externalId: `gmail:${ev.msg.id}`,
      },
    });
    return i.id;
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return null;
    throw e;
  }
}

/** Suivi client (après la démo) : un rendez-vous convenu avec lui est un call d'avancement. */
const inFollowUp = (status: PipelineStatus) => !isProspectStatus(status) && status !== "DEMO_SCHEDULED" && status !== "LOST";

/** Prochain rendez-vous prévu avec l'entreprise (démo, visite, rendez-vous, pas une session) : le plus proche de `near`, sinon le premier à venir. */
async function upcomingMeeting(companyId: string, near?: Date | null) {
  const list = await prisma.calendarEntry.findMany({
    where: { companyId, status: "PLANNED", session: null, type: { in: ["DEMO", "VISIT", "OTHER"] }, date: { gte: startOfDay(new Date()) } },
    orderBy: { date: "asc" },
    select: { id: true, type: true, date: true },
  });
  if (!near) return list[0] ?? null;
  // Un rendez-vous à plus de 2 h de l'heure convenue n'est pas celui-là.
  const close = list.filter((e) => Math.abs(e.date.getTime() - near.getTime()) <= 2 * 3600_000);
  return close.sort((a, b) => Math.abs(a.date.getTime() - near.getTime()) - Math.abs(b.date.getTime() - near.getTime()))[0] ?? null;
}

/** Nom d'un rendez-vous dans l'historique : la démo d'un prospect, le call d'avancement d'un client. */
const meetingName = (type: CalendarEntryType, status: PipelineStatus) => (inFollowUp(status) ? "Call d'avancement" : type === "DEMO" ? "Démo" : "Rendez-vous");

/** Canaux arrêtés pour les autres contacts quand un prospect répond (« reprendre » sur la fiche les relance). */
const REPLY_PAUSE = ["EMAIL", "CALL", "LINKEDIN", "WHATSAPP"];
/** Réponses qui ne font pas de leur auteur l'interlocuteur : absence, refus, désinscription, renvoi vers quelqu'un d'autre. */
const NOT_ENGAGED: ReplyCategory[] = ["OUT_OF_OFFICE", "UNSUBSCRIBE", "NOT_INTERESTED", "WRONG_PERSON"];

/**
 * Prospect qui répond : la personne qui a écrit devient le contact principal (ajoutée aux contacts si son adresse était inconnue, une réponse
 * venue du domaine de l'entreprise étant sinon attribuée au premier contact), et les relances des autres contacts sont mises en pause.
 */
async function takeOverReply(company: { id: string; contacts: Contact[] }, ev: Extract<MailEvent, { kind: "reply" }>, interactionId: string) {
  const email = ev.senderEmail.trim().toLowerCase();
  const sender =
    company.contacts.find((c) => [c.email, c.email2].some((m) => m?.trim().toLowerCase() === email)) ??
    (await prisma.contact.create({ data: { companyId: company.id, name: hasRealName(ev.senderName) ? ev.senderName : email, email } }));
  const paused = company.contacts.filter((c) => c.id !== sender.id && REPLY_PAUSE.some((ch) => !c.stoppedChannels.includes(ch)));
  await prisma.$transaction([
    prisma.contact.updateMany({ where: { companyId: company.id, id: { not: sender.id }, isPrimary: true }, data: { isPrimary: false } }),
    prisma.contact.update({ where: { id: sender.id }, data: { isPrimary: true } }),
    ...paused.map((c) => prisma.contact.update({ where: { id: c.id }, data: { stoppedChannels: Array.from(new Set([...c.stoppedChannels, ...REPLY_PAUSE])) } })),
    prisma.interaction.update({ where: { id: interactionId }, data: { contactId: sender.id, authorName: sender.name } }),
    ...(paused.length
      ? [
          prisma.interaction.create({
            data: {
              companyId: company.id,
              contactId: sender.id,
              type: "NOTE",
              subject: "Contact principal",
              content: `${sender.name} a répondu et devient le contact principal. Relances en pause pour ${paused.map((c) => c.name).join(", ")} (« reprendre » sur leur contact pour les relancer).`,
            },
          }),
        ]
      : []),
  ]);
  return { id: sender.id, name: sender.name, paused: paused.length };
}

async function applyMailEvent(ev: MailEvent, me: NonNullable<Awaited<ReturnType<typeof currentUser>>>, result: MailSyncResult) {
  const company = await prisma.company.findUnique({ where: { id: ev.companyId }, include: { contacts: true } });
  if (!company) return;
  const contacts = sortContacts(company.contacts);
  const contact = contacts.find((c) => c.id === ev.contactId) ?? null;
  const contactName = contact && hasRealName(contact.name) ? contact.name : ev.kind === "reply" || ev.kind === "auto" || ev.kind === "calendar" ? ev.senderName : "ce contact";
  const snippet = ev.msg.snippet.replace(/\s+/g, " ").trim().slice(0, 300);

  // Invitation acceptée (refusée, provisoire) : notée sur le rendez-vous qu'elle concerne (démo, call d'avancement) et dans l'historique ;
  // ce n'est pas un mail auquel répondre.
  if (ev.kind === "calendar") {
    const word = ev.answer === "accepted" ? "acceptée" : ev.answer === "declined" ? "refusée" : "acceptée provisoirement";
    const meeting = await upcomingMeeting(company.id);
    const what = meeting ? `${meetingName(meeting.type, company.status)} du ${format(meeting.date, "EEE d MMM 'à' HH:mm", { locale: fr })} : invitation` : "Invitation";
    const claimed = await claimMail(ev, {
      type: "NOTE",
      subject: "Agenda",
      content: `${what} ${word} par ${ev.senderName} — « ${ev.subject} »`,
      contactId: ev.contactId,
      authorName: contactName,
    });
    if (!claimed) return;
    result.calendar++;
    if (meeting) await prisma.calendarEntry.update({ where: { id: meeting.id }, data: { answer: ev.answer } });
    if (meeting || ev.answer === "declined") result.details.push(`${company.name} : ${what.charAt(0).toLowerCase()}${what.slice(1)} ${word} par ${contactName}`);
    return;
  }

  if (ev.kind === "auto") {
    const claimed = await claimMail(ev, {
      type: "NOTE",
      subject: "Réponse automatique",
      content: `Réponse automatique de ${ev.senderName} (absence, accusé de réception…) — « ${ev.subject} »`,
      contactId: ev.contactId,
      authorName: contactName,
    });
    if (claimed) result.auto++;
    return;
  }

  if (ev.kind === "reply") {
    // L'IA lit la réponse : l'action suivante se crée seule (sans IA, le traitement habituel s'applique).
    const verdict = await classifyReply({ subject: ev.subject, snippet, contactName, companyName: company.name, client: inFollowUp(company.status) });
    const aiLabel = verdict ? `IA : ${replyCategoryLabels[verdict.category]}` : "";
    const claimed = await claimMail(ev, {
      type: "NOTE",
      subject: "Réponse reçue",
      content: `Réponse reçue de ${ev.senderName} (${ev.senderEmail}) — « ${ev.subject} »${snippet ? ` : ${snippet}` : ""}${verdict ? `\n${aiLabel} — ${verdict.summary}` : ""}`,
      contactId: ev.contactId,
      authorName: contactName,
    });
    if (!claimed) return;
    try {
      result.replies++;
      // Prospect qui s'engage (pas une absence, un refus ni un renvoi vers quelqu'un d'autre) : il devient le contact principal et les relances
      // des autres contacts sont mises en pause.
      const taken = isProspectStatus(company.status) && !(verdict && NOT_ENGAGED.includes(verdict.category)) ? await takeOverReply(company, ev, claimed) : null;
      const replierId = taken?.id ?? ev.contactId;
      const replier = taken?.name ?? contactName;
      // Rendez-vous convenu par mail : la démo prévue est acceptée ; avec un client, le call d'avancement entre dans l'agenda à l'heure dite.
      if (verdict?.category === "MEETING") {
        const at = verdict.meetingAt ? new Date(`${verdict.meetingAt}:00`) : null;
        const meeting = await upcomingMeeting(company.id, at);
        let when = meeting?.date ?? null;
        if (meeting) await prisma.calendarEntry.update({ where: { id: meeting.id }, data: { answer: "accepted" } });
        else if (inFollowUp(company.status) && at && at > new Date()) {
          const call = await prisma.calendarEntry.create({
            data: {
              companyId: company.id,
              contactId: ev.contactId,
              ownerId: company.assignedToId ?? me.uid,
              volet: "SALES",
              type: "OTHER",
              title: "Call d'avancement",
              date: at,
              durationMin: 30,
              answer: "accepted",
              notes: `Convenu par mail avec ${contactName} : ${verdict.summary}`,
            },
          });
          await pushEntry(call.id);
          when = at;
        }
        // Rien à répondre : le rendez-vous est posé. Sans date ni rendez-vous prévu, la réponse suit le traitement habituel (tâche « Répondre »).
        if (when) {
          const name = meeting ? meetingName(meeting.type, company.status) : "Call d'avancement";
          result.details.push(`${company.name} : ${name.toLowerCase()} du ${format(when, "dd/MM 'à' HH:mm")} accepté(e) par ${contactName}`);
          return;
        }
      }
      if (CLIENT_STATUSES.includes(company.status)) {
        result.details.push(`${company.name} : réponse de ${contactName} (client, notée sur la fiche)`);
        return;
      }
      const planned = await prisma.calendarEntry.findMany({
        where: { companyId: company.id, status: "PLANNED", type: { in: PROSPECTING_TYPES } },
        select: { id: true, notes: true, contactId: true, date: true },
      });
      const ofContact = planned.filter((e) => !ev.contactId || e.contactId === ev.contactId);
      // Absent : rien à répondre, la séquence continue et reprend à son retour.
      if (verdict?.category === "OUT_OF_OFFICE") {
        if (verdict.returnDate) {
          const back = workday(new Date(`${verdict.returnDate}T09:00`));
          const moved = ofContact.filter((e) => e.date < back).map((e) => e.id);
          if (moved.length) await prisma.calendarEntry.updateMany({ where: { id: { in: moved } }, data: { date: back } });
          result.details.push(`${company.name} : ${contactName} est absent(e) jusqu'au ${format(back, "dd/MM")} — ${moved.length} tâche(s) décalée(s) à son retour`);
        } else result.details.push(`${company.name} : ${contactName} est absent(e), la séquence continue`);
        return;
      }
      // Ne plus être contacté : tous les canaux arrêtés pour cette personne, ses tâches retirées.
      if (verdict?.category === "UNSUBSCRIBE" && ev.contactId) {
        await prisma.contact.update({ where: { id: ev.contactId }, data: { stoppedChannels: ["EMAIL", "CALL", "LINKEDIN"] } });
        await prisma.calendarEntry.updateMany({ where: { id: { in: ofContact.map((e) => e.id) } }, data: { status: "CANCELLED" } });
        result.details.push(`${company.name} : ${contactName} ne veut plus être contacté(e) — prospection arrêtée pour cette personne`);
        return;
      }
      // Pas intéressé : plus de prospection vers cette personne ; la tâche « Répondre » sert à confirmer (et à classer en Perdu).
      if (verdict?.category === "NOT_INTERESTED" && ev.contactId) {
        await prisma.contact.update({ where: { id: ev.contactId }, data: { stoppedChannels: ["EMAIL", "CALL", "LINKEDIN"] } });
      }
      // Pas maintenant : on le recontacte à la date qu'il donne (dans 3 mois sinon).
      if (verdict?.category === "NOT_NOW") {
        const later = verdict.returnDate ? workday(new Date(`${verdict.returnDate}T09:00`)) : dayAt(63);
        await prisma.calendarEntry.create({
          // Client : on le rappelle plutôt que de lui écrire un mail de suivi.
          data: { companyId: company.id, contactId: replierId, ownerId: me.uid, volet: "SALES", type: clientFollowUpType(company.status, "EMAIL"), date: later, notes: `Recontacter (pas maintenant) : ${verdict.summary}` },
        });
      }
      // Mauvaise personne : la personne indiquée rejoint les contacts de l'entreprise.
      if (verdict?.category === "WRONG_PERSON" && verdict.referralEmail && !company.contacts.some((c) => [c.email, c.email2].some((m) => m?.toLowerCase() === verdict.referralEmail!.toLowerCase()))) {
        await prisma.contact.create({ data: { companyId: company.id, name: verdict.referralName || verdict.referralEmail, email: verdict.referralEmail, role: `Indiqué(e) par ${contactName}` } });
      }
      // Une seule tâche « Répondre » ouverte à la fois par entreprise.
      let replyId = planned.find((e) => isReplyTask(e.notes))?.id;
      replyId ??= (
        await prisma.calendarEntry.create({
          data: {
            companyId: company.id,
            contactId: replierId,
            ownerId: me.uid,
            volet: "SALES",
            type: "EMAIL",
            date: new Date(),
            notes: `${REPLY_NOTE_PREFIX} de ${replier} : « ${ev.subject} »${verdict ? ` — ${aiLabel}${verdict.category === "NOT_INTERESTED" ? " (confirme et classe en Perdu si besoin)" : ""}` : ""}`,
          },
        })
      ).id;
      // La séquence de relances s'arrête : le prospect a répondu.
      const stop = planned.filter((e) => !isReplyTask(e.notes)).map((e) => e.id);
      if (stop.length) await prisma.calendarEntry.updateMany({ where: { id: { in: stop } }, data: { status: "CANCELLED" } });
      const pausedNote = taken?.paused ? `, relances en pause pour ${taken.paused} autre(s) contact(s)` : "";
      result.details.push(`${company.name} : ${replier} a répondu${taken ? " et devient le contact principal" : ""}${stop.length ? ` — ${stop.length} relance(s) annulée(s)` : ""}${pausedNote}`);
      fireRules({ trigger: "REPLY_RECEIVED", value: verdict?.category ?? null, companyId: company.id, actorId: me.uid });
    } catch (e) {
      await prisma.interaction.delete({ where: { id: claimed } }).catch(() => {});
      throw e;
    }
    return;
  }

  if (ev.kind === "bounce") {
    if (!contact) return;
    const claimed = await claimMail(ev, {
      type: "NOTE",
      subject: "Mail non remis",
      content: `Mail non remis à ${ev.address} — « ${ev.subject} »`,
      contactId: contact.id,
      authorName: contactName,
    });
    if (!claimed) return;
    result.bounces++;
    const same = (a: string | null) => a?.trim().toLowerCase() === ev.address;
    const wasMain = same(contact.email);
    const wasSecond = same(contact.email2);
    const hadSecond = !!contact.email2?.trim();
    // Adresse rejetée : retirée de toutes les fiches (la 2e adresse prend sa place si elle est bonne) et plus jamais proposée.
    // Sans autre adresse, les mails prévus pour ce contact sont annulés (voir deadContacts).
    await markDead("EMAIL", ev.address, { by: me.displayName, reason: "Mail non remis", quietFor: contact.id });
    if (wasMain && hadSecond) {
      result.details.push(`${company.name} : adresse de ${contactName} invalide, 2e email utilisé`);
    } else if (wasSecond) {
      result.details.push(`${company.name} : 2e adresse de ${contactName} invalide, retirée`);
    } else if (wasMain) {
      await ensureCycleStep(company.id, { ownerId: company.assignedToId ?? me.uid, volet: "SALES", authorName: me.displayName, authorId: me.uid });
      result.details.push(`${company.name} : adresse de ${contactName} invalide, retirée de la fiche`);
    }
    return;
  }

  // Mail envoyé (depuis un brouillon du CRM ou directement dans Gmail).
  const at = new Date(ev.msg.internalDate || Date.now());
  // Suivi des ouvertures : le mail est parti, ses ouvertures comptent à partir de maintenant.
  await markTrackerSent(me.uid, ev.address, at).catch(() => {});
  const manual = await prisma.interaction.findFirst({
    where: { companyId: company.id, type: "EMAIL", externalId: null, date: { gte: new Date(at.getTime() - 6 * 3600_000), lte: new Date(at.getTime() + 6 * 3600_000) } },
    select: { id: true },
  });
  if (manual) return; // déjà noté à la main (« Oui, noter » dans le cockpit)

  const due = await prisma.calendarEntry.findMany({
    where: { companyId: company.id, status: "PLANNED", type: { in: [...CHANNEL_ENTRY_TYPES.EMAIL] }, date: { lte: endOfDay(new Date()) } },
    orderBy: { date: "asc" },
  });
  const entry = due.find((e) => isReplyTask(e.notes)) ?? due.find((e) => e.contactId === ev.contactId) ?? due[0];
  if (entry && (isReplyTask(entry.notes) || SEQUENCE_STATUSES.includes(company.status))) {
    const form = new FormData();
    form.set("note", `Détecté dans Gmail : « ${ev.subject} »`);
    await processOutcome(entry.id, isReplyTask(entry.notes) ? "REPLIED" : "SENT", form, { externalId: `gmail:${ev.msg.id}`, at });
    result.sent++;
    result.details.push(`${company.name} : mail envoyé à ${contactName} détecté, tâche terminée`);
    return;
  }
  const claimed = await claimMail(ev, {
    type: "EMAIL",
    subject: ev.subject,
    content: `Mail envoyé à ${contactName} (${ev.address}) — « ${ev.subject} »`,
    authorId: me.uid,
    contactId: ev.contactId,
    authorName: me.displayName,
  });
  if (claimed) {
    result.sent++;
    result.details.push(`${company.name} : mail envoyé à ${contactName} noté sur la fiche`);
  }
}

/**
 * Envoie un mail de prospection depuis le CRM (Gmail de l'utilisateur), après relecture dans la fenêtre d'envoi. Le mail est noté
 * tout de suite : la tâche mail du jour (celle du cockpit, sinon celle prévue pour ce contact) est terminée avec les relances selon
 * la cadence, sinon une entrée « Mail envoyé » est ajoutée à l'historique. La synchro Gmail ne le compte pas une seconde fois.
 */
export async function sendMailFromCrm(input: {
  companyId: string;
  contactId?: string | null;
  templateId?: string | null;
  reply?: boolean;
  thread?: boolean;
  subject: string;
  body: string;
  /** Tâche à terminer avec ce mail. */
  entryId?: string | null;
  /** false : le cockpit note lui-même le résultat (« Mail envoyé » de l'étape en cours) ; rien d'autre n'est enregistré ici. */
  record?: boolean;
  /** Documents de Gestion › Signature & PJ à joindre (par défaut : ceux cochés d'office). */
  attachIds?: string[] | null;
}): Promise<{ ok: true; to: string; summary: string; result: ActionResult | null } | { ok: false; error: string }> {
  const me = await currentUser();
  if (!me) return { ok: false, error: "Non connecté" };
  const sent = await sendProspectMail({ ...input, custom: { subject: input.subject, body: input.body } });
  if (!sent.ok) return sent;
  if (input.record === false) return { ok: true, to: sent.to, summary: "", result: null };
  const externalId = `gmail:${sent.messageId}`;
  const due = await prisma.calendarEntry.findMany({
    where: { companyId: input.companyId, status: "PLANNED", type: { in: [...CHANNEL_ENTRY_TYPES.EMAIL] }, date: { lte: endOfDay(new Date()) } },
    orderBy: { date: "asc" },
  });
  const entry = due.find((e) => e.id === input.entryId) ?? due.find((e) => isReplyTask(e.notes)) ?? due.find((e) => e.contactId === input.contactId) ?? due[0];
  const status = (await prisma.company.findUnique({ where: { id: input.companyId }, select: { status: true } }))?.status;
  // Comme la synchro Gmail : la tâche est terminée par ce mail pour une réponse ou pendant la prospection (après, l'étape a ses propres résultats).
  if (entry && (entry.id === input.entryId || isReplyTask(entry.notes) || (status && SEQUENCE_STATUSES.includes(status)))) {
    const form = new FormData();
    form.set("note", `Envoyé depuis le CRM : « ${sent.subject} »`);
    const result = await processOutcome(entry.id, isReplyTask(entry.notes) ? "REPLIED" : "SENT", form, { externalId });
    return { ok: true, to: sent.to, summary: result.summary, result };
  }
  const contact = input.contactId ? await prisma.contact.findUnique({ where: { id: input.contactId }, select: { name: true } }) : null;
  await prisma.interaction.create({
    data: {
      companyId: input.companyId,
      contactId: input.contactId ?? null,
      type: "EMAIL",
      subject: sent.subject,
      content: `Mail envoyé depuis le CRM à ${contact?.name ?? sent.to} (${sent.to}) — « ${sent.subject} »`,
      authorId: me.uid,
      authorName: me.displayName,
      externalId,
    },
  });
  await settle();
  return { ok: true, to: sent.to, summary: "noté dans l'historique", result: null };
}

/** Annule la dernière action du cockpit (dans les 30 minutes) : supprime ce qui a été créé et restaure l'état précédent. */
export async function undoProspectAction(token: UndoToken) {
  const since = new Date(token.since);
  if (Number.isNaN(since.getTime()) || Date.now() - since.getTime() > 30 * 60_000) throw new Error("Trop tard pour annuler cette action");
  if (!(await currentUser())) throw new Error("Non connecté");
  const companyId = token.companyId;
  const company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) throw new Error("Entreprise introuvable");

  const created = await prisma.calendarEntry.findMany({ where: { id: { in: token.createdEntryIds }, companyId } });
  for (const e of created) await removeEvent(e.ownerId, e.googleEventId, undefined, true);
  await prisma.calendarEntry.deleteMany({ where: { id: { in: created.map((e) => e.id) } } });
  await prisma.interaction.deleteMany({ where: { id: { in: token.interactionIds }, companyId } });
  await prisma.statusChange.deleteMany({ where: { id: { in: token.statusChangeIds }, companyId } });
  await unmarkDead(token.deadKeys);
  await logActivity({ kind: "history", action: "delete", companyId, summary: "Dernière action annulée (bouton « Annuler ») : tout est revenu comme avant" });
  for (const r of token.contactRestores ?? []) {
    await prisma.contact.updateMany({
      where: { id: r.id, companyId },
      data: { phone: r.phone, phone2: r.phone2, email: r.email, email2: r.email2, stoppedChannels: r.stoppedChannels },
    });
  }
  await prisma.calendarEntry.updateMany({
    where: { id: { in: [...token.reopenIds, ...token.cancelledIds] }, companyId },
    data: { status: "PLANNED", completedAt: null, outcome: null, reason: null },
  });
  for (const m of token.movedEntries ?? []) await prisma.calendarEntry.updateMany({ where: { id: m.id, companyId }, data: { date: new Date(m.date) } });
  if (token.cancelAgainIds?.length) {
    await prisma.calendarEntry.updateMany({ where: { id: { in: token.cancelAgainIds }, companyId }, data: { status: "CANCELLED" } });
  }
  // Pause du cycle posée par l'action : levée (ou remise à sa date d'avant).
  if (token.cycleStartedAtBefore !== undefined) {
    await prisma.company.update({ where: { id: companyId }, data: { cycleStartedAt: token.cycleStartedAtBefore ? new Date(token.cycleStartedAtBefore) : null } });
  }
  if (token.snoozedUntilBefore !== undefined) {
    await prisma.company.update({ where: { id: companyId }, data: { snoozedUntil: token.snoozedUntilBefore ? new Date(token.snoozedUntilBefore) : null } });
  }
  if (STATUSES.includes(token.previousStatus as PipelineStatus)) {
    await prisma.company.update({
      where: { id: companyId },
      data: {
        status: token.previousStatus as PipelineStatus,
        firstContactDate: token.previousFirstContactDate ? new Date(token.previousFirstContactDate) : null,
      },
    });
  }
  await settle();
}

/** Reporte une tâche du cockpit au surlendemain ouvré, même heure (à demain, elle reviendrait en tête de la file). Jeudi : lundi ; vendredi : mardi. */
export async function postponeEntry(entryId: string, today?: string) {
  // « Aujourd'hui » vu du navigateur (le serveur est en UTC : entre minuit et 2 h à Paris, il croit encore être la veille).
  const day = today && /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : format(new Date(), "yyyy-MM-dd");
  return moveEntries([entryId], format(addWorkdays(new Date(`${day}T00:00`), 2), "yyyy-MM-dd"));
}

/** « Passer » dans le cockpit : la tâche est mémorisée et reste derrière les autres de sa catégorie pendant SKIP_DAYS jours (plus de retour en tête au rechargement). */
export async function skipEntry(entryId: string) {
  await assertOwnEntries([entryId]);
  await prisma.calendarEntry.updateMany({ where: { id: entryId, status: "PLANNED" }, data: { skippedAt: new Date() } });
}

/** Clé personnelle de l'extension Chrome LinkedIn : créée (et affichée) une seule fois, remplace la précédente. */
export async function generateExtensionToken(): Promise<string> {
  const user = await currentUser();
  if (!user) throw new Error("Connecte-toi");
  return createExtensionToken(user.uid);
}

export async function revokeMyExtensionToken() {
  const user = await currentUser();
  if (!user) throw new Error("Connecte-toi");
  await revokeExtensionToken(user.uid);
  revalidatePath("/gestion");
  revalidatePath("/extension");
}

// ---------- Signature, pièce jointe et modèle favori (Gestion › Signature & PJ, Modèles) ----------

/** Signature du CRM : texte mis en forme, mise en page, taille de l'image, activée ou non (à la place de celle de Gmail). */
export async function saveMySignature(input: { text: string; imageWidth: number; enabled: boolean; layout?: "side" | "below"; bigName?: boolean }) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi");
  await saveSignature(me.uid, {
    text: String(input.text ?? ""),
    imageWidth: Number(input.imageWidth),
    enabled: input.enabled === true,
    layout: input.layout === "below" ? "below" : "side",
    bigName: input.bigName !== false,
  });
  revalidatePath("/gestion");
}

/** Retire l'image de la signature ou un document à joindre. */
export async function removeMyMailFile(assetId: string) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi");
  await removeAsset(me.uid, String(assetId));
  revalidatePath("/gestion");
}

/** Document joint automatiquement à chaque nouveau mail (la case reste décochable dans la fenêtre d'envoi). */
export async function setMyDocumentAuto(assetId: string, auto: boolean) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi");
  await setAutoAttach(me.uid, String(assetId), auto === true);
  revalidatePath("/gestion");
}

/** Test d'objets : lance un test (2 ou 3 objets tirés au hasard) sur un modèle de mail. */
export async function startSubjectTestAction(formData: FormData) {
  await blockIfRestricted();
  const variants = [1, 2, 3].map((n) => String(formData.get(`subject${n}`) ?? ""));
  await startSubjectTest(String(formData.get("templateId") ?? ""), variants);
  revalidatePath("/gestion");
}

/** Test d'objets : arrête le test, en gardant éventuellement un objet gagnant comme objet du modèle. */
export async function stopSubjectTestAction(winnerIndex: number | null) {
  await blockIfRestricted();
  await stopSubjectTest(winnerIndex);
  refreshAll();
}

/** ★ Modèle de mail favori (propre à chacun) : proposé par défaut pour les nouveaux mails. Re-cliquer le retire. */
export async function toggleFavoriteTemplate(templateId: string) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi");
  const current = await getFavoriteTemplate(me.uid);
  if (current === templateId) {
    await setFavoriteTemplate(me.uid, null);
    refreshAll();
    return { favorite: null };
  }
  const t = await prisma.emailTemplate.findUnique({ where: { id: templateId }, select: { id: true, channel: true } });
  if (!t || t.channel !== "EMAIL") throw new Error("Seul un modèle de mail peut être favori");
  await setFavoriteTemplate(me.uid, t.id);
  refreshAll();
  return { favorite: t.id };
}

/**
 * « Ma journée » (Gestion) : heures de prospection par jour (8 h au plus), mix des canaux, plage de travail, préparation automatique.
 * La journée d'aujourd'hui est recalculée tout de suite (plafond, reports, nouveaux prospects) ; renvoie le texte de confirmation.
 */
export async function saveDayCapacity(formData: FormData): Promise<{ text: string; hours: number; mix: Record<Channel, number> }> {
  const user = await currentUser();
  if (!user) throw new Error("Connecte-toi");
  if (user.role === "RESTRICTED") throw new Error("Action non autorisée pour ce compte");
  const askedHours = Number(String(formData.get("hours") ?? "").replace(",", "."));
  const askedEnd = String(formData.get("dayEnd") ?? "");
  const cap = await saveCapacity(user.uid, {
    hours: askedHours,
    mix: { CALL: formData.get("mixCALL"), EMAIL: formData.get("mixEMAIL"), LINKEDIN: formData.get("mixLINKEDIN") },
    auto: formData.get("auto") === "on",
    dayStart: String(formData.get("dayStart") ?? ""),
    dayEnd: askedEnd,
  });
  const notes = [
    askedHours > MAX_PROSPECT_HOURS ? `limité à ${MAX_PROSPECT_HOURS} h par jour` : null,
    askedEnd > LATEST_END ? `fin de journée ramenée à ${LATEST_END}` : null,
  ].filter(Boolean);
  const parts = [
    `✓ Enregistré : ${String(cap.hours).replace(".", ",")} h de prospection par jour au plus (${cap.mix.CALL} % appels, ${cap.mix.EMAIL} % mails, ${cap.mix.LINKEDIN} % LinkedIn), de ${cap.dayStart} à ${cap.dayEnd}${notes.length ? ` — ${notes.join(", ")}` : ""}.`,
  ];
  // Journée d'aujourd'hui recalculée avec les nouveaux réglages.
  await prisma.dayPlan.deleteMany({ where: { userId: user.uid, day: format(new Date(), "yyyy-MM-dd") } });
  await ensureDayPlan(user);
  const plan = await readDayPlan(user.uid);
  if (plan && !plan.pending) {
    const added = plan.added.CALL + plan.added.EMAIL + plan.added.LINKEDIN;
    parts.push(
      `Aujourd'hui recalculé : ${formatDuration(plan.minutes ?? 0)} de prospection${plan.moved ? `, ${plan.moved} tâche(s) en trop reportée(s) aux jours suivants` : ""}${added ? `, ${added} nouveau(x) prospect(s) ajouté(s)` : ""}.`
    );
  }
  await settle();
  return { text: parts.join(" "), hours: cap.hours, mix: cap.mix };
}

/** Remplit la file du cockpit avec les meilleurs prospects (pertinence Parcel puis score) pour le canal choisi. */
export async function fillProspectQueue(channel: string, count: number, filters: { cms?: string; rel?: string; tier?: string } = {}) {
  const user = await currentUser();
  if (!user) throw new Error("Connecte-toi pour remplir ta file");
  if (!hasQueue(user)) throw new Error("Action non autorisée pour ce compte");
  if (channel !== "CALL" && channel !== "EMAIL" && channel !== "LINKEDIN") throw new Error("Canal invalide");
  const date = new Date();
  date.setHours(9, 0, 0, 0);
  // Plateforme, pertinence et Tier choisis dans la session : seuls ces prospects sont mis en file.
  const added = await enqueueCandidates(channel, user.uid, Math.max(1, Math.min(100, Math.floor(count))), date, cockpitCompanyWhere(parseCockpitFilters(filters)));
  refreshAll();
  return { added };
}

/** Génère automatiquement la file de prospection du jour, sans dépasser un quota quotidien. */
export async function generateDailyQueue(formData: FormData) {
  const user = await currentUser();
  if (!user) throw new Error("Connecte-toi pour générer ta journée");
  if (!hasQueue(user)) throw new Error("Action non autorisée pour ce compte");

  const emailCount = Math.max(0, Math.min(200, Math.floor(Number(formData.get("emailCount") ?? 20))));
  const linkedinCount = Math.max(0, Math.min(200, Math.floor(Number(formData.get("linkedinCount") ?? 20))));
  const callCount = Math.max(0, Math.min(200, Math.floor(Number(formData.get("callCount") ?? 15))));
  const dateStr = String(formData.get("date") ?? "");
  const today = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? new Date(`${dateStr}T09:00`) : new Date();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) today.setHours(9, 0, 0, 0);

  const emailAdded = await enqueueCandidates("EMAIL", user.uid, emailCount, today);
  const linkedinAdded = await enqueueCandidates("LINKEDIN", user.uid, linkedinCount, today);
  const callAdded = await enqueueCandidates("CALL", user.uid, callCount, today);

  refreshAll();
  const dayParam = dateStr || format(new Date(), "yyyy-MM-dd");
  redirect(`/today?date=${dayParam}&generated=1&emailAdded=${emailAdded}&linkedinAdded=${linkedinAdded}&callAdded=${callAdded}`);
}

export async function disconnectGoogle(purpose: "CALENDAR" | "MAIL") {
  const user = await currentUser();
  if (!user) return;
  await disconnectGoogleAccount(user.uid, purpose);
  refreshAll();
}

// ---------- Import Excel / CSV ----------

const IMPORT_BATCH = 500;

/**
 * Import d'entreprises depuis un fichier Excel ou CSV. Écrit par lots (un gros fichier tient dans le temps d'exécution) et renvoie
 * toute erreur dans l'adresse de la page : en production, le message d'une erreur levée n'arriverait pas jusqu'à l'écran.
 */
export type ContactImportResult =
  | { ok: false; error: string }
  | { ok: true; applied: boolean; companies: number; added: number; completed: number; known: number; unmatched: string[]; ambiguous: string[]; sample: string[] };

/**
 * Listes › Entreprises › « Ajouter des contacts aux fiches » : sans `apply`, l'aperçu (rien n'est écrit) ; avec, les contacts sont ajoutés
 * ou complétés, et chaque fiche touchée le note dans son historique.
 */
export async function importContactsFile(formData: FormData): Promise<ContactImportResult> {
  const me = await requireAdmin();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choisis un fichier Excel ou CSV." };
  let rows;
  try {
    rows = contactsByCompany(await readTable(file));
  } catch (e) {
    return { ok: false, error: e instanceof Error && !/^[A-Z_]+$/.test(e.message) ? e.message : "Fichier illisible : vérifie qu'il s'agit bien d'un fichier Excel (.xlsx) ou CSV." };
  }
  const companies = await prisma.company.findMany({
    select: { id: true, name: true, contacts: { select: { id: true, name: true, email: true, email2: true, phone: true, phone2: true, role: true, linkedin: true } } },
  });
  const plan = planContactImport(rows, companies);
  const touched = new Set([...plan.creates.map((c) => c.company), ...plan.updates.map((u) => u.company)]);
  const describe = (name: string, role: string | null | undefined) => (role ? `${name} (${role})` : name);
  const result = {
    ok: true as const,
    applied: false,
    companies: touched.size,
    added: plan.creates.length,
    completed: plan.updates.length,
    known: plan.known,
    unmatched: plan.unmatched,
    ambiguous: plan.ambiguous,
    sample: [
      ...plan.creates.slice(0, 6).map((c) => `${c.company} : + ${describe(c.contact.name, c.contact.role)}`),
      ...plan.updates.slice(0, 3).map((u) => `${u.company} : ${u.name} complété (${Object.keys(u.data).map((k) => ({ role: "poste", email: "mail", email2: "2e mail", phone: "numéro", phone2: "2e numéro", linkedin: "LinkedIn" })[k]).join(", ")})`),
    ],
  };
  if (formData.get("apply") !== "1" || !touched.size) return result;

  await prisma.contact.createMany({ data: plan.creates.map((c) => ({ ...c.contact, companyId: c.companyId, isPrimary: c.primary })) });
  for (const u of plan.updates) await prisma.contact.update({ where: { id: u.id }, data: u.data });
  // Historique de chaque fiche : qui a été ajouté ou complété, depuis quel fichier.
  const notes = new Map<string, { added: string[]; completed: string[] }>();
  const idOf = new Map(companies.map((c) => [c.name, c.id]));
  for (const c of plan.creates) (notes.get(c.companyId) ?? notes.set(c.companyId, { added: [], completed: [] }).get(c.companyId)!).added.push(describe(c.contact.name, c.contact.role));
  for (const u of plan.updates) {
    const id = idOf.get(u.company)!;
    (notes.get(id) ?? notes.set(id, { added: [], completed: [] }).get(id)!).completed.push(u.name);
  }
  await prisma.interaction.createMany({
    data: [...notes].map(([companyId, n]) => ({
      companyId,
      type: "NOTE" as const,
      content: [`Contacts importés depuis « ${file.name} »`, n.added.length ? `ajoutés : ${n.added.join(", ")}` : null, n.completed.length ? `complétés : ${n.completed.join(", ")}` : null]
        .filter(Boolean)
        .join(" — "),
      authorName: me.displayName,
      authorId: me.uid,
    })),
  });
  // Comme des contacts ajoutés dans Tri : une fiche qui a maintenant 2 emails et 1 mobile entre dans la pipeline (J0 aujourd'hui), avec ou sans Tier.
  for (const companyId of notes.keys()) await leaveTri(companyId, me.uid);
  await settle();
  return { ...result, applied: true };
}

export async function importCompaniesCsv(formData: FormData) {
  const me = await requireAdmin();
  const fail = (message: string) => redirect(`/companies?importError=${encodeURIComponent(message)}`);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) fail("Choisis un fichier Excel ou CSV.");

  let rows: Record<string, string>[] = [];
  try {
    ({ rows } = await readCompanyFile(file as File));
  } catch (e) {
    console.error("[import]", e);
    fail(e instanceof Error && !/^[A-Z_]+$/.test(e.message) ? e.message : "Fichier illisible : vérifie qu'il s'agit bien d'un fichier Excel (.xlsx) ou CSV.");
  }
  const validStatuses = new Set<string>(STATUSES);
  // Plateforme choisie à l'import (ex. une liste de boutiques PrestaShop) : appliquée à toutes les fiches du fichier.
  const pickedCms = String(formData.get("cms") ?? "");
  const cms = Object.hasOwn(companyCmsLabels, pickedCms) ? (pickedCms as CompanyCms) : null;
  // Import ciblé : les petites boutiques (niveau C : peu de visites ou tout petit catalogue) ne sont pas importées.
  const skipSmall = formData.get("skipSmall") === "on";
  const platformOf = (v: string | undefined): CompanyCms | null => {
    const t = (v ?? "").toLowerCase();
    if (!t) return null;
    if (t.includes("shopify")) return "SHOPIFY";
    if (t.includes("presta")) return "PRESTASHOP";
    if (t.includes("woo")) return "WOOCOMMERCE";
    if (t.includes("magento") || t.includes("adobe commerce")) return "MAGENTO";
    if (t.includes("bigcommerce")) return "BIGCOMMERCE";
    if (t.includes("wix")) return "WIX";
    if (t.includes("squarespace")) return "SQUARESPACE";
    return "OTHER";
  };
  let small = 0;

  const existing = await prisma.company.findMany({ select: { siren: true, website: true, name: true } });
  const sirenSet = new Set(existing.map((c) => c.siren?.replace(/\s/g, "")).filter((s): s is string => Boolean(s)));
  const domainSet = new Set(existing.map((c) => domainOf(c.website)).filter(Boolean));
  const nameSet = new Set(existing.map((c) => normalizeName(c.name)).filter((n) => n.length >= 3));

  let skipped = 0;
  const companies: (Prisma.CompanyCreateManyInput & { id: string; status: PipelineStatus })[] = [];
  const contacts: Prisma.ContactCreateManyInput[] = [];

  const sectorExtras = await getSectorExtras();
  for (const row of rows) {
    const name = row.name?.trim();
    if (!name) continue;

    const siren = row.siren?.trim().replace(/\s/g, "") || null;
    const website = row.website?.trim() || null;
    const domain = domainOf(website);
    const normName = normalizeName(name);
    const isDuplicate =
      (siren && sirenSet.has(siren)) ||
      (domain && domainSet.has(domain)) ||
      (normName.length >= 3 && nameSet.has(normName));

    if (isDuplicate) {
      skipped++;
      continue;
    }
    const productCount = toNumber(row.product_count);
    const avgPrice = toNumber(row.avg_price);
    const monthlyVisits = toNumber(row.monthly_visits);
    const trafficRank = toNumber(row.traffic_rank);
    if (skipSmall && isSmallShop({ productCount, avgPrice, monthlyVisits, trafficRank })) {
      small++;
      continue;
    }

    const id = crypto.randomUUID();
    const postalCode = row.postal_code?.trim() || null;
    companies.push({
      id,
      name,
      sector: standardizeSector(row.sector, sectorExtras),
      website,
      cms: cms ?? platformOf(row.platform),
      productCount: productCount != null ? Math.round(productCount) : null,
      avgPrice,
      monthlyVisits: monthlyVisits != null ? Math.round(monthlyVisits) : null,
      trafficRank: trafficRank != null ? Math.round(trafficRank) : null,
      size: row.size?.trim() || null,
      city: row.city?.trim() || null,
      legalName: row.legal_name?.trim() || null,
      siren: row.siren?.trim() || null,
      naf: row.naf?.trim() || null,
      revenue: toNumber(row.revenue),
      revenueYear: row.revenue_year?.trim() || null,
      address: row.address?.trim() || null,
      postalCode,
      department: postalCode ? (/^9[78]/.test(postalCode) ? postalCode.slice(0, 3) : postalCode.slice(0, 2)) : null,
      linkedin: row.linkedin?.trim() || null,
      instagram: row.instagram?.trim() || null,
      facebook: row.facebook?.trim() || null,
      score: toNumber(row.score),
      notes: row.notes?.trim() || null,
      status: validStatuses.has(row.status) ? (row.status as PipelineStatus) : "TO_CONTACT",
      source: leadSourceOrder.includes(row.source?.trim().toUpperCase() as LeadSource) ? (row.source.trim().toUpperCase() as LeadSource) : "IMPORT",
      tags: Array.from(new Set((row.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean))),
    });

    // Un email ou un téléphone sans nom donne un contact « Contact », comme ailleurs dans le CRM.
    if (row.contact_name?.trim() || row.contact_email?.trim() || row.contact_phone?.trim()) {
      contacts.push({
        companyId: id,
        name: row.contact_name?.trim() || "Contact",
        email: row.contact_email?.trim() || null,
        phone: row.contact_phone?.trim() || null,
        role: row.contact_role?.trim() || null,
        isPrimary: true,
      });
    }

    if (siren) sirenSet.add(siren);
    if (domain) domainSet.add(domain);
    if (normName.length >= 3) nameSet.add(normName);
  }

  for (let i = 0; i < companies.length; i += IMPORT_BATCH) {
    const part = companies.slice(i, i + IMPORT_BATCH);
    await prisma.company.createMany({ data: part });
    await prisma.statusChange.createMany({ data: part.map((c) => ({ companyId: c.id, status: c.status, userId: me.uid })) });
    // Les créations en lot ne passent pas par le journal automatique : une ligne par fiche.
    await logActivity(part.map((c) => ({ kind: "company" as const, action: "create" as const, companyId: c.id, summary: "Fiche créée (import de fichier)" })));
  }
  for (let i = 0; i < contacts.length; i += IMPORT_BATCH) {
    await prisma.contact.createMany({ data: contacts.slice(i, i + IMPORT_BATCH) });
  }
  if (companies.length && (await prisma.rule.count({ where: { enabled: true, trigger: "COMPANY_CREATED" } }))) {
    for (const c of companies) fireRules({ trigger: "COMPANY_CREATED", companyId: c.id, actorId: me.uid });
  }

  await settle();
  redirect(`/companies?imported=${companies.length}&skipped=${skipped}${small ? `&small=${small}` : ""}`);
}

// ---------- Objectifs ----------

export async function createGoal(formData: FormData) {
  await requireAdmin();
  const period = String(formData.get("period")) as GoalPeriod;
  const metric = String(formData.get("metric") ?? "");
  const target = Math.floor(Number(formData.get("target")));
  const volet = parseVolet(formData.get("volet"));
  if (!["WEEK", "MONTH"].includes(period) || !metric || !(target > 0)) {
    throw new Error("Objectif invalide");
  }
  await prisma.goal.create({ data: { period, metric, target, volet } });
  refreshAll();
}

export async function deleteGoal(goalId: string) {
  await requireAdmin();
  await prisma.goal.delete({ where: { id: goalId } });
  refreshAll();
}

// ---------- Gestion : répartition des utilisateurs ----------

export async function updateUserVolet(userId: string, formData: FormData) {
  await requireAdmin();
  const raw = String(formData.get("volet") ?? "");
  const volet = (VOLETS as string[]).includes(raw) ? (raw as Volet) : null;
  await prisma.user.update({ where: { id: userId }, data: { volet } });
  refreshAll();
}

export async function updateUserEmail(userId: string, formData: FormData) {
  await requireAdmin();
  const email = emptyToNull(formData.get("email"));
  await prisma.user.update({ where: { id: userId }, data: { email } });
  refreshAll();
}

const slugifyName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

export async function createUser(formData: FormData) {
  await requireAdmin();
  const displayName = String(formData.get("displayName") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const roleRaw = String(formData.get("role") ?? "ADMIN");
  const role = roleRaw === "RESTRICTED" ? "RESTRICTED" : "ADMIN";
  const voletRaw = String(formData.get("volet") ?? "");
  const volet = (VOLETS as string[]).includes(voletRaw) ? (voletRaw as Volet) : null;
  const email = emptyToNull(formData.get("email"));
  if (!displayName || password.length < 4) {
    throw new Error("Prénom et mot de passe (4 caractères min.) sont obligatoires");
  }
  const name = slugifyName(displayName);
  if (!name) throw new Error("Prénom invalide");
  const existing = await prisma.user.findUnique({ where: { name } });
  if (existing) throw new Error("Ce prénom est déjà utilisé");

  await prisma.user.create({
    data: { name, displayName, passwordHash: hashPassword(password), role, volet, email },
  });
  refreshAll();
}

// ---------- Variables personnelles des modèles ----------

export async function saveMyVar(formData: FormData) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const name = String(formData.get("name") ?? "").replace(/[[\]]/g, "").trim().slice(0, 40);
  const value = String(formData.get("value") ?? "").trim();
  if (!name || !value) throw new Error("Nom et valeur obligatoires");
  const vars = await getMyVars(me.uid);
  vars[name] = value;
  await setMyVars(me.uid, vars);
  refreshAll();
}

export async function deleteMyVar(name: string) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const vars = await getMyVars(me.uid);
  delete vars[name];
  await setMyVars(me.uid, vars);
  refreshAll();
}

// ---------- Tâches assignées (profils restreints, ex. Management Alexis) ----------

export async function createAssignedTask(formData: FormData) {
  await requireAdmin();
  const title = String(formData.get("title") ?? "").trim();
  const ownerId = String(formData.get("ownerId") ?? "");
  const volet = parseVolet(formData.get("volet"));
  if (!title || !ownerId) throw new Error("Titre et responsable sont obligatoires");

  const task = await prisma.assignedTask.create({
    data: { title, description: emptyToNull(formData.get("description")), volet, ownerId },
  });
  // Date renseignée : la tâche entre aussi directement dans le calendrier de son responsable.
  const dateStr = String(formData.get("date") ?? "");
  if (dateStr) await putAssignedTaskInCalendar(task, combineDateTime(dateStr, String(formData.get("time") ?? "") || "09:00"));
  await settle();
}

/** Crée (ou déplace) l'entrée du calendrier d'une tâche de Management : une seule par tâche, chez son responsable, synchronisée avec Google Agenda s'il est connecté. */
async function putAssignedTaskInCalendar(task: { id: string; title: string; description: string | null; volet: Volet; ownerId: string }, date: Date) {
  if (Number.isNaN(date.getTime())) throw new Error("Date invalide");
  const data = { date, title: task.title, notes: task.description, volet: task.volet, ownerId: task.ownerId };
  const existing = await prisma.calendarEntry.findFirst({ where: { assignedTaskId: task.id, status: "PLANNED" } });
  const entry = existing
    ? await prisma.calendarEntry.update({ where: { id: existing.id }, data })
    : await prisma.calendarEntry.create({ data: { ...data, type: "OTHER", assignedTaskId: task.id } });
  await pushEntry(entry.id);
}

/** Ajoute une tâche de Management au calendrier de son responsable (ou change sa date). */
export async function scheduleAssignedTask(taskId: string, formData: FormData) {
  await requireAdmin();
  const task = await prisma.assignedTask.findUnique({ where: { id: taskId } });
  if (!task) throw new Error("Tâche introuvable");
  const dateStr = String(formData.get("date") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) throw new Error("La date est obligatoire");
  await putAssignedTaskInCalendar(task, combineDateTime(dateStr, String(formData.get("time") ?? "") || "09:00"));
  await settle();
}

/** Retire une tâche de Management du calendrier (la tâche elle-même reste dans le Management). */
export async function unscheduleAssignedTask(taskId: string) {
  await requireAdmin();
  const entries = await prisma.calendarEntry.findMany({ where: { assignedTaskId: taskId } });
  for (const e of entries) if (e.googleEventId) await removeEvent(e.ownerId, e.googleEventId);
  await prisma.calendarEntry.deleteMany({ where: { assignedTaskId: taskId } });
  await settle();
}

export async function completeAssignedTask(taskId: string) {
  const me = await currentUser();
  const task = await prisma.assignedTask.findUnique({ where: { id: taskId } });
  if (!task) return;
  if (!me || (me.role !== "ADMIN" && me.uid !== task.ownerId)) throw new Error("Action non autorisée");
  await prisma.assignedTask.update({ where: { id: taskId }, data: { done: true } });
  // Sa date dans le calendrier passe en « Fait » elle aussi.
  await prisma.calendarEntry.updateMany({ where: { assignedTaskId: taskId, status: "PLANNED" }, data: { status: "DONE", completedAt: new Date() } });
  refreshAll();
}

export async function deleteAssignedTask(taskId: string) {
  await requireAdmin();
  // Ses dates dans le calendrier disparaissent avec elle (et les événements Google Agenda aussi).
  const entries = await prisma.calendarEntry.findMany({ where: { assignedTaskId: taskId, googleEventId: { not: null } } });
  for (const e of entries) await removeEvent(e.ownerId, e.googleEventId);
  await prisma.assignedTask.delete({ where: { id: taskId } });
  refreshAll();
}

// ---------- Produits (avancées produit Parcel) ----------

export async function createProductObjective(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Le nom est obligatoire");
  await prisma.productObjective.create({
    data: {
      name,
      description: emptyToNull(formData.get("description")),
      volet: parseVolet(formData.get("volet")),
      priority: parsePriority(formData.get("priority")),
      dueDate: parseDueDate(formData.get("dueDate")),
    },
  });
  refreshAll();
}

export async function toggleProductObjectiveDone(objectiveId: string, done: boolean) {
  await prisma.productObjective.update({ where: { id: objectiveId }, data: { done } });
  refreshAll();
}

export async function deleteProductObjective(objectiveId: string) {
  await prisma.productObjective.delete({ where: { id: objectiveId } });
  refreshAll();
}

// ---------- Suggestions d'amélioration du CRM ----------

export async function createCrmSuggestion(formData: FormData) {
  const content = String(formData.get("content") ?? "").trim();
  if (!content) return;
  const me = await currentUser();
  await prisma.crmSuggestion.create({ data: { content, authorName: me?.displayName ?? null } });
  refreshAll();
}

export async function deleteCrmSuggestion(suggestionId: string) {
  await requireAdmin();
  await prisma.crmSuggestion.delete({ where: { id: suggestionId } });
  refreshAll();
}

export async function updateProductTaskStatus(taskId: string, status: ProductTaskStatus) {
  if (!PRODUCT_TASK_STATUSES.includes(status)) throw new Error("Statut invalide");
  await prisma.productTask.update({ where: { id: taskId }, data: { status } });
  refreshAll();
}

export async function updateProductTask(taskId: string, formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  if (!title) throw new Error("Le titre est obligatoire");
  const assigneeIds = formData.getAll("assigneeIds").map(String).filter(Boolean);
  await prisma.productTask.update({
    where: { id: taskId },
    data: {
      title,
      description: emptyToNull(formData.get("description")),
      priority: parsePriority(formData.get("priority")),
      category: parseCategory(formData.get("category")),
      dueDate: parseDueDate(formData.get("dueDate")),
      status: PRODUCT_TASK_STATUSES.includes(formData.get("status") as ProductTaskStatus)
        ? (formData.get("status") as ProductTaskStatus)
        : undefined,
      assignees: { set: assigneeIds.map((id) => ({ id })) },
    },
  });
  refreshAll();
}

export async function deleteProductTask(taskId: string) {
  await prisma.productTask.delete({ where: { id: taskId } });
  refreshAll();
}

export async function addProductTaskChecklistItem(taskId: string, formData: FormData) {
  const text = String(formData.get("text") ?? "").trim();
  if (!text) return;
  const count = await prisma.productTaskChecklistItem.count({ where: { productTaskId: taskId } });
  await prisma.productTaskChecklistItem.create({ data: { productTaskId: taskId, text, order: count } });
  refreshAll();
}

export async function toggleProductTaskChecklistItem(itemId: string, done: boolean) {
  await prisma.productTaskChecklistItem.update({ where: { id: itemId }, data: { done } });
  refreshAll();
}

export async function deleteProductTaskChecklistItem(itemId: string) {
  await prisma.productTaskChecklistItem.delete({ where: { id: itemId } });
  refreshAll();
}

export async function uploadProductTaskAttachment(taskId: string, formData: FormData) {
  if (!isStorageConfigured()) throw new Error("Le stockage de fichiers n'est pas configuré (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY manquants).");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("Choisis un fichier");

  const { url, path } = await uploadProductTaskFile(taskId, file);
  await prisma.productTaskAttachment.create({
    data: { productTaskId: taskId, url, path, name: file.name, contentType: file.type || null },
  });
  refreshAll();
}

/** Colle un lien ou un extrait de code/texte en pièce jointe, sans passer par le stockage de fichiers. */
export async function addProductTaskLink(taskId: string, formData: FormData) {
  const content = String(formData.get("content") ?? "").trim();
  if (!content) return;
  const isUrl = /^https?:\/\//i.test(content);
  const name = isUrl
    ? content.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)
    : `${content.slice(0, 40)}${content.length > 40 ? "…" : ""}`;
  await prisma.productTaskAttachment.create({
    data: { productTaskId: taskId, content, name, contentType: isUrl ? "text/link" : "text/plain" },
  });
  refreshAll();
}

export async function deleteProductTaskAttachment(attachmentId: string) {
  const attachment = await prisma.productTaskAttachment.findUnique({ where: { id: attachmentId } });
  if (!attachment) return;
  await prisma.productTaskAttachment.delete({ where: { id: attachmentId } });
  if (attachment.path) await deleteProductTaskFile(attachment.path);
  refreshAll();
}

// ---------- Admin (CRM / Docs / Compta & Finance) ----------

export async function createAdminTask(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  if (!title) throw new Error("Le titre est obligatoire");
  const categoryRaw = String(formData.get("category") ?? "CRM");
  const category = (ADMIN_TASK_CATEGORIES as string[]).includes(categoryRaw)
    ? (categoryRaw as AdminTaskCategory)
    : "CRM";

  await prisma.adminTask.create({
    data: {
      category,
      title,
      description: emptyToNull(formData.get("description")),
      link: emptyToNull(formData.get("link")),
      ownerId: emptyToNull(formData.get("ownerId")),
    },
  });
  refreshAll();
}

export async function updateAdminTaskStatus(taskId: string, status: AdminTaskStatus) {
  if (!ADMIN_TASK_STATUSES.includes(status)) throw new Error("Statut invalide");
  await prisma.adminTask.update({ where: { id: taskId }, data: { status } });
  refreshAll();
}

export async function updateAdminTask(taskId: string, formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  if (!title) throw new Error("Le titre est obligatoire");
  await prisma.adminTask.update({
    where: { id: taskId },
    data: {
      title,
      description: emptyToNull(formData.get("description")),
      link: emptyToNull(formData.get("link")),
      ownerId: emptyToNull(formData.get("ownerId")),
      priority: parsePriority(formData.get("priority")),
    },
  });
  refreshAll();
}

export async function deleteAdminTask(taskId: string) {
  await prisma.adminTask.delete({ where: { id: taskId } });
  refreshAll();
}

export async function updatePnlUrl(formData: FormData) {
  const url = String(formData.get("pnlUrl") ?? "").trim();
  await prisma.setting.upsert({
    where: { key: "pnl_url" },
    update: { value: url },
    create: { key: "pnl_url", value: url },
  });
  refreshAll();
}

// ---------- Actions groupées ----------

function chunk<T>(arr: T[], n = 500): T[][] {
  return Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
}

async function resolveTarget(target: BulkTarget): Promise<string[]> {
  if ("ids" in target) return target.ids.slice(0, 10000);
  const rows = await prisma.company.findMany({
    where: buildWhere(pickFilters(new URLSearchParams(target.filter))),
    select: { id: true },
    take: 10000,
  });
  return rows.map((r) => r.id);
}

/**
 * Pages web à ouvrir pour des entreprises choisies (sélection sur une page, ou tous les résultats d'un filtre) :
 * leur site web, ou leur page LinkedIn (la recherche LinkedIn quand aucune page n'est enregistrée). Les plus pertinentes d'abord.
 */
export async function companyLinks(target: BulkTarget, kind: string): Promise<{ links: OpenLink[]; missing: number; total: number }> {
  if (!(await currentUser())) throw new Error("Non connecté");
  if (kind !== "website" && kind !== "linkedin") throw new Error("Type de lien invalide");
  const ids = await resolveTarget(target);
  const rows = await prisma.company.findMany({
    where: { id: { in: ids.slice(0, 2000) } },
    select: { id: true, name: true, website: true, linkedin: true, relevance: true },
  });
  const rank = (r: string | null) => {
    const i = COMPANY_RELEVANCES.indexOf(r as CompanyRelevance);
    return i === -1 ? COMPANY_RELEVANCES.length : i;
  };
  rows.sort((a, b) => rank(a.relevance) - rank(b.relevance) || a.name.localeCompare(b.name, "fr"));
  const { links, missing } = buildLinks(rows, kind);
  return { links: links.slice(0, 300), missing, total: rows.length };
}

/** Entreprises traitées au maximum dans une session (au-delà, la file du cockpit devient ingérable). */
const SESSION_MAX = 200;

export type StartSessionResult =
  | { ok: true; sessionId: string; channel: Channel; count: number; created: number; pulled: number; skipped: number; overflow: number }
  | { ok: false; error: string };

/**
 * Lance une session de prospection (mails, LinkedIn, WhatsApp ou cold call) avec des entreprises choisies dans la liste, sans jamais
 * casser leur cycle (J, J+2…) : une étape due aujourd'hui est reprise ; une étape prévue plus tard attend son jour (elle n'est jamais
 * avancée) ; une entreprise jamais prospectée démarre son schéma (J0 aujourd'hui). Puis le cockpit s'ouvre sur ce lot seulement.
 * Les entreprises sans email (mails), sans numéro (appels), sans portable ou hors niveau A (WhatsApp), et les clients, sont écartés avec la raison.
 */
export async function startProspectSession(target: BulkTarget, channelRaw: string, opts: { claim?: boolean } = {}): Promise<StartSessionResult> {
  const user = await currentUser();
  if (!user) return { ok: false, error: "Non connecté" };
  // Profil restreint (Sales) : seulement depuis les Listes (`claim`), sur ses entreprises et celles sans responsable.
  if (user.role === "RESTRICTED" && (!opts.claim || !("ids" in target))) return { ok: false, error: "Action non autorisée pour ce compte" };
  if (user.prospects === false) return { ok: false, error: "Ce compte ne prospecte pas" };
  if (!isChannel(channelRaw)) return { ok: false, error: "Canal invalide" };
  const channel: Channel = channelRaw;

  let ids = await resolveTarget(target);
  if (user.role === "RESTRICTED") {
    ids = (await prisma.company.findMany({ where: { id: { in: ids }, OR: [{ assignedToId: user.uid }, { assignedToId: null }] }, select: { id: true } })).map((c) => c.id);
  }
  if (!ids.length) return { ok: false, error: "Aucune entreprise sélectionnée" };
  const companies = await prisma.company.findMany({
    where: { id: { in: ids } },
    include: { contacts: true },
    orderBy: [{ relevance: { sort: "asc", nulls: "last" } }, { score: { sort: "desc", nulls: "last" } }, { name: "asc" }],
  });

  const skipped: { name: string; reason: string }[] = [];
  const eligible: (typeof companies)[number][] = [];
  let overflow = 0;
  for (const c of companies) {
    if (c.relevance === "LOW") skipped.push({ name: c.name, reason: "archivée (pertinence « Peu »)" });
    else if (c.relevance === null) skipped.push({ name: c.name, reason: "pertinence non classifiée (à classer dans Tri)" });
    else if (CLIENT_STATUSES.includes(c.status)) skipped.push({ name: c.name, reason: "déjà client" });
    // Niveaux : C hors prospection, B en mails seulement, A en mail seulement vers une personne nommée.
    else if (channel === "CALL" && !pickForChannel(c.contacts, "CALL")) skipped.push({ name: c.name, reason: "aucun numéro" });
    else if (channel === "EMAIL" && !pickForChannel(cyclePool(c, c.contacts, "EMAIL"), "EMAIL"))
      skipped.push({ name: c.name, reason: tierFor(c) === "T3" ? "aucun email" : "pas d'adresse d'une personne nommée" });
    else if (channel === "WHATSAPP" && !pickForChannel(c.contacts, "WHATSAPP")) skipped.push({ name: c.name, reason: "aucun portable (06 / 07)" });
    else if (eligible.length >= SESSION_MAX) overflow++;
    else eligible.push(c);
  }
  if (!eligible.length) {
    const why = skipped.length ? ` (${skipped.length} écartée${skipped.length > 1 ? "s" : ""} : ${[...new Set(skipped.map((s) => s.reason))].join(", ")})` : "";
    return { ok: false, error: `Aucune de ces entreprises ne peut être prospectée par ce canal${why}.` };
  }

  const types = [...CHANNEL_ENTRY_TYPES[channel]];
  let eligibleIds = eligible.map((c) => c.id);
  // Lancée depuis les Listes : les entreprises sans responsable reviennent à celui qui les prospecte (deux Sales n'appellent pas la même).
  if (opts.claim) await prisma.company.updateMany({ where: { id: { in: eligibleIds }, assignedToId: null }, data: { assignedToId: user.uid } });
  const [planned, started] = await Promise.all([
    prisma.calendarEntry.findMany({ where: { companyId: { in: eligibleIds }, status: "PLANNED", type: { in: types } }, orderBy: { date: "asc" } }),
    // Déjà dans un cycle (une étape prévue ou faite, sur n'importe quel canal) : le cycle décide ; sinon le schéma démarre.
    prisma.calendarEntry.groupBy({ by: ["companyId"], where: { companyId: { in: eligibleIds }, status: { in: ["PLANNED", "DONE"] }, type: { in: PROSPECTING_TYPES } }, _count: true }),
  ]);
  const firstPlanned = new Map<string, (typeof planned)[number]>();
  for (const e of planned) if (e.companyId && !firstPlanned.has(e.companyId)) firstPlanned.set(e.companyId, e);
  const inCycle = new Set(started.map((d) => d.companyId));

  const today9 = new Date();
  today9.setHours(9, 0, 0, 0);
  const endToday = endOfDay(new Date());
  let pulled = 0;
  let created = 0;
  const waiting = new Set<string>();
  for (const c of eligible) {
    const existing = firstPlanned.get(c.id);
    if (existing) {
      // Étape prévue plus tard (J+2, J+5…) : elle attend son jour, la session ne l'avance jamais.
      if (existing.date > endToday) {
        skipped.push({ name: c.name, reason: `prochaine étape le ${dayLabel(existing.date)} (le cycle ne s'avance pas)` });
        waiting.add(c.id);
        continue;
      }
      if (existing.ownerId !== user.uid) {
        await prisma.calendarEntry.update({ where: { id: existing.id }, data: { owner: { connect: { id: user.uid } } } });
        pulled++;
      }
      continue;
    }
    if (inCycle.has(c.id)) {
      skipped.push({ name: c.name, reason: "rien de prévu sur ce canal aujourd'hui : elle suit son cycle" });
      waiting.add(c.id);
      continue;
    }
    // Jamais prospectée : le schéma démarre aujourd'hui (J0) sur chaque canal joignable.
    const stages = await startSchema(c, { companyId: c.id, ownerId: user.uid, volet: "SALES" }, today9);
    // Le mail ouvre le schéma : une séance d'appels ne prend la fiche que si un appel tombe aujourd'hui.
    if (await prisma.calendarEntry.count({ where: { companyId: c.id, status: "PLANNED", type: { in: [...CHANNEL_ENTRY_TYPES[channel]] }, date: { lte: endToday } } })) created++;
    else {
      skipped.push({ name: c.name, reason: `schéma démarré : ${stages.map(stageLabel).join(", ") || "aucun canal joignable"}` });
      waiting.add(c.id);
    }
  }
  eligibleIds = eligibleIds.filter((id) => !waiting.has(id));
  if (!eligibleIds.length) {
    await settle();
    const why = [...new Set(skipped.map((s) => s.reason.replace(/ le .*$/, "")))].slice(0, 3).join(", ");
    return { ok: false, error: `Rien à faire aujourd'hui sur ce canal pour ces entreprises (${why}).` };
  }

  const sessionId = await saveProspectSession({ userId: user.uid, channel, companyIds: eligibleIds, skipped: skipped.slice(0, 40), fromLists: !!opts.claim });
  await settle();
  return { ok: true, sessionId, channel, count: eligibleIds.length, created, pulled, skipped: skipped.length, overflow };
}

export async function bulkUpdateStatus(target: BulkTarget, status: PipelineStatus) {
  const me = await requireAdmin();
  if (!STATUSES.includes(status)) throw new Error("Statut invalide");
  const ids = await resolveTarget(target);
  let changed = 0;
  for (const part of chunk(ids)) {
    const rows = await prisma.company.findMany({
      where: { id: { in: part }, status: { not: status } },
      select: { id: true },
    });
    const todo = rows.map((r) => r.id);
    if (!todo.length) continue;
    await prisma.company.updateMany({ where: { id: { in: todo } }, data: { status } });
    if (status !== "TO_CONTACT") {
      await prisma.company.updateMany({ where: { id: { in: todo }, firstContactDate: null }, data: { firstContactDate: new Date() } });
    }
    await prisma.statusChange.createMany({ data: todo.map((companyId) => ({ companyId, status, userId: me.uid })) });
    changed += todo.length;
  }
  await settle();
  return { changed };
}

export async function bulkPlanTasks(
  target: BulkTarget,
  options: { type: CalendarEntryType; date: string; perDay: number; skipWeekends: boolean }
) {
  await blockIfRestricted();
  let ids = await resolveTarget(target);
  // Tâches de prospection : jamais pour une entreprise « non classifiée » (elle n'apparaîtrait pas dans Prospecter ; à classer d'abord dans Tri).
  let skipped = 0;
  if (["CALL", "EMAIL", "LINKEDIN", "FOLLOW_UP", "WHATSAPP"].includes(options.type)) {
    const unrated = new Set<string>();
    for (const part of chunk(ids)) {
      const rows = await prisma.company.findMany({ where: { id: { in: part }, relevance: null, status: { notIn: FOLLOW_STATUSES } }, select: { id: true } });
      for (const r of rows) unrated.add(r.id);
    }
    skipped = unrated.size;
    if (skipped) ids = ids.filter((id) => !unrated.has(id));
  }
  // Une entreprise qui a déjà une étape de prospection prévue suit son cycle (J, J+2…) : pas de tâche en plus, ni d'étape avancée.
  let inCycle = 0;
  if (PROSPECTING_TYPES.includes(options.type)) {
    const busy = new Set<string>();
    for (const part of chunk(ids)) {
      const rows = await prisma.calendarEntry.findMany({ where: { companyId: { in: part }, status: "PLANNED", type: { in: PROSPECTING_TYPES } }, select: { companyId: true } });
      for (const r of rows) if (r.companyId) busy.add(r.companyId);
    }
    inCycle = busy.size;
    if (inCycle) ids = ids.filter((id) => !busy.has(id));
  }
  const perDay = Math.max(1, Math.floor(options.perDay) || 25);
  const timed = hasTime(options.type);
  const days: Date[] = [];
  const cursor = new Date(`${options.date}T00:00`);
  const dayFor = (index: number) => {
    const dayIndex = Math.floor(index / perDay);
    while (days.length <= dayIndex) {
      if (days.length) cursor.setDate(cursor.getDate() + 1);
      while (options.skipWeekends && [0, 6].includes(cursor.getDay())) cursor.setDate(cursor.getDate() + 1);
      days.push(new Date(cursor));
    }
    return days[dayIndex];
  };

  const data = ids.map((companyId, index) => {
    const date = new Date(dayFor(index));
    const slot = index % perDay;
    if (timed) date.setHours(9, slot * 30, 0, 0);
    else date.setHours(9, Math.floor(slot / 60), slot % 60, 0);
    return { companyId, date, type: options.type };
  });
  for (const part of chunk(data)) await prisma.calendarEntry.createMany({ data: part });
  await settle();
  return { created: data.length, days: days.length, skipped, inCycle };
}

export async function bulkDelete(target: BulkTarget) {
  const me = await requireAdmin();
  const ids = await resolveTarget(target);
  for (const part of chunk(ids)) await trashCompanies(part, me.uid);
  refreshAll();
  return { deleted: ids.length };
}

/**
 * Supprime les fiches de pertinence « Peu » (tableau de bord), par lots : elles vont à la corbeille (récupérables 30 jours), avec leurs contacts, leur historique et leurs tâches.
 * Les « Peu » en suivi client (démo planifiée et après) ne sont jamais touchées. À rappeler tant qu'il en reste (`remaining`) : chaque appel reste court.
 */
export async function deleteLowBatch(): Promise<{ deleted: number; remaining: number }> {
  const me = await requireAdmin();
  const where: Prisma.CompanyWhereInput = { relevance: "LOW", status: { notIn: FOLLOW_STATUSES } };
  const rows = await prisma.company.findMany({ where, select: { id: true }, orderBy: { updatedAt: "asc" }, take: 40 });
  const trashed = rows.length ? await trashCompanies(rows.map((r) => r.id), me.uid) : [];
  const remaining = await prisma.company.count({ where });
  if (remaining === 0 || trashed.length === 0) refreshAll();
  return { deleted: trashed.length, remaining };
}

/**
 * Nettoyage des boutiques PrestaShop (page Entreprises › Nettoyage) : met à la corbeille, par lots, les fiches que la règle désigne.
 * La règle est recalculée ici à chaque lot (jamais de liste envoyée par le navigateur) ; `after` est le curseur du lot précédent.
 */
export async function cleanupBatch(rule: string, after: string | null): Promise<{ deleted: number; next: string | null }> {
  const me = await requireAdmin();
  if (!isCleanupRule(rule)) throw new Error("Règle invalide");
  const LOT = 60;
  const rows = await prisma.company.findMany({
    where: { AND: [cleanupWhere(rule), after ? { id: { gt: after } } : {}] },
    select: CLEANUP_SELECT,
    orderBy: { id: "asc" },
    take: LOT,
  });
  const ids = rows.filter((r) => !cleanupKeep(rule, r)).map((r) => r.id);
  const trashed = ids.length ? await trashCompanies(ids, me.uid) : [];
  const next = rows.length === LOT ? rows[rows.length - 1].id : null;
  if (!next) refreshAll();
  return { deleted: trashed.length, next };
}

/** P&L : tarif mensuel d'un client (€, vide = pas fixé) et premier mois payé (« 2026-11 », vide = dès le début du P&L). Réservé aux administrateurs. */
export async function setCompanyBilling(companyId: string, input: { monthlyPrice?: number | null; billingStart?: string | null }) {
  await requireAdmin();
  const data: Prisma.CompanyUpdateInput = {};
  if ("monthlyPrice" in input) {
    const v = input.monthlyPrice;
    if (v != null && (!Number.isFinite(v) || v < 0 || v > 10_000_000)) throw new Error("Tarif invalide");
    data.monthlyPrice = v == null ? null : Math.round(v * 100) / 100;
  }
  if ("billingStart" in input) {
    const m = input.billingStart;
    if (m != null && (!isMonthKey(m) || m < PNL_START)) throw new Error("Mois invalide");
    data.billingStart = m ?? null;
  }
  await prisma.company.update({ where: { id: companyId }, data });
  return { ok: true };
}

export async function bulkAssignOwner(target: BulkTarget, userId: string | null) {
  await requireAdmin();
  const ids = await resolveTarget(target);
  for (const part of chunk(ids)) {
    await prisma.company.updateMany({ where: { id: { in: part } }, data: { assignedToId: userId } });
  }
  refreshAll();
  return { changed: ids.length };
}

/** Plateforme e-commerce (CMS) de toutes les fiches choisies ; null l'efface. */
export async function bulkSetCms(target: BulkTarget, cms: CompanyCms | null) {
  await requireAdmin();
  if (cms && !Object.hasOwn(companyCmsLabels, cms)) throw new Error("Plateforme invalide");
  const ids = await resolveTarget(target);
  for (const part of chunk(ids)) await prisma.company.updateMany({ where: { id: { in: part } }, data: { cms } });
  refreshAll();
  return { changed: ids.length };
}

export async function setCompanyAssignee(companyId: string, userId: string | null) {
  await prisma.company.update({ where: { id: companyId }, data: { assignedToId: userId } });
  refreshAll();
}

/** Répartit au hasard, le plus équitablement possible, les fiches "À contacter" entre tous les comptes qui prospectent. */
export async function splitToContact(formData: FormData) {
  await requireAdmin();
  const resetAll = formData.get("resetAll") === "on";
  const status = String(formData.get("status") ?? "TO_CONTACT");
  if (!isFilterStatus(status) || status === ARCHIVED) throw new Error("Statut invalide");

  const users = await prisma.user.findMany({ where: { prospects: true }, orderBy: { createdAt: "asc" } });
  if (users.length < 2) throw new Error("Il faut au moins deux comptes qui prospectent pour répartir");

  const companies = await prisma.company.findMany({
    where: { AND: [statusWhere(status)], ...(resetAll ? {} : { assignedToId: null }) },
    select: { id: true },
  });

  const ids = companies.map((c) => c.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }

  const groups = new Map<string, string[]>();
  ids.forEach((id, i) => {
    const uid = users[i % users.length].id;
    groups.set(uid, [...(groups.get(uid) ?? []), id]);
  });

  for (const [uid, group] of groups) {
    for (const part of chunk(group)) {
      await prisma.company.updateMany({ where: { id: { in: part } }, data: { assignedToId: uid } });
    }
  }

  await settle();
}

// ---------- Vues enregistrées ----------

export async function saveView(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const query = String(formData.get("query") ?? "").trim();
  if (!name) throw new Error("Donne un nom à la vue");
  await prisma.savedView.create({ data: { name, query } });
  refreshAll();
}

export async function deleteView(viewId: string) {
  await prisma.savedView.delete({ where: { id: viewId } });
  refreshAll();
}

// ---------- Doublons ----------

export async function mergeCompanies(formData: FormData) {
  await requireAdmin();
  const keeperId = String(formData.get("keeper") ?? "");
  const ids = formData.getAll("ids").map(String);
  const otherIds = ids.filter((id) => id !== keeperId);
  if (!keeperId || !otherIds.length) throw new Error("Choisis la fiche à conserver");
  await mergeInto(keeperId, otherIds);
  await settle();
}

/** Doublons : fusionner d'un coup ceux dont on est sûr (deux critères concordants). */
export async function autoMergeDuplicates() {
  const me = await requireAdmin();
  const r = await autoMergeAll(me.displayName);
  await settle();
  return r;
}

/** Doublons : fusion automatique quotidienne activée ou non. */
export async function setAutoMerge(on: boolean) {
  await requireAdmin();
  if (on) await prisma.setting.deleteMany({ where: { key: "autoMerge:enabled" } });
  else await prisma.setting.upsert({ where: { key: "autoMerge:enabled" }, create: { key: "autoMerge:enabled", value: "off" }, update: { value: "off" } });
  await settle();
}

// ---------- Messagerie entre collaborateurs ----------

/** Fiche citée dans un message : construite ici (jamais reprise telle quelle du navigateur), pour un lien toujours interne et à jour. */
async function buildMessageRef(input: { kind?: string; id?: string } | null | undefined): Promise<MessageRef | null> {
  if (!input?.id) return null;
  if (input.kind === "company") {
    const c = await prisma.company.findUnique({ where: { id: input.id }, select: { id: true, name: true, city: true, status: true } });
    if (!c) throw new Error("Entreprise introuvable");
    return { kind: "company", id: c.id, label: c.name, href: `/companies/${c.id}`, detail: [c.city, statusName(c.status)].filter(Boolean).join(" · ") || null };
  }
  if (input.kind === "entry") {
    const e = await prisma.calendarEntry.findUnique({ where: { id: input.id }, include: { company: { select: { name: true } }, contact: { select: { name: true } } } });
    if (!e) throw new Error("Tâche introuvable");
    const label = `${calendarEntryTypeLabels[e.type]} · ${e.company?.name ?? e.title ?? ""}`.trim();
    const when = format(e.date, hasTime(e.type) || isFixedTime(e) ? "EEE d MMM 'à' HH:mm" : "EEE d MMM", { locale: fr });
    return { kind: "entry", id: e.id, label, href: `/calendar?view=day&date=${format(e.date, "yyyy-MM-dd")}&focus=${e.id}`, detail: [when, e.contact?.name].filter(Boolean).join(" · ") };
  }
  return null;
}

export async function postMessage(conv: string, text: string, ref?: { kind?: string; id?: string } | null) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  return sendMessage(me.uid, conv, String(text ?? ""), await buildMessageRef(ref));
}

/** Partager une fiche avec l'équipe ou un collègue (bouton « Partager »), avec un mot facultatif. */
export async function shareWithColleague(to: string, text: string, ref: { kind?: string; id?: string }) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  const conv = to === TEAM ? TEAM : dmConv(me.uid, to);
  const msg = await sendMessage(me.uid, conv, String(text ?? ""), await buildMessageRef(ref));
  return { conv: msg.conv };
}

export async function removeMessage(key: string) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  await deleteMessage(me.uid, String(key));
}

export async function readConversation(conv: string) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  await markRead(me.uid, String(conv));
}

/** Suivi des ouvertures de mes mails : activé par défaut, désactivable dans Gestion › Ma journée. */
export async function setMyMailTracking(on: boolean) {
  const me = await currentUser();
  if (!me) throw new Error("Non connecté");
  await setTrackingEnabled(me.uid, on);
  await settle();
}

// ---------- Extension LinkedIn : changement de poste ----------

/**
 * Un contact du CRM a changé d'entreprise (vu sur son profil LinkedIn) : il est ajouté à sa nouvelle entreprise (trouvée ou créée non classée),
 * son ancienne fiche le garde pour l'historique mais arrête de le prospecter (tâches annulées, le contact suivant prend le relais),
 * et une note de chaque côté raconte le changement. Appelé par l'extension (clé personnelle) ou depuis le CRM (session).
 */
export async function applyLinkedinJobChange(input: {
  contactId: string;
  role?: string | null;
  companyId?: string | null;
  newCompany?: { name?: string | null; linkedin?: string | null } | null;
}): Promise<{ ok: true; companyId: string; created: boolean; newContactId: string }> {
  const user = (await extensionUserFromHeaders()) ?? (await currentUser().then((u) => (u ? { id: u.uid, displayName: u.displayName, role: u.role } : null)));
  if (!user) throw new Error("Non connecté");
  const old = await prisma.contact.findUnique({ where: { id: String(input.contactId) }, include: { company: { select: { id: true, name: true, assignedToId: true } } } });
  if (!old) throw new Error("Contact introuvable");
  const role = String(input.role ?? "").replace(/\s+/g, " ").trim().slice(0, 160) || null;

  let companyId = input.companyId ? String(input.companyId) : null;
  let created = false;
  if (companyId) {
    if (companyId === old.companyId) throw new Error("C'est déjà son entreprise dans le CRM");
    if (!(await prisma.company.findUnique({ where: { id: companyId }, select: { id: true } }))) throw new Error("Entreprise introuvable dans le CRM");
  } else {
    const name = String(input.newCompany?.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!name) throw new Error("Choisis sa nouvelle entreprise ou donne son nom");
    const c = await prisma.company.create({
      data: { name, linkedin: normalizeLinkedinCompany(input.newCompany?.linkedin), status: "TO_CONTACT", source: "LINKEDIN", assignedToId: user.id, notes: "Ajoutée depuis LinkedIn (changement de poste d'un contact) : à classer dans Tri." },
    });
    await prisma.statusChange.create({ data: { companyId: c.id, status: "TO_CONTACT", userId: user.id } });
    fireRules({ trigger: "COMPANY_CREATED", companyId: c.id, actorId: user.id });
    companyId = c.id;
    created = true;
  }
  const target = await prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { name: true } });

  // Un portable personnel suit la personne ; l'email professionnel, non.
  const mobile = (p: string | null) => (p && /^(\+33\s?[67]|0[67])/.test(p.replace(/[\s.]/g, "")) ? p : null);
  const hasContacts = (await prisma.contact.count({ where: { companyId } })) > 0;
  const fresh = await prisma.contact.create({
    data: {
      companyId,
      name: old.name,
      role,
      linkedin: old.linkedin,
      phone: mobile(old.phone) ?? mobile(old.phone2),
      isDecisionMaker: DECIDER_RE.test(role ?? ""),
      isPrimary: !hasContacts,
    },
  });

  // Ancienne fiche : il reste dans l'historique, mais n'est plus prospecté.
  await prisma.contact.update({
    where: { id: old.id },
    data: {
      linkedin: null,
      isPrimary: false,
      isDecisionMaker: false,
      stoppedChannels: ["EMAIL", "CALL", "LINKEDIN"],
      role: `${old.role ? `${old.role} — ` : ""}a quitté l'entreprise (chez ${target.name})`.slice(0, 160),
    },
  });
  if (old.isPrimary) {
    const next = sortContacts(await prisma.contact.findMany({ where: { companyId: old.companyId, id: { not: old.id } } }))[0];
    if (next) await prisma.contact.update({ where: { id: next.id }, data: { isPrimary: true } });
  }
  await prisma.calendarEntry.updateMany({ where: { contactId: old.id, status: "PLANNED", type: { in: PROSPECTING_TYPES } }, data: { status: "CANCELLED" } });
  await prisma.interaction.create({
    data: { companyId: old.companyId, contactId: old.id, type: "NOTE", subject: "Changement de poste", authorName: user.displayName, authorId: user.id, content: `${old.name} a quitté l'entreprise : désormais${role ? ` ${role}` : ""} chez ${target.name} (vu sur LinkedIn). Sa prospection ici est arrêtée.` },
  });
  await prisma.interaction.create({
    data: { companyId, contactId: fresh.id, type: "NOTE", subject: "Changement de poste", authorName: user.displayName, authorId: user.id, content: `${old.name} arrive de ${old.company.name}${role ? ` (${role})` : ""} — un contact qui nous connaît déjà.` },
  });
  await ensureCycleStep(old.companyId, { ownerId: old.company.assignedToId ?? user.id, volet: "SALES", authorName: user.displayName, authorId: user.id });
  await settle();
  return { ok: true, companyId, created, newContactId: fresh.id };
}

// ---------- Relations proches ----------

/** Relation du connecté (jamais celle d'un autre). */
async function myRelation(id: string) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi");
  const relation = await prisma.relation.findFirst({ where: { id, ownerId: me.uid } });
  if (!relation) throw new Error("Relation introuvable");
  return relation;
}

/** « 2026-11-03 » (champ date) → ce jour-là à 9 h ; vide → aucune date. */
const dayInput = (v: FormDataEntryValue | null) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? "")) ? new Date(`${v}T09:00:00`) : null);

function relationFields(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new Error("Le nom est obligatoire");
  return {
    name,
    kind: emptyToNull(formData.get("kind")),
    circle: RELATION_CIRCLES.find((c) => c.id === formData.get("circle"))?.id ?? null,
    company: emptyToNull(formData.get("company")),
    role: emptyToNull(formData.get("role")),
    email: emptyToNull(formData.get("email")),
    phone: emptyToNull(formData.get("phone")),
    linkedin: emptyToNull(formData.get("linkedin")),
    notes: emptyToNull(formData.get("notes")),
    nextContactAt: dayInput(formData.get("nextContactAt")),
  };
}

export async function createRelation(formData: FormData) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi");
  const relation = await prisma.relation.create({ data: { ...relationFields(formData), ownerId: me.uid } });
  revalidatePath("/relations");
  redirect(`/relations/${relation.id}`);
}

export async function updateRelation(id: string, formData: FormData) {
  await myRelation(id);
  await prisma.relation.update({ where: { id }, data: relationFields(formData) });
  refreshAll();
}

/** Échange noté (appel, café, message…) : en tête du journal, date du dernier échange, et prochaine prise de nouvelles si choisie. */
export async function logRelationExchange(id: string, formData: FormData) {
  const relation = await myRelation(id);
  const text = String(formData.get("text") ?? "").trim();
  const days = Number(formData.get("nextIn"));
  if (!text && !days) return;
  const now = new Date();
  const log = Array.isArray(relation.log) ? relation.log : [];
  await prisma.relation.update({
    where: { id },
    data: {
      ...(text ? { log: [{ at: now.toISOString(), text }, ...log], lastContactAt: now } : {}),
      ...(days > 0 ? { nextContactAt: dayInput(format(addDays(now, days), "yyyy-MM-dd")) } : {}),
    },
  });
  refreshAll();
}

export async function deleteRelation(id: string) {
  await myRelation(id);
  await prisma.relation.delete({ where: { id } });
  refreshAll();
  redirect("/relations");
}

// ---------- Séance de cold call ----------

/**
 * « Lancer la session » / « Numéro suivant » de la séance de cold call : un numéro tiré au hasard dans le secteur choisi (« » : tous),
 * jamais deux fois dans la journée. Renvoie la page de la séance sur ce numéro et le numéro à composer : le navigateur lance l'appel
 * avant même d'afficher la fiche. Plus rien à appeler : la page le dit (`tel` vide).
 */
export async function nextColdCall(sector: string): Promise<{ url: string; tel: string | null }> {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi d'abord");
  const pick = await pickColdCall(me.uid, me.role === "RESTRICTED", sector || null);
  const q = new URLSearchParams({ secteur: sector || "tous" });
  if (pick) {
    q.set("contact", pick.contactId);
    q.set("num", pick.key);
    q.set("reste", String(pick.left));
  } else q.set("fin", "1");
  return { url: `/prospecter/cold-call?${q}`, tel: pick ? pick.phone.replace(/[^\d+]/g, "") : null };
}

/** Démos de la semaine (Ma journée) : une démo notée cette semaine mais décrochée la semaine dernière passe dans la semaine dernière. */
export async function moveDemoToLastWeek(statusChangeId: string) {
  const me = await currentUser();
  if (!me) throw new Error("Connecte-toi d'abord");
  const change = await prisma.statusChange.findUnique({ where: { id: statusChangeId }, select: { status: true, createdAt: true } });
  if (!change || change.status !== "DEMO_SCHEDULED" || change.createdAt < startOfWeek(new Date(), { weekStartsOn: 1 })) throw new Error("Cette démo n'est plus dans la semaine en cours");
  await prisma.statusChange.update({ where: { id: statusChangeId }, data: { createdAt: subDays(change.createdAt, 7) } });
  revalidatePath("/");
  revalidatePath("/semaine");
}

// ---------- Agenda partagé ----------

/**
 * « M'ajouter » sur le rendez-vous d'un collègue. Tâche du CRM : je deviens « avec aussi » (elle s'affiche dans mon agenda), et s'il est
 * dans son Google Agenda, j'y suis invité. Événement Google d'un collègue (son agenda principal) : j'y suis invité, Google m'envoie l'invitation.
 */
export async function joinAgendaEvent(eventId: string, ownerId: string | null): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const me = await currentUser();
  if (!me) return { ok: false, error: "Non connecté" };
  // Mon adresse pour l'invitation Google : celle de mon Google Agenda, sinon de ma boîte Gmail, sinon de mon profil.
  const [cal, mail, profile] = await Promise.all([getGoogleAccount(me.uid, "CALENDAR"), getGoogleAccount(me.uid, "MAIL"), prisma.user.findUnique({ where: { id: me.uid }, select: { email: true } })]);
  const email = cal?.email || mail?.email || profile?.email || null;
  const invite = async (owner: string, googleId: string) => {
    if (!email) return "sans invitation Google (connecte ton Google Agenda pour la recevoir)";
    try {
      return (await addAttendee(owner, googleId, email)) === "already" ? "déjà invité dans Google Agenda" : `invitation Google envoyée à ${email}`;
    } catch (e) {
      return `invitation Google impossible (${(e as Error).message})`;
    }
  };
  if (eventId.startsWith("g:")) {
    if (!ownerId || ownerId === me.uid) return { ok: false, error: "C'est déjà ton rendez-vous." };
    if (!email) return { ok: false, error: "Connecte ton Google Agenda (ou ta boîte Gmail) pour être invité à ce rendez-vous." };
    try {
      const r = await addAttendee(ownerId, eventId.slice(2), email);
      return { ok: true, text: r === "already" ? "Tu es déjà invité à ce rendez-vous." : `Ajouté : l'invitation arrive dans ton Google Agenda (${email}).` };
    } catch (e) {
      return { ok: false, error: `Google refuse l'ajout : ${(e as Error).message}` };
    }
  }
  const entry = await prisma.calendarEntry.findUnique({ where: { id: eventId }, include: { participants: { select: { id: true } } } });
  if (!entry) return { ok: false, error: "Rendez-vous introuvable" };
  if (entry.ownerId === me.uid) return { ok: false, error: "C'est déjà ton rendez-vous." };
  if (!entry.participants.some((p) => p.id === me.uid)) await prisma.calendarEntry.update({ where: { id: entry.id }, data: { participants: { connect: { id: me.uid } } } });
  const google = entry.googleEventId && entry.ownerId && entry.googleEventId !== NO_GOOGLE_EVENT ? await invite(entry.ownerId, entry.googleEventId) : null;
  refreshAll();
  return { ok: true, text: `Ajouté au rendez-vous${google ? ` · ${google}` : ""}.` };
}

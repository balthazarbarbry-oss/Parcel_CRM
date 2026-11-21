import { hasGoogleEvent } from "@/lib/calendarFlags";
import Link from "next/link";
import { Tabs } from "@/components/Tabs";
import { TemplateForm } from "@/components/TemplateForm";
import { redirect } from "next/navigation";
import { addMonths, addWeeks, format, startOfWeek, subMonths, subWeeks } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import {
  createLeave,
  deleteLeave,
  setRuleEnabled,
  deleteRule,
  createGoal,
  deleteGoal,
  createEmailTemplate,
  saveCallSlots,
  setAutoSequence,
  saveMondayReport,
  sendMondayReportNow,
  deleteEmailTemplate,
  updateUserVolet,
  updateUserEmail,
  createUser,
  createAssignedTask,
  deleteAssignedTask,
  scheduleAssignedTask,
  unscheduleAssignedTask,
  createProductObjective,
  toggleProductObjectiveDone,
  deleteProductObjective,
  deleteCrmSuggestion,
  saveMyVar,
  deleteMyVar,
  toggleFavoriteTemplate,
  startSubjectTestAction,
  stopSubjectTestAction,
} from "@/app/actions";
import { getCapacity, LATEST_END, LUNCH, MAX_PROSPECT_HOURS, readDayPlan } from "@/lib/dayPlan";
import { DayCapacityForm } from "@/components/DayCapacityForm";
import { formatDuration } from "@/lib/sessions";
import { NO_END } from "@/lib/leaves";
import { crmPublicUrl, extensionTokenInfo } from "@/lib/extensionAuth";
import { ExtensionSetup } from "@/components/ExtensionSetup";
import { AdminSection } from "@/components/admin/AdminSection";
import { DailyDigestToggle, MailTrackingToggle } from "@/components/MailTrackingToggle";
import { dailyDigestEnabled } from "@/lib/reports";
import { RuleForm } from "@/components/RuleForm";
import { ACTION_LABELS, RULE_STATUSES, RULE_TASKS, TRIGGER_OPTIONS, actionLabel, triggerLabel, type RuleParams } from "@/lib/rules";
import { trackingEnabled } from "@/lib/mailTracking";
import { MAIL_STEP_LABELS, MEETING_LABEL, SNOOZE_DAYS, STAND_BY_DAYS, currentTierDays, laneStages, templateStage } from "@/lib/salesCycle";
import { loadCycleDays } from "@/lib/cycleDays";
import { btn } from "@/lib/ui";
import { FileDown } from "lucide-react";
import { CycleDaysForm } from "@/components/CycleDaysForm";
import { getMyVars } from "@/lib/myVars";
import { currentUser } from "@/lib/currentUser";
import { TEMPLATE_HELP, sampleTemplateVars } from "@/lib/templateVars";
import { assetInfo, getFavoriteTemplate, getSignature, listDocuments } from "@/lib/mailAssets";
import { MIN_SENT_TO_DECIDE, bestIndex, getSubjectTest, pct, subjectTestStats } from "@/lib/subjectTest";
import { SignatureSettings } from "@/components/SignatureSettings";
import { TemplateEditButton } from "@/components/TemplateEditButton";
import { DateField, TimeInput } from "@/components/DateFields";
import { goalsWithProgress, metricOptions } from "@/lib/goals";
import { GoalBars } from "@/components/GoalBars";
import { calendarEntryTypeLabels, pipelineStatusLabels, voletOrder, voletLabels, voletColors, taskPriorityOrder, taskPriorityLabels, taskPriorityColors } from "@/lib/labels";
import type { TemplateChannel, Volet } from "@/generated/prisma";
import { targetLabel } from "@/lib/templateTarget";
import { getCallSlots } from "@/lib/callSlotSettings";
import { calendlyConnected } from "@/lib/calendly";
import { CalendlyConnect } from "@/components/CalendlyConnect";
import { AUTO_SENDER_KEY, DAILY_CAP, autoSequenceEnabled, autoSequenceStats } from "@/lib/autoSequence";
import { reportSetup } from "@/lib/reports";
import { NO_TIER_LABEL, TIERS, TIER_COLORS, TIER_HINTS, TIER_LABELS, TIER_NAMES, TIER_PROFILES, isTier, type Tier } from "@/lib/tierRules";
import { getPainGrid } from "@/lib/painGrid";
import { getSectorOptions } from "@/lib/sectorSettings";
import { PainGridEditor } from "@/components/PainGridEditor";

export const metadata = { title: "Gestion" };

export const dynamic = "force-dynamic";

const channels: { key: TemplateChannel; label: string; hint: string }[] = [
  { key: "EMAIL", label: "Email", hint: "Objet + message, utilisable depuis la fiche entreprise." },
  { key: "LINKEDIN", label: "LinkedIn", hint: "Message de connexion ou de relance à copier-coller." },
  { key: "CALL", label: "Call", hint: "Script d'appel et trame de questions." },
  { key: "WHATSAPP", label: "WhatsApp", hint: "Message court vers un 06 / 07, un par semaine (WhatsApp, WhatsApp 2, WhatsApp 3) : il s'ouvre pré-rempli dans WhatsApp. Range-le à son étape." },
];

const input = "border border-black/15 rounded-md px-3 py-2 text-sm";

/** Date d'une tâche de Management dans le calendrier de son responsable : ajout, changement de date ou retrait. */
function CalendarSlot({
  task,
  ownerName,
}: {
  task: { id: string; calendarEntries: { date: Date; googleEventId: string | null }[] };
  ownerName: string;
}) {
  const entry = task.calendarEntries[0];
  // Élision : « d'Alexis », « de Vianney ».
  const de = /^[aeiouyhéèêAEIOUYHÉÈÊ]/.test(ownerName) ? `d'${ownerName}` : `de ${ownerName}`;
  const field = "rounded-md border border-black/15 bg-white px-2 py-1 text-xs";
  return (
    <div className="mt-1 flex flex-col gap-1.5 border-t border-black/10 pt-2">
      {entry && (
        <p className="text-xs font-medium text-blue-900 flex items-center gap-2 flex-wrap">
          <span>À l&apos;agenda {de} : <span className="inline-block first-letter:uppercase">{format(entry.date, "EEE d MMM 'à' HH:mm", { locale: fr })}</span></span>
          {hasGoogleEvent(entry.googleEventId) && <span className="rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 px-1.5 py-0.5 text-[10px]">✓ Google Agenda</span>}
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-xs text-blue-800 hover:underline">{entry ? "Changer la date" : `Ajouter à l'agenda ${de}`}</summary>
        <form action={scheduleAssignedTask.bind(null, task.id)} className="mt-2 flex flex-wrap items-center gap-2">
          <DateField name="date" required offsetDays={1} defaultValue={entry ? format(entry.date, "yyyy-MM-dd") : undefined} className={field} />
          <input type="time" name="time" defaultValue={entry ? format(entry.date, "HH:mm") : "09:00"} className={field} />
          <button className="rounded-md bg-brand text-on-brand text-xs font-semibold px-3 py-1.5 hover:bg-brand-strong">{entry ? "Enregistrer" : "Ajouter au calendrier"}</button>
        </form>
      </details>
      {entry && (
        <form action={unscheduleAssignedTask.bind(null, task.id)}>
          <button className="text-xs text-slate-500 hover:text-red-600 hover:underline">Retirer de l&apos;agenda</button>
        </form>
      )}
    </div>
  );
}

function isVolet(v: string | undefined): v is Volet {
  return voletOrder.includes(v as Volet);
}

export default async function GestionPage({
  searchParams,
}: {
  searchParams: Promise<{ gv?: string; gp?: string; gdate?: string; tv?: string; tc?: string; tt?: string; ns?: string; rapport?: string }>;
}) {
  const me = await currentUser();
  if (!me || me.role === "RESTRICTED") redirect("/");
  await loadCycleDays();

  const sp = await searchParams;

  const goalVolet: Volet = isVolet(sp.gv) ? sp.gv : "SALES";
  const isMonth = sp.gp === "month";
  const period = isMonth ? "MONTH" : "WEEK";
  const parsedGoalDate = sp.gdate ? new Date(sp.gdate) : new Date();
  const goalAnchor = Number.isNaN(parsedGoalDate.getTime()) ? new Date() : parsedGoalDate;

  const templateVolet: Volet = isVolet(sp.tv) ? sp.tv : "SALES";
  const activeChannel = channels.find((c) => c.key === sp.tc) ?? channels[0];

  const [{ start, end, goals }, templates, templateCounts, users, assignedTasks, freeObjectives, suggestions] = await Promise.all([
    goalsWithProgress(period, goalAnchor, goalVolet),
    prisma.emailTemplate.findMany({ where: { channel: activeChannel.key, volet: templateVolet }, orderBy: { createdAt: "desc" } }),
    prisma.emailTemplate.groupBy({ by: ["channel", "volet"], _count: true }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.assignedTask.findMany({
      where: { done: false },
      orderBy: { createdAt: "asc" },
      // Date de la tâche dans le calendrier de son responsable, s'il y en a une.
      include: { calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 1, select: { date: true, googleEventId: true } } },
    }),
    prisma.productObjective.findMany({ where: { volet: goalVolet }, orderBy: { createdAt: "desc" } }),
    prisma.crmSuggestion.findMany({ orderBy: { createdAt: "desc" } }),
  ]);
  const isBalthazar = me.name === "balthazar";
  const [myVars, capacity, todayPlan, extKey, tracking, leaves, digestOn, rules] = await Promise.all([
    getMyVars(me.uid),
    getCapacity(me.uid),
    readDayPlan(me.uid),
    extensionTokenInfo(me.uid),
    trackingEnabled(me.uid),
    prisma.leave.findMany({ where: { end: { gte: format(new Date(), "yyyy-MM-dd") } }, orderBy: { start: "asc" }, include: { user: { select: { displayName: true } } } }),
    dailyDigestEnabled(me.uid),
    prisma.rule.findMany({ orderBy: { createdAt: "asc" } }),
  ]);
  // Signature du CRM, documents à joindre et modèle favori (propres à chacun).
  const [mySignature, myDocuments, favoriteTemplate, painGrid, sectorOptions] = await Promise.all([getSignature(me.uid), listDocuments(me.uid), getFavoriteTemplate(me.uid), getPainGrid(), getSectorOptions()]);
  const sigImage = await assetInfo(mySignature.imageId);
  const [slots, autoOn, autoSender, autoStats, gmailUsers, calendlyOn, report] = await Promise.all([
    getCallSlots(),
    autoSequenceEnabled(),
    prisma.setting.findUnique({ where: { key: AUTO_SENDER_KEY } }).then((r) => r?.value ?? ""),
    autoSequenceStats(startOfWeek(new Date(), { weekStartsOn: 1 })),
    prisma.googleAccount.findMany({ where: { purpose: "MAIL" }, select: { userId: true, email: true, user: { select: { displayName: true } } } }),
    calendlyConnected(),
    reportSetup(),
  ]);
  const subjectTest = await getSubjectTest();
  const subjectStats = subjectTest.running ? await subjectTestStats(subjectTest.running) : null;
  // Adresse à coller dans l'extension : celle de production. Une adresse Vercel (déploiement précis, prévisualisation) est protégée
  // par une connexion Vercel et refuse les appels de l'extension.
  const crmUrl = await crmPublicUrl();

  // Management (tâches assignées) : profils restreints et comptes qui ne prospectent pas.
  const managedUsers = users.filter((u) => u.role === "RESTRICTED" || !u.prospects);
  const sampleVars = sampleTemplateVars(me.displayName, myVars);

  const goalHref = (v: Volet, month: boolean, d?: Date) =>
    `/gestion?gv=${v}&gp=${month ? "month" : "week"}${d ? `&gdate=${format(d, "yyyy-MM-dd")}` : ""}#objectifs`;
  const prevGoal = isMonth ? subMonths(start, 1) : subWeeks(start, 1);
  const nextGoal = isMonth ? addMonths(start, 1) : addWeeks(start, 1);
  const periodLabel = isMonth
    ? format(start, "MMMM yyyy", { locale: fr })
    : `${format(start, "d MMM", { locale: fr })} – ${format(end, "d MMM yyyy", { locale: fr })}`;

  const templateHref = (v: Volet, c: TemplateChannel, tt?: string, ns?: string) => `/gestion?tv=${v}&tc=${c}${tt ? `&tt=${tt}` : ""}${ns ? `&ns=${ns}` : ""}#modeles`;
  // Modèles : un onglet par Tier, plus « Communs » (les modèles sans Tier), rangés par étape du schéma de ce Tier.
  const templateTier: Tier | "ALL" = sp.tt === "ALL" || isTier(sp.tt) ? sp.tt : templates.some((t) => t.tiers.length) ? "T1" : "ALL";
  const tabTemplates = templates.filter((t) => (templateTier === "ALL" ? !t.tiers.length : t.tiers.includes(templateTier))).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const stageOfTemplate = (t: { stage: string | null; name: string }) => templateStage(t, activeChannel.key);
  const tierStages = laneStages(activeChannel.key, templateTier === "ALL" ? null : templateTier);
  const stageTitle = (s: { key: string; label: string }) => MAIL_STEP_LABELS[s.key as keyof typeof MAIL_STEP_LABELS] ?? s.label;
  const templateGroups = [
    ...tierStages.map((s) => ({ stage: s.key, title: stageTitle(s), day: s.day as number | null, items: tabTemplates.filter((t) => stageOfTemplate(t) === s.key) })),
    { stage: null, title: "Sans étape", day: null, items: tabTemplates.filter((t) => !tierStages.some((s) => s.key === stageOfTemplate(t))) },
  ];
  const newStage = tierStages.find((s) => s.key === sp.ns) ?? null;

  // Rangées par rubrique dans le menu de gauche ; chaque section garde son adresse (#modeles, #objectifs…).
  const tabs = [
    { id: "objectifs", label: "Objectifs", group: "Équipe" },
    ...(managedUsers.length > 0 ? [{ id: "equipe", label: "Management", group: "Équipe", count: assignedTasks.filter((t) => managedUsers.some((u) => u.id === t.ownerId)).length }] : []),
    { id: "repartition", label: "Répartition", group: "Équipe" },
    { id: "cadence", label: "Cycle de vente", group: "Prospection" },
    { id: "automatisations", label: "Automatisations", group: "Prospection", count: rules.length },
    { id: "modeles", label: "Modèles", group: "Prospection", count: templateCounts.reduce((n, t) => n + t._count, 0) },
    { id: "pain-points", label: "Pain points", group: "Prospection", count: painGrid.reduce((n, x) => n + x.problems.length, 0) },
    { id: "journee", label: "Ma journée", group: "Mon compte" },
    { id: "variables", label: "Mes variables", group: "Mon compte" },
    { id: "signature", label: "Signature & PJ", group: "Mon compte" },
    { id: "extension", label: "Extension LinkedIn", group: "Mon compte" },
    { id: "admin", label: "Admin & Compta", group: "Administration" },
    ...(isBalthazar ? [{ id: "idees", label: "Idées CRM", group: "Administration", count: suggestions.length }] : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Gestion</h1>

      <Tabs
        label="Sections de la gestion"
        initial="objectifs"
        tabs={tabs}
        panels={{
          admin: <AdminSection />,
          cadence: (
            <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 max-w-4xl">
              <div>
                <h2 className="font-medium text-lg">Cycle de vente</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Le schéma de prospection de toute l&apos;équipe : une seule histoire par personne, où chaque canal prend le relais du précédent (jours ouvrés depuis J0).
                  Le mail ouvre toujours et précède chaque appel ; rien ne part sur les autres canaux tant que le premier mail n&apos;est pas envoyé, et jamais deux messages
                  écrits le même jour à la même personne (le second attend le lendemain ; la demande de connexion LinkedIn ne compte pas). Chaque semaine pendant 3 semaines : 3 mails, 2 appels, 1 WhatsApp. Les relances citent le contact précédent (variable [Fil rouge] des modèles). Une
                  étape ne s&apos;avance jamais (ni depuis une liste, ni depuis une session).
                  Le CRM pose l&apos;étape suivante tout seul d&apos;après le résultat de chaque appel, mail ou message. Pages Listes (par secteur) et Cycle.
                </p>
              </div>
              {/* Un Tier = une catégorie choisie par le CA, avec son schéma de prospection et son parcours. */}
              <div className="grid gap-3 lg:grid-cols-3" data-testid="tier-schemas">
                {TIERS.map((t) => (
                  <div key={t} className="flex flex-col gap-2 rounded-lg border border-slate-200 p-3 text-sm" data-tier={t}>
                    <p className="flex flex-wrap items-center gap-2">
                      <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${TIER_COLORS[t]}`}>{TIER_NAMES[t]}</span>
                      <span className="font-semibold text-slate-900">{TIER_LABELS[t]}</span>
                    </p>
                    <p className="text-xs text-slate-500">{TIER_HINTS[t]} · cycle de {TIER_PROFILES[t].cycle}</p>
                    <dl className="flex flex-col gap-1 text-xs text-slate-700">
                      {([["Profil", TIER_PROFILES[t].profile], ["Qui décide", TIER_PROFILES[t].decider], ["CMS", TIER_PROFILES[t].cms], ["Offre", TIER_PROFILES[t].offer], ["Parcours", TIER_PROFILES[t].path]] as const).map(([k, v]) => (
                        <div key={k}>
                          <dt className="inline font-semibold">{k} : </dt>
                          <dd className="inline">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="font-semibold text-slate-900">Jours des étapes, par canal et par Tier</h3>
                <p className="text-sm text-slate-600">
                  En jours ouvrés depuis J0 (une fiche sans Tier suit le Tier 2). Un changement vaut pour les étapes posées ensuite : les tâches déjà prévues gardent leur date.
                </p>
                <CycleDaysForm days={currentTierDays()} />
              </div>
              <ul className="list-disc pl-5 text-sm text-slate-700 flex flex-col gap-1">
                <li>
                  Une séquence par personne : pas de réponse, mail ou message envoyé → l&apos;étape suivante du même canal, à la même personne, à sa date. Les contacts
                  d&apos;une entreprise démarrent l&apos;un après l&apos;autre (le 1er à J0, le 2e à J+1, le 3e à J+3…), sans attendre les relances du précédent ; un contact
                  ajouté en cours de route démarre la sienne aussitôt.
                </li>
                <li>
                  Les canaux dépendent les uns des autres : quand on a quelqu&apos;un au téléphone, les mails, LinkedIn et WhatsApp s&apos;arrêtent. Ils ne reprennent que s&apos;il ne répond
                  plus (rappel sans réponse) ; s&apos;il demande un mail au téléphone, seul part le mail « Après appel », puis un rappel à J+{STAND_BY_DAYS}.
                </li>
                <li>
                  Réponse sur n&apos;importe quel canal : intéressé avec démo → « {MEETING_LABEL} » (Call de démo planifié) ; intéressé sans date → « En attente » {STAND_BY_DAYS} jours puis relance ;
                  pas intéressé → « Perdu » (motif noté ; mauvaise personne → ce contact s&apos;arrête, les autres continuent leur séquence).
                </li>
                <li>
                  WhatsApp : un seul message, vers un portable (06 / 07), sans relance. Sa réponse se note sur la fiche (« Réponse WhatsApp reçue ») et
                  agit comme les autres : intéressé → démo ou « En attente », pas intéressé → « Perdu », et les autres canaux s&apos;arrêtent.
                </li>
                <li>Sans aucune réponse à la fin des canaux : pause de {SNOOZE_DAYS / 7} semaines, puis le schéma repart (nouveau J0) avec les contacts suivants.</li>
                <li>
                  Tiers : le chiffre d&apos;affaires choisit le Tier ; mails seulement à une personne nommée, sauf en Tier 3. Sans CA : pas de Tier (« {NO_TIER_LABEL} » dans Prospection), la fiche
                  n&apos;entre dans la file des nouveaux prospects qu&apos;une fois son CA vérifié sur Pappers. Le Tier se change à la main en haut de la fiche.
                </li>
                <li>Modèles : chaque modèle a son étape (Mail 1 à 4, LinkedIn 1 à 3…) et ses fonctions visées ; le cockpit propose celui de l&apos;étape et du poste du contact (Gestion › Modèles).</li>
                <li>Une tâche datée liée à une étape (fiche ou liste) : une première étape relance tout le schéma à cette date (« revenir dans un mois »).</li>
              </ul>

              <form action={saveCallSlots} className="flex flex-col gap-2 border-t border-slate-200 pt-4" data-testid="call-slots-form">
                <h3 className="font-medium">Créneaux d&apos;appels</h3>
                <p className="text-sm text-slate-600">Pendant ces créneaux, la barre du haut mène droit à la file d&apos;appels (mobiles et lignes directes d&apos;abord). Vide : pas de créneau.</p>
                {[0, 1].map((i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <span className="w-20 text-slate-600">Créneau {i + 1}</span>
                    <input type="time" name={`start${i}`} defaultValue={slots[i]?.start ?? ""} className="rounded-md border border-black/15 px-2 py-1" aria-label={`Début du créneau ${i + 1}`} />
                    <span className="text-slate-400">→</span>
                    <input type="time" name={`end${i}`} defaultValue={slots[i]?.end ?? ""} className="rounded-md border border-black/15 px-2 py-1" aria-label={`Fin du créneau ${i + 1}`} />
                  </div>
                ))}
                <button className="self-start rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">Enregistrer les créneaux</button>
              </form>

              <CalendlyConnect connected={calendlyOn} />

              <form action={setAutoSequence} className="flex flex-col gap-2 border-t border-slate-200 pt-4" data-testid="auto-sequence-form">
                <h3 className="font-medium">Séquence automatique des petits Shopify (Tier 3)</h3>
                <p className="text-sm text-slate-600">
                  Chaque matin de semaine, trois mails du playbook partent tout seuls depuis le Gmail du responsable de la fiche : premier contact avec le lien de
                  l&apos;application Shopify, relance 5 jours ouvrés après, clôture 10 jours ouvrés après. Arrêt dès que le prospect répond (sa réponse arrive dans
                  le cockpit). {DAILY_CAP} mails par boîte et par jour au plus ; un mail qui garderait un crochet à compléter n&apos;est pas envoyé.
                </p>
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" name="on" defaultChecked={autoOn} />
                  Activer la séquence automatique
                </label>
                <label className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-slate-600">Boîte qui écrit aux fiches sans responsable</span>
                  <select name="sender" defaultValue={autoSender} className="rounded-md border border-black/15 bg-white px-2 py-1">
                    <option value="">Aucune (ces fiches attendent un responsable)</option>
                    {gmailUsers.map((g) => (
                      <option key={g.userId} value={g.userId}>
                        {g.user.displayName} ({g.email})
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-slate-500">
                  {autoOn ? "Activée" : "Désactivée"} · {autoStats.eligible.toLocaleString("fr-FR")} fiche(s) à démarrer · {autoStats.running} en cours · {autoStats.done} terminée(s) · cette semaine :{" "}
                  {autoStats.sent} mail(s) envoyé(s), {autoStats.replies} réponse(s)
                </p>
                <button className="self-start rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">Enregistrer</button>
              </form>

              <form action={saveMondayReport} className="flex flex-col gap-2 border-t border-slate-200 pt-4" data-testid="monday-report-form">
                <h3 className="font-medium">Rapport du lundi</h3>
                <p className="text-sm text-slate-600">
                  Chaque lundi vers 8 h, un seul mail : pour chaque commercial, le bilan chiffré de la semaine passée (objectifs, semaine d&apos;avant, taux,
                  jour par jour, démos obtenues, refus), les points à améliorer, les objectifs de la semaine, puis des vidéos YouTube sur les sujets difficiles.
                </p>
                <label className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-slate-600">Envoyé depuis</span>
                  <select name="sender" defaultValue={report.sender?.id ?? ""} className="rounded-md border border-black/15 bg-white px-2 py-1">
                    <option value="">Premier administrateur dont le Gmail est connecté</option>
                    {gmailUsers.map((g) => (
                      <option key={g.userId} value={g.userId}>
                        {g.user.displayName} ({g.email})
                      </option>
                    ))}
                  </select>
                </label>
                <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                  <legend className="mb-1 text-slate-600">Destinataires{report.chosenTo ? "" : " (par défaut : l'expéditeur et ceux qui prospectent)"}</legend>
                  {report.users
                    .filter((u) => u.email)
                    .map((u) => (
                      <label key={u.id} className="flex items-center gap-1.5">
                        <input type="checkbox" name="to" value={u.id} defaultChecked={report.to.some((t) => t.id === u.id)} />
                        {u.displayName} <span className="text-slate-500">({u.email})</span>
                      </label>
                    ))}
                </fieldset>
                {!report.sender && <p className="text-xs text-amber-700">Aucun Gmail connecté avec les droits d&apos;envoi : le rapport partira par le SMTP du CRM.</p>}
                {sp.rapport && <p className="text-sm font-medium text-slate-800" role="status">{sp.rapport}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <button className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">Enregistrer</button>
                  <button formAction={sendMondayReportNow} className="rounded-md border border-black/15 bg-white px-4 py-2 text-sm font-semibold hover:bg-slate-50">
                    Envoyer maintenant
                  </button>
                  <a href="/gestion/rapport" target="_blank" rel="noreferrer" className="text-sm font-medium text-blue-900 underline">
                    Voir l&apos;aperçu
                  </a>
                </div>
              </form>
            </section>
          ),
          extension: <ExtensionSetup crmUrl={crmUrl} active={extKey} admin />,
          journee: (
            <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 max-w-3xl">
              <div>
                <h2 className="font-medium text-lg">Ma journée de prospection</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Chaque jour travaillé, ta journée se prépare toute seule : d&apos;abord ce qui est dû (rappels promis, réponses, relances, appels à
                  retenter), puis de nouveaux prospects, les plus pertinents d&apos;abord, jusqu&apos;à remplir ton temps de prospection selon le mix des canaux.
                </p>
                <ul className="mt-2 list-disc pl-5 text-sm text-slate-600">
                  <li>Jamais plus de {MAX_PROSPECT_HOURS} h de prospection par jour.</li>
                  <li>
                    Pas de prospection pendant les démos et rendez-vous (CRM et Google Agenda, y compris ceux où tu es seulement invité), ni de{" "}
                    {LUNCH.start.replace(":00", " h")} à {LUNCH.end.replace(":00", " h")}, ni après {LATEST_END.replace(":00", " h")}.
                  </li>
                  <li>Rien le samedi, le dimanche, les jours fériés et tes journées non travaillées (plus bas).</li>
                </ul>
              </div>
              <DayCapacityForm capacity={capacity} />
              {todayPlan && !todayPlan.pending && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  Aujourd&apos;hui (préparée à {format(new Date(todayPlan.at), "HH:mm")}) : {todayPlan.due.CALL + todayPlan.due.EMAIL + todayPlan.due.LINKEDIN} tâche(s) déjà due(s),{" "}
                  {todayPlan.added.CALL} appel(s), {todayPlan.added.EMAIL} mail(s) et {todayPlan.added.LINKEDIN} message(s) LinkedIn ajoutés
                  {todayPlan.minutes != null ? `, pour ${formatDuration(todayPlan.minutes)} de prospection` : ""}
                  {todayPlan.moved ? `, ${todayPlan.moved} tâche(s) en trop reportée(s) aux jours suivants` : ""}.
                </p>
              )}
              <div className="border-t border-slate-200 pt-4">
                <MailTrackingToggle initial={tracking} />
              </div>
              <div className="border-t border-slate-200 pt-4">
                <DailyDigestToggle initial={digestOn} />
              </div>
              <div className="border-t border-slate-200 pt-4 flex flex-col gap-3">
                <div>
                  <h3 className="font-medium">Congés et jours / heures non travaillés</h3>
                  <p className="text-sm text-slate-600">
                    Sans heures : journée non travaillée (pas de journée préparée, et les tâches de prospection prévues passent au jour travaillé suivant ;
                    les démos et visites restent à leur date). Avec des heures : seule cette plage est retirée du temps de prospection. « Chaque semaine »
                    répète l&apos;indisponibilité le même jour de la semaine (ex. tous les mercredis après-midi). Les week-ends et jours fériés sont déjà off pour tout le monde.
                  </p>
                </div>
                <ul className="flex flex-col gap-1.5 text-sm">
                  {leaves.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{l.user.displayName}</span>
                      <span className="text-slate-600">
                        {l.weekly
                          ? `chaque ${format(new Date(`${l.start}T12:00`), "EEEE", { locale: fr })} à partir du ${format(new Date(`${l.start}T12:00`), "d MMM", { locale: fr })}${l.end === NO_END ? "" : ` jusqu'au ${format(new Date(`${l.end}T12:00`), "d MMM yyyy", { locale: fr })}`}`
                          : l.start === l.end
                            ? `le ${format(new Date(`${l.start}T12:00`), "d MMM yyyy", { locale: fr })}`
                            : `du ${format(new Date(`${l.start}T12:00`), "d MMM", { locale: fr })} au ${format(new Date(`${l.end}T12:00`), "d MMM yyyy", { locale: fr })}`}
                        {l.fromTime && l.toTime ? `, de ${l.fromTime} à ${l.toTime}` : ", journée entière"}
                        {l.note ? ` · ${l.note}` : ""}
                      </span>
                      <form action={deleteLeave.bind(null, l.id)}>
                        <button className="text-xs text-red-600 hover:underline">Supprimer</button>
                      </form>
                    </li>
                  ))}
                  {leaves.length === 0 && <li className="text-slate-500">Aucun congé ni indisponibilité à venir.</li>}
                </ul>
                <form
                  action={async (fd: FormData) => {
                    "use server";
                    await createLeave(fd);
                  }}
                  className="flex flex-wrap items-end gap-2"
                >
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-700">Qui</span>
                    <select name="userId" defaultValue={me.uid} className={input}>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>{u.displayName}</option>
                      ))}
                      <option value="all">Toute l&apos;équipe</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-700">Du</span>
                    <input type="date" name="start" required className={input} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-700">Au (inclus, facultatif)</span>
                    <input type="date" name="end" className={input} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-700">De (facultatif)</span>
                    <input type="time" name="fromTime" step={900} className={input} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-medium text-slate-700">À</span>
                    <input type="time" name="toTime" step={900} className={input} />
                  </label>
                  <label className="flex items-center gap-1.5 pb-2 text-sm">
                    <input type="checkbox" name="weekly" /> Chaque semaine
                  </label>
                  <input name="note" placeholder="Note (facultatif)" className={`${input} min-w-[160px]`} />
                  <button className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">Ajouter</button>
                </form>
              </div>
            </section>
          ),
          equipe: (
            <div className="flex flex-col gap-8">
                    {managedUsers.map((ru) => (
                      <section key={ru.id} className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
                        <h2 className="font-medium text-lg">Management {ru.displayName}</h2>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                          {voletOrder.map((v) => {
                            const items = assignedTasks.filter((t) => t.ownerId === ru.id && t.volet === v);
                            const colors = voletColors[v];
                            return (
                              <div key={v} className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-col gap-2 min-h-[380px]">
                                <h3 className="flex items-center gap-2 font-bold px-1">
                                  <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${colors.dot}`} />
                                  {voletLabels[v]}
                                </h3>
                                {items.map((t) => (
                                  <div key={t.id} className="rounded-md border border-black/10 bg-white p-3 text-sm flex flex-col gap-1">
                                    <div className="flex items-start justify-between gap-2">
                                      <span className="font-medium">{t.title}</span>
                                      <form action={deleteAssignedTask.bind(null, t.id)}>
                                        <button className="text-red-600 text-xs hover:underline shrink-0">Supprimer</button>
                                      </form>
                                    </div>
                                    {t.description && <p className="text-slate-600 whitespace-pre-wrap">{t.description}</p>}
                                    <CalendarSlot task={t} ownerName={ru.displayName} />
                                  </div>
                                ))}
                                {items.length === 0 && <p className="text-xs text-slate-500 px-1">Rien ici.</p>}
                              </div>
                            );
                          })}
                        </div>

                        <form action={createAssignedTask} className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col gap-2">
                          <input type="hidden" name="ownerId" value={ru.id} />
                          <h3 className="text-slate-900 font-semibold mb-1">Ajouter une tâche pour {ru.displayName}</h3>
                          <input name="title" required placeholder="Titre" className="rounded-md border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm" />
                          <textarea name="description" rows={2} placeholder="Description (optionnel)" className="rounded-md border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 px-3 py-2 text-sm" />
                          <div className="flex flex-wrap gap-2 items-end">
                            <select name="volet" defaultValue="SALES" className="rounded-md border border-slate-300 bg-white text-slate-900 px-3 py-2 text-sm">
                              {voletOrder.map((v) => (
                                <option key={v} value={v}>{voletLabels[v]}</option>
                              ))}
                            </select>
                            <label className="flex flex-col gap-1 text-xs text-slate-600">
                              <span>Ajouter aussi à son agenda (optionnel)</span>
                              <span className="flex gap-2">
                                <DateField name="date" offsetDays={null} className="rounded-md border border-slate-300 bg-white text-slate-900 px-3 py-2 text-sm" />
                                <TimeInput name="time" defaultValue="09:00" className="rounded-md border border-slate-300 bg-white text-slate-900 px-3 py-2 text-sm" />
                              </span>
                            </label>
                            <button className="rounded-md bg-brand text-on-brand font-semibold text-sm px-4 py-2 hover:bg-brand-strong">Ajouter</button>
                          </div>
                        </form>
                      </section>
                    ))}
            </div>
          ),
          objectifs: (
                  <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
                    <h2 className="font-medium text-lg">Objectifs</h2>

                    <div className="flex gap-2 flex-wrap">
                      {voletOrder.map((v) => (
                        <Link
                          key={v}
                          href={goalHref(v, isMonth)}
                          className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
                            v === goalVolet
                              ? `${voletColors[v].bg} ${voletColors[v].text} ${voletColors[v].border}`
                              : "border-black/10 text-slate-500 hover:bg-slate-50"
                          }`}
                        >
                          {voletLabels[v]}
                        </Link>
                      ))}
                    </div>

                    <div className="flex gap-2 text-sm border-b border-black/10">
                      {[{ key: "week", label: "Semaine" }, { key: "month", label: "Mois" }].map((t) => (
                        <Link
                          key={t.key}
                          href={`/gestion?gv=${goalVolet}&gp=${t.key}#objectifs`}
                          className={`px-4 py-2 -mb-px border-b-2 transition-colors ${
                            (t.key === "month") === isMonth
                              ? "border-slate-900 font-medium text-slate-900"
                              : "border-transparent text-slate-500 hover:text-slate-900"
                          }`}
                        >
                          {t.label}
                        </Link>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 text-sm">
                      <Link href={goalHref(goalVolet, isMonth, prevGoal)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">←</Link>
                      <Link href={goalHref(goalVolet, isMonth)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">
                        {isMonth ? "Ce mois-ci" : "Cette semaine"}
                      </Link>
                      <Link href={goalHref(goalVolet, isMonth, nextGoal)} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">→</Link>
                      <span className="text-slate-600 capitalize ml-2">{periodLabel}</span>
                    </div>

                    {goalVolet === "SALES" ? (
                      <>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          {goals.length === 0 ? (
                            <p className="text-sm text-slate-600">
                              Aucun objectif {isMonth ? "mensuel" : "hebdomadaire"} pour {voletLabels[goalVolet]}.
                            </p>
                          ) : (
                            <GoalBars goals={goals}>
                              {(g) => (
                                <form action={deleteGoal.bind(null, g.id)}>
                                  <button className="text-xs text-red-600 hover:underline">Supprimer</button>
                                </form>
                              )}
                            </GoalBars>
                          )}
                        </div>

                        <form action={createGoal} className="rounded-lg border border-black/10 p-4 flex flex-wrap gap-2 items-end">
                          <input type="hidden" name="period" value={period} />
                          <input type="hidden" name="volet" value={goalVolet} />
                          <label className="flex flex-col gap-1 text-xs flex-1 min-w-[220px]">
                            <span className="font-medium text-slate-700">
                              Objectif {isMonth ? "du mois" : "de la semaine"} ({voletLabels[goalVolet]})
                            </span>
                            <select name="metric" className={input}>
                              {metricOptions().map((m) => (
                                <option key={m.value} value={m.value}>{m.label}</option>
                              ))}
                            </select>
                          </label>
                          <label className="flex flex-col gap-1 text-xs">
                            <span className="font-medium text-slate-700">Cible</span>
                            <input type="number" name="target" min={1} defaultValue={10} required className={`${input} w-24`} />
                          </label>
                          <button className="rounded-md bg-brand text-on-brand text-sm px-4 py-2 h-[38px] hover:bg-brand-strong">Ajouter</button>
                        </form>
                      </>
                    ) : (
                      <>
                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          {freeObjectives.length === 0 ? (
                            <p className="text-sm text-slate-600">Aucun objectif pour {voletLabels[goalVolet]}.</p>
                          ) : (
                            <ul className="flex flex-col gap-2">
                              {freeObjectives.map((o) => {
                                const pColors = taskPriorityColors[o.priority];
                                return (
                                  <li key={o.id} className="rounded-md border border-black/10 bg-white p-3 flex items-start justify-between gap-3">
                                    <div className="flex flex-col gap-1">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        <span className={`font-medium ${o.done ? "line-through text-slate-400" : ""}`}>{o.name}</span>
                                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${pColors.bg} ${pColors.text}`}>
                                          {taskPriorityLabels[o.priority]}
                                        </span>
                                        {o.dueDate && (
                                          <span className="text-xs text-slate-500">{format(o.dueDate, "dd/MM/yy")}</span>
                                        )}
                                      </div>
                                      {o.description && <p className="text-sm text-slate-600">{o.description}</p>}
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <form action={toggleProductObjectiveDone.bind(null, o.id, !o.done)}>
                                        <button className="text-xs text-emerald-700 hover:underline">{o.done ? "Réouvrir" : "Fait"}</button>
                                      </form>
                                      <form action={deleteProductObjective.bind(null, o.id)}>
                                        <button className="text-xs text-red-600 hover:underline">Supprimer</button>
                                      </form>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>

                        <form action={createProductObjective} className="rounded-lg border border-black/10 p-4 flex flex-wrap gap-2 items-end">
                          <input type="hidden" name="volet" value={goalVolet} />
                          <label className="flex flex-col gap-1 text-xs flex-1 min-w-[200px]">
                            <span className="font-medium text-slate-700">Nouvel objectif ({voletLabels[goalVolet]})</span>
                            <input name="name" required placeholder="Nom de l'objectif" className={input} />
                          </label>
                          <label className="flex flex-col gap-1 text-xs flex-1 min-w-[180px]">
                            <span className="font-medium text-slate-700">Détail (optionnel)</span>
                            <input name="description" placeholder="Détail" className={input} />
                          </label>
                          <label className="flex flex-col gap-1 text-xs">
                            <span className="font-medium text-slate-700">Priorité</span>
                            <select name="priority" defaultValue="NORMAL" className={input}>
                              {taskPriorityOrder.map((p) => (
                                <option key={p} value={p}>{taskPriorityLabels[p]}</option>
                              ))}
                            </select>
                          </label>
                          <label className="flex flex-col gap-1 text-xs">
                            <span className="font-medium text-slate-700">Date de fin</span>
                            <input type="date" name="dueDate" className={input} />
                          </label>
                          <button className="rounded-md bg-brand text-on-brand text-sm px-4 py-2 h-[38px] hover:bg-brand-strong">Ajouter</button>
                        </form>
                      </>
                    )}
                  </section>
          ),
          automatisations: (
            <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4 max-w-3xl">
              <div>
                <h2 className="font-medium text-lg">Automatisations</h2>
                <p className="text-sm text-slate-600 mt-1">
                  « Quand… alors… » : le CRM enchaîne seul la suite d&apos;un évènement. Chaque automatisation laisse une note sur la fiche concernée.
                  Exemples : quand une démo est faite, créer la tâche « Envoyer la proposition » le lendemain ; quand un deal est signé, prévenir l&apos;équipe.
                </p>
              </div>
              <ul className="flex flex-col gap-2">
                {rules.map((r) => (
                  <li key={r.id} className={`flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm ${r.enabled ? "border-slate-200" : "border-dashed border-slate-300 text-slate-500"}`}>
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      <span className="block">
                        Quand {triggerLabel(r.trigger, r.value)}, alors {actionLabel(r.action, r.params as RuleParams, users)}.
                      </span>
                      <span className="block text-xs text-slate-500">
                        {r.runs ? `${r.runs} exécution(s), la dernière le ${format(r.lastRunAt!, "d MMM 'à' HH:mm", { locale: fr })}` : "Pas encore exécutée"}
                      </span>
                    </span>
                    <form action={setRuleEnabled.bind(null, r.id, !r.enabled)}>
                      <button className="text-xs font-semibold text-blue-800 hover:underline">{r.enabled ? "Mettre en pause" : "Réactiver"}</button>
                    </form>
                    <form action={deleteRule.bind(null, r.id)}>
                      <button className="text-xs text-red-600 hover:underline">Supprimer</button>
                    </form>
                  </li>
                ))}
                {rules.length === 0 && <li className="text-sm text-slate-500">Aucune automatisation pour le moment.</li>}
              </ul>
              <RuleForm
                triggers={TRIGGER_OPTIONS.map((o) => ({ value: `${o.trigger}|${o.value ?? ""}`, label: o.label }))}
                actions={Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label }))}
                taskTypes={RULE_TASKS.map((t) => ({ value: t, label: calendarEntryTypeLabels[t] }))}
                statuses={RULE_STATUSES.map((s) => ({ value: s, label: pipelineStatusLabels[s] }))}
                users={users.map((u) => ({ value: u.id, label: u.displayName }))}
              />
            </section>
          ),
          idees: (
                  isBalthazar ? (
                    <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-3">
                      <h2 className="font-medium text-lg">Idées CRM</h2>
                      {suggestions.length === 0 ? (
                        <p className="text-sm text-slate-500">Rien pour l&apos;instant.</p>
                      ) : (
                        <ul className="flex flex-col gap-2">
                          {suggestions.map((s) => (
                            <li key={s.id} className="rounded-md border border-black/10 bg-slate-50 p-3 flex items-start justify-between gap-3 text-sm">
                              <div>
                                <p className="text-slate-800 whitespace-pre-wrap">{s.content}</p>
                                <p className="text-xs text-slate-500 mt-1">
                                  {s.authorName ?? "Anonyme"} · {format(s.createdAt, "d MMM 'à' HH:mm", { locale: fr })}
                                </p>
                              </div>
                              <form action={deleteCrmSuggestion.bind(null, s.id)}>
                                <button className="text-red-600 text-xs hover:underline shrink-0">Supprimer</button>
                              </form>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  ) : null
          ),
          modeles: (
                  <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
                    <h2 className="font-medium text-lg">Modèles</h2>

                    <div className="flex gap-2 flex-wrap">
                      {voletOrder.map((v) => (
                        <Link
                          key={v}
                          href={templateHref(v, activeChannel.key)}
                          className={`px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
                            v === templateVolet
                              ? `${voletColors[v].bg} ${voletColors[v].text} ${voletColors[v].border}`
                              : "border-black/10 text-slate-500 hover:bg-slate-50"
                          }`}
                        >
                          {voletLabels[v]}
                        </Link>
                      ))}
                    </div>

                    <div className="flex gap-2 overflow-x-auto text-sm border-b border-black/10">
                      {channels.map((c) => {
                        const n = templateCounts.filter((x) => x.channel === c.key && x.volet === templateVolet).reduce((s, x) => s + x._count, 0);
                        return (
                          <Link
                            key={c.key}
                            href={templateHref(templateVolet, c.key)}
                            className={`px-4 py-2 -mb-px border-b-2 transition-colors ${
                              c.key === activeChannel.key
                                ? "border-slate-900 font-medium text-slate-900"
                                : "border-transparent text-slate-500 hover:text-slate-900"
                            }`}
                          >
                            {c.label} <span className="text-xs text-slate-400">({n})</span>
                          </Link>
                        );
                      })}
                    </div>

                    <p className="text-sm text-slate-500">{activeChannel.hint}</p>

                    <nav className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Tier des modèles" data-testid="template-tiers">
                      {[...TIERS, "ALL" as const].map((k) => {
                        const n = templates.filter((t) => (k === "ALL" ? !t.tiers.length : t.tiers.includes(k))).length;
                        return (
                          <Link
                            key={k}
                            href={templateHref(templateVolet, activeChannel.key, k)}
                            aria-current={k === templateTier ? "page" : undefined}
                            className={`rounded-lg border px-3 py-2 transition-colors ${k === templateTier ? "border-slate-900 bg-slate-100" : "border-slate-200 hover:border-slate-400"}`}
                          >
                            <span className="flex items-center gap-2 text-sm">
                              {k === "ALL" ? <span className="font-semibold">Communs</span> : <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${TIER_COLORS[k]}`}>{TIER_NAMES[k]}</span>}
                              <span className="ml-auto text-xs text-slate-400">{n}</span>
                            </span>
                            <span className="mt-0.5 block text-xs text-slate-500">{k === "ALL" ? "Sans Tier, pour tous" : TIER_LABELS[k]}</span>
                          </Link>
                        );
                      })}
                    </nav>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-xs text-slate-500">
                        {templateTier === "ALL"
                          ? "Modèles sans Tier : proposés aux fiches sans Tier, et à toute fiche dont le Tier n'a pas de modèle à l'étape."
                          : `Proposés d'office aux fiches ${TIER_NAMES[templateTier]}, avant les modèles communs. Les étapes sont celles du schéma ${TIER_NAMES[templateTier]}, dans l'ordre.`}
                      </p>
                      <a
                        href={`/gestion/modeles/pdf?tc=${activeChannel.key}&tv=${templateVolet}&download=1`}
                        className={btn("secondary", "sm")}
                        title={`Tous les modèles ${activeChannel.label} ${voletLabels[templateVolet]}, une page par Tier, rangés par étape`}
                        data-testid="templates-pdf"
                      >
                        <FileDown aria-hidden className="h-4 w-4" />
                        Exporter en PDF
                      </a>
                    </div>

                    <details open={!!newStage || undefined} className="rounded-lg border border-dashed border-slate-300 p-3">
                      <summary className="cursor-pointer text-sm font-semibold text-slate-900">
                        + Nouveau modèle {templateTier === "ALL" ? "commun" : TIER_NAMES[templateTier]}
                        {newStage ? ` · ${stageTitle(newStage)}` : ""}
                      </summary>
                      <div className="mt-3">
                        <TemplateForm
                          key={`${activeChannel.key}-${templateTier}-${newStage?.key ?? ""}`}
                          action={createEmailTemplate}
                          channel={activeChannel.key}
                          volet={templateVolet}
                          stage={newStage?.key ?? null}
                          tiers={templateTier === "ALL" ? [] : [templateTier]}
                          sample={sampleVars}
                          placeholder={
                            activeChannel.key === "CALL"
                              ? "Bonjour, [Mon prénom] de Parcel. Je souhaiterais parler à [Nom prospect]…"
                              : activeChannel.key === "WHATSAPP"
                                ? "Bonjour [Prénom], c'est [Mon prénom] de Parcel. J'ai essayé de vous joindre hier au sujet de [Entreprise]…"
                                : "Bonjour [Prénom],\n\nJ'ai découvert [Entreprise]…\n\n[Signature]"
                          }
                          help={
                            <p className="text-xs text-slate-500">
                              Personnalisation automatique : écris entre crochets, remplacé par les infos de la fiche client —{" "}
                              {TEMPLATE_HELP.map((v) => (
                                <code key={v} className="mr-1.5 rounded bg-slate-100 px-1 text-slate-700">{v}</code>
                              ))}
                              Un crochet sans info sur la fiche reste surligné en orange pour le compléter.
                            </p>
                          }
                        />
                      </div>
                    </details>

                    {templateGroups.map((g) =>
                      g.stage || g.items.length ? (
                        <div key={g.stage ?? "none"} className="flex flex-col gap-2" data-template-stage={g.stage ?? "none"}>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-black/10 pb-1">
                            <h3 className="font-semibold">
                              {g.title}
                              {g.day !== null && <span className="ml-2 text-xs font-normal text-slate-400">{g.day ? `J+${g.day}` : "J0"}</span>}
                              <span className="ml-2 text-xs font-normal text-slate-400">· {g.items.length}</span>
                            </h3>
                            {g.stage ? (
                              <Link href={templateHref(templateVolet, activeChannel.key, templateTier, g.stage)} className="text-xs text-blue-900 hover:underline">
                                + Ajouter à cette étape
                              </Link>
                            ) : (
                              <span className="text-xs text-slate-400">Choisis son étape avec « Modifier » pour qu&apos;il soit proposé d&apos;office.</span>
                            )}
                          </div>
                          {g.items.length ? (
                            <ul className="flex flex-col gap-2">
                              {g.items.map((t) => (
                                <li key={t.id} className="rounded-lg border border-black/10 p-3 text-sm">
                                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                                    <span className="font-medium">
                                      {t.name}
                                      {favoriteTemplate === t.id && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">★ Favori</span>}
                                      {/* Le Tier de l'onglet n'est pas répété : seuls les autres ciblages s'affichent. */}
                                      {targetLabel(templateTier !== "ALL" && t.tiers.length === 1 ? { ...t, tiers: [] } : t) && (
                                        <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-900 ring-1 ring-inset ring-blue-200" title="Proposé d'office pour ces contacts (Modifier pour changer)">
                                          Pour : {targetLabel(templateTier !== "ALL" && t.tiers.length === 1 ? { ...t, tiers: [] } : t)}
                                        </span>
                                      )}
                                    </span>
                                    <div className="flex items-center gap-4">
                                      {activeChannel.key === "EMAIL" && (
                                        <form action={async () => { "use server"; await toggleFavoriteTemplate(t.id); }}>
                                          <button
                                            className={`text-xs hover:underline ${favoriteTemplate === t.id ? "text-amber-700" : "text-slate-500"}`}
                                            title={favoriteTemplate === t.id ? "Retirer des favoris" : "Proposer ce modèle par défaut pour mes nouveaux mails"}
                                          >
                                            {favoriteTemplate === t.id ? "★ Retirer le favori" : "☆ Mettre en favori"}
                                          </button>
                                        </form>
                                      )}
                                      <TemplateEditButton template={{ id: t.id, name: t.name, subject: t.subject, body: t.body, roles: t.roles, cms: t.cms, sectors: t.sectors, tiers: t.tiers, stage: t.stage }} channel={activeChannel.key} previewVars={sampleVars} />
                                      <form action={deleteEmailTemplate.bind(null, t.id)}>
                                        <button className="text-red-600 text-xs hover:underline">Supprimer</button>
                                      </form>
                                    </div>
                                  </div>
                                  {t.subject && <p className="mt-1 truncate text-slate-500">Objet : {t.subject}</p>}
                                  {/* Aperçu sur deux lignes, sauts de ligne aplatis : on lit le début du message, pas seulement « Bonjour [Prénom], ». */}
                                  <p className="mt-1 line-clamp-2 text-slate-600">{t.body.replace(/\s*\n\s*/g, " ")}</p>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-xs text-slate-400">
                              {templateTier === "ALL" ? "Aucun modèle commun à cette étape." : `Aucun modèle ${TIER_NAMES[templateTier]} à cette étape : le CRM prend un modèle commun.`}
                            </p>
                          )}
                        </div>
                      ) : null
                    )}

                    {activeChannel.key === "EMAIL" && (
                      <details open={!!subjectTest.running || undefined} className="rounded-lg border border-blue-200 bg-blue-50/50 p-4">
                        <summary className="cursor-pointer font-medium">
                          Test d’objets{subjectTest.running ? ` · en cours sur « ${subjectTest.running.templateName} »` : ""}
                        </summary>
                        <div className="mt-3 flex flex-col gap-3">
                          <p className="text-xs text-slate-500">
                            Jusqu’à 3 objets, tirés au hasard à chaque mail préparé avec le modèle choisi. Le vendredi, le rapport de la semaine compare les taux de
                            réponse ; dès {MIN_SENT_TO_DECIDE} envois, l’objet gagnant devient l’objet du modèle (sinon le test continue une semaine de plus).
                          </p>
                        {subjectTest.running && subjectStats ? (
                          <>
                            <p className="text-sm text-slate-700">
                              Modèle « {subjectTest.running.templateName} » · depuis le {format(new Date(subjectTest.running.startedAt), "d MMMM", { locale: fr })} ·{" "}
                              {subjectStats.reduce((n, s) => n + s.sent, 0)}/{MIN_SENT_TO_DECIDE} envois
                            </p>
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="text-left text-xs text-slate-500">
                                  <th className="py-1 font-medium">Objet</th>
                                  <th className="font-medium">Envois</th>
                                  <th className="font-medium">Réponses</th>
                                  <th className="font-medium">Taux</th>
                                  <th />
                                </tr>
                              </thead>
                              <tbody>
                                {subjectStats.map((s, i) => (
                                  <tr key={i} className={`border-t border-black/5 ${i === bestIndex(subjectStats) && s.sent ? "font-semibold" : ""}`}>
                                    <td className="py-1.5 pr-3">{s.subject}</td>
                                    <td>{s.sent}</td>
                                    <td>{s.replies}</td>
                                    <td>{pct(s.rate)}</td>
                                    <td className="text-right">
                                      <form action={stopSubjectTestAction.bind(null, i)}>
                                        <button className="text-xs text-blue-900 hover:underline" title="Arrêter le test et garder cet objet pour le modèle">Garder celui-ci</button>
                                      </form>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            <form action={stopSubjectTestAction.bind(null, null)}>
                              <button className="text-xs text-slate-500 hover:underline">Arrêter le test sans changer l’objet du modèle</button>
                            </form>
                          </>
                        ) : templates.length ? (
                          <form action={startSubjectTestAction} className="flex flex-col gap-2">
                            <select name="templateId" required defaultValue={favoriteTemplate && templates.some((t) => t.id === favoriteTemplate) ? favoriteTemplate : templates[0].id} className="rounded-md bg-white text-slate-900 placeholder:text-slate-400 border border-black/10 px-3 py-2 text-sm">
                              {templates.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                            <input name="subject1" required placeholder="Objet A — ex. [Entreprise] × Parcel" className="rounded-md bg-white text-slate-900 placeholder:text-slate-400 border border-black/10 px-3 py-2 text-sm" />
                            <input name="subject2" required placeholder="Objet B" className="rounded-md bg-white text-slate-900 placeholder:text-slate-400 border border-black/10 px-3 py-2 text-sm" />
                            <input name="subject3" placeholder="Objet C (facultatif)" className="rounded-md bg-white text-slate-900 placeholder:text-slate-400 border border-black/10 px-3 py-2 text-sm" />
                            <button className="self-start rounded-md bg-brand px-4 py-2 text-sm font-semibold text-on-brand hover:bg-brand-strong">Lancer le test</button>
                          </form>
                        ) : (
                          <p className="text-sm text-slate-500">Crée d’abord un modèle de mail.</p>
                        )}
                        {subjectTest.last && (
                          <p className="text-xs text-slate-500">
                            Dernier test ({format(new Date(subjectTest.last.endedAt), "d MMMM", { locale: fr })}{subjectTest.last.auto ? ", décidé automatiquement" : ""}) : « {subjectTest.last.winner} » gardé pour « {subjectTest.last.templateName} ».
                          </p>
                        )}
                        </div>
                      </details>
                    )}
                  </section>
          ),
          "pain-points": <PainGridEditor grid={painGrid} sectors={sectorOptions} />,
          signature: (
            <SignatureSettings
              signature={{ enabled: mySignature.enabled, text: mySignature.text, imageWidth: mySignature.imageWidth, layout: mySignature.layout, bigName: mySignature.bigName }}
              image={sigImage ? { id: sigImage.id, filename: sigImage.filename, size: sigImage.size } : null}
              documents={myDocuments.map((d) => ({ id: d.id, filename: d.filename, size: d.size, autoAttach: d.autoAttach }))}
            />
          ),
          variables: (
                  <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
                    <h2 className="font-medium text-lg">Mes variables</h2>
                    <p className="text-sm text-slate-500">
                      Tes propres informations à insérer dans les modèles, pour que les brouillons de mail arrivent complets : un modèle qui contient{" "}
                      <code className="rounded bg-slate-100 px-1 text-slate-700">[Lien Calendly]</code> ou{" "}
                      <code className="rounded bg-slate-100 px-1 text-slate-700">[Signature]</code> les remplit avec ce que tu saisis ici (une variable
                      « Signature » remplace ton simple nom). Propre à ton compte.
                    </p>
                    <form action={saveMyVar} className="flex flex-col gap-2 rounded-lg border border-black/10 p-4">
                      <input name="name" required maxLength={40} placeholder="Nom de la variable (ex : Lien Calendly)" className={input} />
                      <textarea name="value" required rows={3} placeholder="Valeur (ex : https://calendly.com/toi/demo)" className={input} />
                      <button className="self-start rounded-md bg-brand text-on-brand text-sm px-4 py-2 hover:bg-brand-strong">Enregistrer la variable</button>
                    </form>
                    <ul className="flex flex-col gap-2">
                      {Object.entries(myVars).map(([name, value]) => (
                        <li key={name} className="rounded-lg border border-black/10 p-3 text-sm flex items-start justify-between gap-3">
                          <div>
                            <code className="rounded bg-slate-100 px-1 text-slate-700">[{name}]</code>
                            <p className="whitespace-pre-wrap text-slate-700 mt-1">{value}</p>
                          </div>
                          <form action={deleteMyVar.bind(null, name)}>
                            <button className="text-red-600 text-xs hover:underline">Supprimer</button>
                          </form>
                        </li>
                      ))}
                      {Object.keys(myVars).length === 0 && <p className="text-sm text-slate-500">Aucune variable personnelle pour l&apos;instant.</p>}
                    </ul>
                  </section>
          ),
          repartition: (
                  <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-4">
                    <h2 className="font-medium text-lg">Répartition des utilisateurs</h2>
                    <ul className="flex flex-col gap-2">
                      {users.map((u) => (
                        <li key={u.id} className="flex items-center justify-between gap-3 rounded-md border border-black/10 px-4 py-2.5 text-sm flex-wrap">
                          <span className="font-medium">
                            {u.displayName}
                            {u.role === "RESTRICTED" && (
                              <span className="ml-2 rounded-full bg-slate-100 text-slate-600 text-[11px] px-2 py-0.5 align-middle">Accès restreint</span>
                            )}
                            {!u.prospects && (
                              <span className="ml-2 rounded-full bg-slate-100 text-slate-600 text-[11px] px-2 py-0.5 align-middle">Ne prospecte pas</span>
                            )}
                          </span>
                          <div className="flex items-center gap-2 flex-wrap">
                            <form action={updateUserVolet.bind(null, u.id)} className="flex items-center gap-2">
                              <select name="volet" defaultValue={u.volet ?? ""} className={input}>
                                <option value="">— Non assigné —</option>
                                {voletOrder.map((v) => (
                                  <option key={v} value={v}>{voletLabels[v]}</option>
                                ))}
                              </select>
                              <button className="rounded-md border border-black/15 px-3 py-1.5 text-xs hover:bg-slate-50">Enregistrer</button>
                            </form>
                            <form action={updateUserEmail.bind(null, u.id)} className="flex items-center gap-2">
                              <input name="email" type="email" defaultValue={u.email ?? ""} placeholder="Email (rapport hebdo)" className={`${input} w-48`} />
                              <button className="rounded-md border border-black/15 px-3 py-1.5 text-xs hover:bg-slate-50">Enregistrer</button>
                            </form>
                          </div>
                        </li>
                      ))}
                      {users.length === 0 && <p className="text-sm text-slate-500">Aucun utilisateur.</p>}
                    </ul>

                    <form action={createUser} className="rounded-lg border border-black/10 p-4 flex flex-wrap gap-2 items-end">
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="font-medium text-slate-700">Prénom</span>
                        <input name="displayName" required placeholder="Prénom" className={input} />
                      </label>
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="font-medium text-slate-700">Mot de passe</span>
                        <input name="password" type="password" required minLength={4} placeholder="4 caractères min." className={input} />
                      </label>
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="font-medium text-slate-700">Email (optionnel)</span>
                        <input name="email" type="email" placeholder="Pour le rapport hebdo" className={input} />
                      </label>
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="font-medium text-slate-700">Type de compte</span>
                        <select name="role" defaultValue="RESTRICTED" className={input}>
                          <option value="RESTRICTED">Accès restreint</option>
                          <option value="ADMIN">Accès complet</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1 text-xs">
                        <span className="font-medium text-slate-700">Pôle</span>
                        <select name="volet" defaultValue="" className={input}>
                          <option value="">— Non assigné —</option>
                          {voletOrder.map((v) => (
                            <option key={v} value={v}>{voletLabels[v]}</option>
                          ))}
                        </select>
                      </label>
                      <button className="rounded-md bg-brand text-on-brand text-sm px-4 py-2 h-[38px] hover:bg-brand-strong">Ajouter un utilisateur</button>
                    </form>
                  </section>
          ),
        }}
      />
    </div>
  );
}

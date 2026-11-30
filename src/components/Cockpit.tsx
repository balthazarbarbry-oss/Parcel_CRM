"use client";

import Link from "next/link";
import { FavoriteStar } from "@/components/FavoriteStar";
import { linksToText, textToHtml } from "@/lib/mailHtml";
import { MailComposer, type MailRequest } from "@/components/MailComposer";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import {
  addProspectContact,
  createContact,
  fillProspectQueue,
  logExpressAction,
  postponeEntry,
  skipEntry,
  recordProspectOutcome,
  switchEntryContact,
  undoProspectAction,
  updateContact,
} from "@/app/actions";
import {
  CHANNEL_GOTO,
  CHANNEL_IN_TEXT,
  CHANNEL_LABELS,
  LINKEDIN_REQUEST_NOTE,
  DOCS_NOTE,
  WANTS_MAIL_NOTE,
  OUTCOMES,
  isReplyTask,
  outcomesForTask,
  type ActionResult,
  type Channel,
  type ExpressKind,
  type NextStep,
  type OutcomeDef,
  type UndoToken,
} from "@/lib/outcomes";
import { NextStepsBar, serializeSteps } from "@/components/NextSteps";
import { AiMailButton } from "@/components/AiMailButton";
import { isMobileNumber, phonesOf, whatsappUrl } from "@/lib/contactPlan";
import { LinkedText } from "@/components/LinkedText";
import { OutcomeForm, OutcomeGrid } from "@/components/OutcomePicker";
import { RelevanceSelect } from "@/components/RelevanceSelect";
import { CallStatsBar } from "@/components/CallStatsBar";
import type { CallStats } from "@/lib/prospectQueue";
import { LastCompaniesLink } from "@/components/CompaniesListMemory";
import { CmsSelect } from "@/components/CmsSelect";
import { fillTemplate, fillTemplateNodes, lastTouchOf, templateVarsFrom } from "@/lib/templateVars";
import { mailPain, type CompanyPain, type PainNode } from "@/lib/painPoints";
import { gmailComposeUrl } from "@/lib/gmailCompose";
import { shortRevenue, shortUrl, errorText } from "@/lib/format";
import { FAMILY_PATTERN, isStageStatus, playFor, type StageOutcomeDef } from "@/lib/stagePlaybook";
import { TemplateEditDialog } from "@/components/TemplateEditDialog";
import { localDay } from "@/lib/dates";
import { mailKindLabel, mailRank } from "@/lib/mailKind";
import { ROLE_LABELS, roleFamilyOf } from "@/lib/rolePitch";
import { AFTER_CALL_PATTERN, bestTemplate, forTier, targetLabel } from "@/lib/templateTarget";
import { TIERS, TIER_LABELS, TIER_NAMES } from "@/lib/tierRules";
import { ChevronDown } from "lucide-react";
import type { PitchVars } from "@/lib/pitchTypes";
import { PersonalizeButton } from "@/components/PersonalizeButton";
import { isCycleStage, stageLabel, stageLabelsBack, stageNamePattern } from "@/lib/salesCycle";
import { DOCS_TEMPLATE_ID, WHATSAPP_TEMPLATE_ID } from "@/lib/stageTemplates";
import { LinkedinIcon, MailIcon, PhoneIcon, SmsIcon, VideoIcon, WhatsappIcon } from "@/components/ChannelIcons";
import { COCKPIT_CMS, COCKPIT_RELEVANCE, cockpitFilterQuery, type CockpitFilters, type CockpitRelevance } from "@/lib/cockpitFilters";
import {
  companyCmsLabels,
  companyRelevanceLabels,
  interactionTypeLabels,
  type StatusKey,
} from "@/lib/labels";
import type { CalendarEntryType, CompanyCms, CompanyRelevance, InteractionType, PipelineStatus } from "@/generated/prisma";

export type CockpitContact = {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  email2: string | null;
  phone: string | null;
  phone2: string | null;
  linkedin: string | null;
  isDecisionMaker: boolean;
};

export type CockpitItem = {
  id: string;
  type: CalendarEntryType;
  followUpNumber: number;
  /** Étape du cycle de vente (« Cold call 2 », « Mail 1 »…) ; null hors cycle (LinkedIn, clients). */
  stage: string | null;
  overdue: boolean;
  date: string;
  notes: string | null;
  /** Canaux par lesquels l'entreprise a déjà été contactée, et son étape dans la pipe : ils situent la tâche (premier contact ou suite). */
  contacted: Channel[];
  companyStatus: PipelineStatus;
  company: {
    id: string;
    name: string;
    legalName: string | null;
    website: string | null;
    sector: string | null;
    city: string | null;
    size: string | null;
    score: number | null;
    siren: string | null;
    revenue: number | null;
    /** Résultat net (annuaire sans CA publié) : affiché à la place du CA. */
    netIncome: number | null;
    productCount: number | null;
    avgPrice: number | null;
    monthlyVisits: number | null;
    linkedin: string | null;
    instagram: string | null;
    status: PipelineStatus;
    /** Statut affiché : calculé pour un prospect (à contacter, à appeler, les deux, sans statut). */
    statusKey: StatusKey;
    relevance: CompanyRelevance | null;
    /** Niveau de prospection (A, B, C ; null : pas encore calculé). */
    tier: string | null;
    cms: CompanyCms | null;
    /** Démo de Parcel sur leur catalogue (variable [Lien démo]). */
    demoUrl: string | null;
    /** Personnalisation écrite par l'IA d'après le site ([Univers], [Catégorie], [Cas d'usage]…). */
    pitch: PitchVars;
    /** Concurrents déjà en place (Ask Dialog, iAdvize…). */
    competitors: string[];
    notes: string | null;
    /** Pain points : segment de la grille et problèmes retenus sur la fiche (variables [Problème], [Apport Parcel]…). */
    painSegmentId: string | null;
    painPoints: CompanyPain[];
  };
  contact: CockpitContact | null;
  others: (CockpitContact & { stopped: boolean; /** Arrêté sur le canal de la file (pas de « Cibler »). */ stoppedHere: boolean })[];
  /** `who` : qui a fait l'action, toujours renseigné (personne de l'équipe, « X (prospect) » ou « CRM (automatique) »). */
  history: { id: string; date: string; contactId?: string | null; type: InteractionType; subject: string | null; content: string; who: string }[];
};

type Template = { id: string; name: string; subject: string; body: string; roles?: string[]; cms?: string[]; sectors?: string[]; tiers?: string[]; stage?: string | null };

const CELEBRATE: Record<string, string> = { INTERESTED: "Démo décrochée !", ST_REVIVED: "Il revient : démo planifiée !", ST_DEPLOYED: "Déployé !", ST_PILOT_1: "Pilote lancé !", ST_DEMO_DONE: "Démo faite !" };
type Toast = { ok: boolean; text: string; undo?: boolean; meetLink?: string | null };
type LastAction = { token: UndoToken; restoreId?: string; companyName: string };

const EXPRESS_TONE = "bg-white text-slate-800 ring-1 ring-inset ring-slate-200 hover:bg-slate-50";
const pill = "pill-mono inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold";
const expressBtn = "inline-flex items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors";
const field = "rounded-md border border-black/15 bg-white px-3 py-2 text-sm";

const cleanUrl = shortUrl;
/** Libellé d'un échange de l'historique : « Réponse », le canal (LinkedIn, WhatsApp, SMS), sinon le type (Appel, Email…). */
const exchangeLabel = (h: { type: InteractionType; subject: string | null }) =>
  h.subject === "Réponse reçue" ? "Réponse" : h.subject && ["LinkedIn", "WhatsApp", "SMS"].includes(h.subject) ? h.subject : interactionTypeLabels[h.type];
const euros = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;

function defaultTemplateId(templates: Template[], followUp: number, linkedinRequest = false, favorite: string | null = null) {
  // ★ Modèle favori : par défaut pour un nouveau mail (une relance garde le modèle de relance).
  if (favorite && followUp === 0 && !linkedinRequest && templates.some((t) => t.id === favorite)) return favorite;
  const pattern = linkedinRequest ? /demande|connexion|invitation/i : followUp > 0 ? /relance/i : /premier|contact/i;
  return templates.find((t) => pattern.test(t.name))?.id ?? templates.find((t) => /premier|contact/i.test(t.name))?.id ?? templates[0]?.id ?? "";
}

function isTyping(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

function copyText(text: string) {
  // Message avec des liens de modèle « [texte](https://…) » : copié aussi en mise en forme, pour qu'une fois collé dans Gmail la phrase reste
  // cliquable (et « texte : adresse » là où seul le texte est accepté).
  if (/\]\(https?:\/\/|\*[^*\n]+\*/.test(text) && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
    const item = new ClipboardItem({
      "text/html": new Blob([textToHtml(text)], { type: "text/html" }),
      "text/plain": new Blob([linksToText(text)], { type: "text/plain" }),
    });
    navigator.clipboard.write([item]).catch(() => navigator.clipboard?.writeText(linksToText(text)).catch(() => {}));
    return;
  }
  navigator.clipboard?.writeText(text).catch(() => {});
}

type MailSync = { status: string; message?: string; changed: boolean; details: string[] };
async function postMailSync(force: boolean): Promise<MailSync> {
  const res = await fetch("/api/mail/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ force }) });
  return (await res.json()) as MailSync;
}

const AUTODIAL_KEY = "cockpit.autodial";
function subscribeAutoDial(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(AUTODIAL_KEY, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(AUTODIAL_KEY, cb);
  };
}
function readAutoDial() {
  try {
    return localStorage.getItem(AUTODIAL_KEY) === "1";
  } catch {
    return false;
  }
}
function writeAutoDial(v: boolean) {
  try {
    localStorage.setItem(AUTODIAL_KEY, v ? "1" : "0");
  } catch {}
  window.dispatchEvent(new Event(AUTODIAL_KEY));
}

export function Cockpit({
  channel,
  who,
  canSeeAll,
  counts,
  items,
  templates,
  googleReady,
  meName,
  gmailAccountEmail,
  mailDrafts,
  myVars,
  painGrid = [],
  favoriteTemplateId = null,
  session,
  unratedHidden = 0,
  basePath = "/prospecter",
  mode = "prospect",
  day = null,
  laterDay = null,
  subNav = null,
  extraFilters = null,
  callStats = null,
  hideCmsFilter = false,
  owner = null,
  filters = { cms: null, rel: [], tier: null },
}: {
  /** Objectif du jour (page Semaine) : appels et mails à faire aujourd'hui, et déjà faits ce matin. */
  /** Plateforme et pertinence choisies pour la session (vides = tout). */
  filters?: CockpitFilters;
  /** Jour choisi depuis « Aujourd'hui » (yyyy-MM-dd) quand ce n'est pas aujourd'hui : la file va jusqu'à ce jour. */
  day?: string | null;
  /** Session d'un jour à venir : ses étapes ne s'ouvrent que ce jour-là (le cycle ne s'avance jamais) ; la file montre aujourd'hui. */
  laterDay?: string | null;
  /** Sous-navigation sous l'en-tête (Mails : étapes Mail 1, Relance 1…). */
  subNav?: React.ReactNode;
  /** Prospecter : appels, discussions et réponses positives du jour (barre de stats en bas, avec la session en cours). */
  callStats?: CallStats | null;
  /** Menus de filtre en tête de la barre des filtres (Mails : secteur et plateforme, qui gardent l'étape choisie). */
  extraFilters?: React.ReactNode;
  /** La plateforme vient d'`extraFilters` : pas de second menu « Plateforme ». */
  hideCmsFilter?: boolean;
  /** File d'un collègue précis (id), quand « Aujourd'hui » était filtré sur lui. */
  owner?: string | null;
  /** Page d'où le cockpit est servi (« Prospecter » ou « Suivre ») et ce qu'il traite : prospects, ou clients en suivi (démo et après). */
  basePath?: string;
  mode?: "prospect" | "follow";
  channel: Channel;
  who: "me" | "all";
  canSeeAll: boolean;
  counts: Record<Channel, number>;
  /** Tâches du jour d'entreprises « non classifiées », laissées hors de la file (à classer dans Tri). */
  unratedHidden?: number;
  /** Points déjà gagnés aujourd'hui et série de jours (« Ma journée ») : le cockpit continue le compte. */
  items: CockpitItem[];
  templates: Record<Channel, Template[]>;
  googleReady: boolean;
  meName: string;
  gmailAccountEmail: string | null;
  /** Gmail connecté avec les droits nécessaires : le bouton Mail crée un vrai brouillon (et l'envoi est détecté). */
  mailDrafts: boolean;
  /** Variables personnelles de l'utilisateur pour les modèles (Gestion › Mes variables). */
  myVars: Record<string, string>;
  /** Grille des pain points (Gestion › Pain points) : le problème du secteur mis en avant dans les modèles. */
  painGrid?: PainNode[];
  /** ★ Modèle de mail favori de l'utilisateur. */
  favoriteTemplateId?: string | null;
  /** Session lancée depuis la liste des entreprises : seules ces entreprises sont dans la file. */
  session: { id: string; total: number; skipped: { name: string; reason: string }[]; fromLists?: boolean } | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set());
  const [skipped, setSkipped] = useState<string[]>([]);
  const [processed, setProcessed] = useState(0);
  // Entreprise qu'on vient de traiter : ses autres tâches (autre contact…) passent derrière, la fiche suivante est toujours une autre entreprise.
  const [lastCompanyId, setLastCompanyId] = useState<string | null>(null);
  // Une démo décrochée (ou un pilote, un déploiement) se fête d'un message à l'écran.
  const [celebration, setCelebration] = useState<{ id: number; text: string } | null>(null);
  const fxSeq = useRef(0);
  const [active, setActive] = useState<OutcomeDef | null>(null);
  const [note, setNote] = useState("");
  // Écrans de moins de 1280 px : la note, les suites et « Passer » se déplient depuis la carte des résultats (au-delà, tout est visible).
  const [moreOpen, setMoreOpen] = useState(false);
  const [steps, setSteps] = useState<NextStep[]>([]);
  const [templateChoice, setTemplateChoice] = useState<string | null>(null);
  const [editingTemplate, setEditingTemplate] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [lastAction, setLastAction] = useState<LastAction | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [expressPending, setExpressPending] = useState<{ kind: ExpressKind; label: string } | null>(null);
  const [composer, setComposer] = useState<MailRequest | null>(null);
  const [editingContact, setEditingContact] = useState(false);
  const [addingContact, setAddingContact] = useState(false);
  const [fillCount, setFillCount] = useState(channel === "CALL" ? 15 : 20);
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const autoDial = useSyncExternalStore(subscribeAutoDial, readAutoDial, () => false);
  const formRef = useRef<HTMLFormElement>(null);
  const dialArmed = useRef(false);

  const demoDef = OUTCOMES[channel].find((o) => o.input === "demo")!;

  const queue = useMemo(() => {
    const open = items.filter((i) => !doneIds.has(i.id));
    const rank = (id: string) => skipped.indexOf(id);
    const again = (i: CockpitItem) => Number(!!lastCompanyId && i.company.id === lastCompanyId);
    return [...open].sort((a, b) => again(a) - again(b) || rank(a.id) - rank(b.id));
  }, [items, doneIds, skipped, lastCompanyId]);
  const current = queue[0] ?? null;
  const replyTask = !!current && isReplyTask(current.notes);
  const outcomes = outcomesForTask(channel, current?.notes, current?.company.status, current?.company.tier);
  const replyText = replyTask ? current?.history.find((h) => h.content.startsWith("Réponse reçue de"))?.content ?? null : null;

  const vars = templateVarsFrom({
    contactName: current?.contact?.name,
    contactRole: current?.contact?.role,
    contactEmail: current?.contact?.email,
    contactPhone: current?.contact?.phone,
    companyName: current?.company.name ?? "",
    city: current?.company.city,
    sector: current?.company.sector,
    website: current?.company.website,
    productCount: current?.company.productCount,
    cms: current?.company.cms ? companyCmsLabels[current.company.cms] : null,
    competitors: current?.company.competitors,
    demoUrl: current?.company.demoUrl,
    pitch: current?.company.pitch,
    // Problème du secteur : un autre à chaque relance (Mail 1, Relance 1…), choisi selon la fonction du contact.
    pain: current ? mailPain(painGrid, current.company, roleFamilyOf(current.contact?.role), current.followUpNumber) : null,
    // Le contact précédent avec cette personne, sur n'importe quel canal : les relances le citent ([Fil rouge]).
    lastTouch: current ? lastTouchOf(current.history, current.contact?.id) : null,
    meName,
    custom: myVars,
  });
  // Clients en suivi : le modèle proposé est celui de l'étape (confirmation de démo, relance de proposition…), avec les modèles par défaut du CRM
  // de cette étape à défaut des tiens.
  const stagePlay = current && isStageStatus(current.company.status) ? playFor(current.company.status, channel, true) : null;
  const stageFamily = stagePlay?.family ?? null;
  const stageFamilies = stagePlay ? [stagePlay.family, ...(stagePlay.also ?? [])] : [];
  // Tâche « envoyer la documentation » (appel intéressé sans démo) : le modèle de documentation (le tien, sinon celui du CRM) est proposé.
  const docsTask = channel === "EMAIL" && current?.notes === DOCS_NOTE;
  // Seulement les modèles du Tier de la fiche (et ceux pour tous) : un mail Tier 1 n'est jamais proposé à un Tier 3.
  const channelTemplates = forTier(templates[channel], current?.company.tier).filter(
    (t) =>
      !t.id.startsWith("builtin:") || stageFamilies.some((f) => t.id.startsWith(`builtin:${f}:`)) || (docsTask && t.id === DOCS_TEMPLATE_ID) || t.id === WHATSAPP_TEMPLATE_ID
  );
  // Poste du contact : le modèle proposé est celui écrit pour sa fonction (et le CMS de la boutique), et l'accroche et les questions des modèles
  // ([Accroche poste], [Questions poste]) s'y adaptent.
  const roleFamily = roleFamilyOf(current?.contact?.role);
  const best = (list: Template[], match: (t: Template) => boolean) => bestTemplate(list.filter(match), roleFamily, current?.company.cms, !!current?.company.demoUrl, current?.company.sector, current?.company.tier)?.id;
  // Mail demandé au téléphone (« Veut un mail », documentation) : un mail « Après appel », pas un premier contact.
  const afterCall = channel === "EMAIL" && (docsTask || !!current?.notes?.startsWith(WANTS_MAIL_NOTE));
  const templateId =
    templateChoice ??
    (current
      ? (afterCall && best(channelTemplates, (t) => AFTER_CALL_PATTERN.test(t.name))) ||
        (docsTask && (channelTemplates.find((t) => !t.id.startsWith("builtin:") && /documentation|plaquette/i.test(t.name))?.id ?? DOCS_TEMPLATE_ID)) ||
        // Étape du cycle de vente (Cold call, Mail 1…) : le modèle qui porte son nom.
        // Modèle de l'étape du schéma (choisie dans l'éditeur, sinon d'après son nom), puis celui du poste du contact parmi eux.
        (current.stage && !replyTask && stageLabelsBack(current.stage).reduce<string | undefined>((id, label) => id || best(channelTemplates, (t) => (isCycleStage(t.stage) ? stageLabel(t.stage) === label : stageNamePattern(label).test(t.name))), undefined)) ||
        ((stageFamily && best(channelTemplates, (t) => FAMILY_PATTERN[stageFamily].test(t.name))) ||
          defaultTemplateId(channelTemplates, current.followUpNumber, current.notes === LINKEDIN_REQUEST_NOTE, channel === "EMAIL" ? favoriteTemplateId : null))
      : "");
  const template = channelTemplates.find((t) => t.id === templateId);
  const templateTarget = template?.roles?.includes(roleFamily) ? targetLabel(template) : null;
  const roleBadge = template && (templateTarget || (mode === "prospect" && /\[(accroche|questions)[^\]]*poste\]/i.test(template.body))) && (
    <span
      className="pill-mono whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold"
      title={templateTarget ? `Modèle écrit pour : ${templateTarget}` : "L'accroche et les questions du script s'adaptent au poste du contact"}
      data-testid="script-role"
    >
      Adapté au poste : {ROLE_LABELS[roleFamily]}
    </span>
  );

  // Mail ou message à côté d'un appel : après un échange, le mail « Après appel » de sa fonction, sinon le premier contact.
  const pickTemplate = (c: Channel) =>
    c === channel
      ? template
      : forTier(templates[c], current?.company.tier).find(
          (t) => t.id === ((c === "EMAIL" && best(templates[c], (t) => AFTER_CALL_PATTERN.test(t.name))) || best(templates[c], (t) => /premier|contact/i.test(t.name)) || defaultTemplateId(forTier(templates[c], current?.company.tier), 0))
        );
  const mailTemplate = pickTemplate("EMAIL");
  const mailSubject = mailTemplate ? fillTemplate(mailTemplate.subject, vars) : "";
  const mailBody = mailTemplate ? fillTemplate(mailTemplate.body, vars) : "";
  const linkedinTemplate = pickTemplate("LINKEDIN");
  const linkedinBody = linkedinTemplate ? fillTemplate(linkedinTemplate.body, vars) : "";
  const shortMessage = current
    ? `Bonjour ${vars.prenom || ""}, ${meName} de Parcel. J'ai essayé de vous joindre au sujet de ${current.company.name} : quand seriez-vous disponible pour un court échange ?`.replace("Bonjour ,", "Bonjour,")
    : "";

  const linkedinRequestStep = !!current && current.type === "LINKEDIN" && current.notes !== null && current.notes === LINKEDIN_REQUEST_NOTE;
  const phones = current?.contact ? phonesOf(current.contact) : [];
  const mobile = phones.find((p) => isMobileNumber(p)) ?? null;
  const phone = phones[0] ?? null;
  const otherPhone = phones[1] ?? null;
  const email = current?.contact?.email ?? current?.contact?.email2 ?? null;
  const otherEmail = current?.contact?.email && current.contact.email2 ? current.contact.email2 : null;
  const mailKind = email ? mailKindLabel(mailRank(email, { contactName: current?.contact?.name, companyName: current?.company.name })) : null;
  const linkedinSearch = current
    ? `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${current.contact?.name ?? ""} ${current.company.name}`.trim())}`
    : "";
  const hrefs = {
    call: phone ? `tel:${phone.replace(/\s/g, "")}` : null,
    mail: email ? gmailComposeUrl({ to: email, subject: mailSubject, body: mailBody, authuser: gmailAccountEmail }) : null,
    linkedin: current ? (current.contact?.linkedin ?? current.company.linkedin ?? linkedinSearch) : null,
    // WhatsApp : seulement vers un portable ; dans l'onglet WhatsApp, le message du modèle de l'étape, sinon le message court.
    whatsapp: whatsappUrl(mobile, channel === "WHATSAPP" && template ? fillTemplate(template.body, vars) : shortMessage),
    sms: mobile ? `sms:${mobile.replace(/\s/g, "")}?&body=${encodeURIComponent(shortMessage)}` : null,
  };

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!celebration) return;
    const t = setTimeout(() => setCelebration(null), 2300);
    return () => clearTimeout(t);
  }, [celebration]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 12000 : toast.ok ? 5000 : 8000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!dialArmed.current) return;
    dialArmed.current = false;
    if (autoDial && channel === "CALL" && hrefs.call) window.location.assign(hrefs.call);
    // Ne se déclenche qu'au changement de prospect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  function resetForNext() {
    setActive(null);
    setNote("");
    setSteps([]);
    setTemplateChoice(null);
    setExpressPending(null);
    setEditingContact(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function showResult(r: ActionResult, companyName: string, restoreId?: string) {
    if (r.meetLink) copyText(r.meetLink);
    setLastAction({ token: r.undo, restoreId, companyName });
    setToast({ ok: true, text: `${companyName} — ${r.summary}`, undo: true, meetLink: r.meetLink });
  }

  function submit(def: OutcomeDef, form?: FormData) {
    if (!current) return;
    const { id, company } = current;
    const fd = form ?? new FormData();
    if (!fd.has("note")) fd.set("note", note);
    if (!fd.has("then") && steps.length) fd.set("then", serializeSteps(steps));
    setDoneIds((s) => new Set(s).add(id));
    setLastCompanyId(company.id);
    dialArmed.current = true;
    resetForNext();
    startTransition(async () => {
      try {
        const r = await recordProspectOutcome(id, def.key, fd);
        setProcessed((n) => n + 1);
        showResult(r, company.name, id);
        reward(def);
      } catch (e) {
        setDoneIds((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
        setToast({ ok: false, text: errorText(e, "Échec de l'enregistrement") });
      }
    });
  }

  function reward(def: OutcomeDef) {
    const party = CELEBRATE[def.key];
    if (party) {
      fxSeq.current += 1;
      setCelebration({ id: fxSeq.current, text: party });
    }
  }

  function choose(def: OutcomeDef) {
    if (def.input) setActive(def);
    else submit(def);
  }

  /** Ouvre l'outil (Gmail, LinkedIn, WhatsApp, SMS) puis demande confirmation pour journaliser et planifier la relance. */
  function launch(kind: ExpressKind) {
    if (!current) return;
    if (kind === "EMAIL") {
      if (!hrefs.mail) {
        setEditingContact(true);
        setToast({ ok: false, text: "Ajoute l'email du contact pour lui écrire" });
        return;
      }
      if (!mailDrafts) {
        window.open(hrefs.mail, "_blank", "noopener,noreferrer");
        setExpressPending({ kind, label: "Mail ouvert dans Gmail" });
        return;
      }
      // Fenêtre d'envoi : le mail rempli à relire, puis « Envoyer maintenant » depuis le CRM ou « Brouillon Gmail ».
      const { company, contact } = current;
      setComposer({ companyId: company.id, contactId: contact?.id ?? null, templateId: channel === "EMAIL" ? template?.id : undefined, reply: replyTask });
    } else if (kind === "LINKEDIN" && hrefs.linkedin) {
      if (linkedinBody) copyText(linkedinBody);
      window.open(hrefs.linkedin, "_blank", "noopener,noreferrer");
      setExpressPending({
        kind,
        label: `${current.company.linkedin ? "Profil LinkedIn ouvert" : "Recherche LinkedIn ouverte"}${linkedinBody ? ", message copié (colle-le avec ⌘V)" : ""}`,
      });
    } else if (kind === "WHATSAPP" && hrefs.whatsapp) {
      window.open(hrefs.whatsapp, "_blank", "noopener,noreferrer");
      setExpressPending({ kind, label: "WhatsApp ouvert avec un message pré-rempli" });
    } else if (kind === "SMS" && hrefs.sms) {
      window.location.assign(hrefs.sms);
      setExpressPending({ kind, label: "SMS pré-rempli ouvert" });
    }
  }

  function confirmExpress(kind: ExpressKind | undefined = expressPending?.kind) {
    if (!kind || !current) return;
    setExpressPending(null);
    // Après la prospection, « envoyé » est le premier résultat de l'étape qui compte un envoi (invitation, mail de bienvenue…).
    const pickOutcome = (...keys: string[]) => outcomes.find((o) => keys.includes(o.key));
    const firstSent = () => outcomes.find((o) => (o as Partial<StageOutcomeDef>).effect?.sent);
    if (kind === "EMAIL" && channel === "EMAIL") {
      const def = replyTask ? pickOutcome("REPLIED") : (pickOutcome("SENT") ?? firstSent());
      return def ? submit(def) : runExpress(kind);
    }
    if (channel === "WHATSAPP" && kind === "WHATSAPP") {
      const def = pickOutcome("SENT") ?? firstSent();
      return def ? submit(def) : runExpress(kind);
    }
    if (channel === "LINKEDIN" && (kind === "LINKEDIN" || kind === "LINKEDIN_INVITE")) {
      const def = kind === "LINKEDIN" ? (pickOutcome("SENT") ?? firstSent()) : pickOutcome("INVITE_SENT", "PENDING_ACCEPT");
      return def ? submit(def) : runExpress(kind);
    }
    runExpress(kind);
  }

  function runExpress(kind: ExpressKind, form?: FormData) {
    if (!current) return;
    const { id, company } = current;
    startTransition(async () => {
      try {
        const r = await logExpressAction(id, kind, form ?? new FormData());
        showResult(r, company.name);
      } catch (e) {
        setToast({ ok: false, text: errorText(e, "Échec") });
      }
    });
  }

  function undoLast() {
    const t = lastAction;
    if (!t) return;
    const token = t.token;
    setLastAction(null);
    setToast({ ok: true, text: "Annulation en cours…" });
    startTransition(async () => {
      try {
        await undoProspectAction(token);
        if (t.restoreId) {
          const restoreId = t.restoreId;
          setDoneIds((s) => {
            const next = new Set(s);
            next.delete(restoreId);
            return next;
          });
          setProcessed((n) => Math.max(0, n - 1));
        }
        setToast({ ok: true, text: `${t.companyName} — action annulée, tout est revenu comme avant` });
        router.refresh();
      } catch (e) {
        setLastAction(t);
        setToast({ ok: false, text: errorText(e, "Échec de l'annulation") });
      }
    });
  }

  function skip() {
    if (!current || queue.length < 2) return;
    const id = current.id;
    setSkipped((s) => [...s.filter((x) => x !== id), id]);
    // Mémorisé : la tâche reste derrière les autres quelques jours, même après un rechargement.
    skipEntry(id).catch(() => {});
    resetForNext();
  }

  function postpone() {
    if (!current) return;
    const { id, company } = current;
    setDoneIds((s) => new Set(s).add(id));
    dialArmed.current = true;
    resetForNext();
    startTransition(async () => {
      try {
        await postponeEntry(id, localDay(0));
        setToast({ ok: true, text: `${company.name} — reporté au surlendemain` });
      } catch (e) {
        setDoneIds((s) => {
          const next = new Set(s);
          next.delete(id);
          return next;
        });
        setToast({ ok: false, text: errorText(e, "Échec du report") });
      }
    });
  }

  function saveContact(form: FormData) {
    if (!current) return;
    const { contact, company } = current;
    startTransition(async () => {
      try {
        if (contact) await updateContact(contact.id, form);
        else await createContact(company.id, form);
        setEditingContact(false);
        setToast({ ok: true, text: `${company.name} — contact mis à jour` });
        router.refresh();
      } catch (e) {
        setToast({ ok: false, text: errorText(e, "Échec de la mise à jour du contact") });
      }
    });
  }

  function addContact(form: FormData) {
    if (!current) return;
    const { id, company } = current;
    startTransition(async () => {
      try {
        const created = await addProspectContact(id, form);
        setAddingContact(false);
        setToast({ ok: true, text: `${company.name} — ${created.name} ajouté${form.get("target") === "on" ? " et ciblé pour cette tâche" : ""}` });
        router.refresh();
      } catch (e) {
        setToast({ ok: false, text: errorText(e, "Échec de l'ajout du contact") });
      }
    });
  }

  function switchContact(contactId: string, name: string) {
    if (!current) return;
    const id = current.id;
    startTransition(async () => {
      try {
        await switchEntryContact(id, contactId);
        setToast({ ok: true, text: `Tâche transférée à ${name}` });
        router.refresh();
      } catch (e) {
        setToast({ ok: false, text: errorText(e, "Échec du changement de contact") });
      }
    });
  }

  function flash(key: string, text: string) {
    copyText(text);
    setCopied(key);
    setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500);
  }

  // Un brouillon Gmail est en attente d'envoi : dès que tu reviens sur le CRM (ou toutes les 20 s), on regarde si le mail est parti.
  const waitingForMail = mailDrafts && expressPending?.kind === "EMAIL";
  useEffect(() => {
    if (!waitingForMail) return;
    let last = 0;
    const check = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 15_000) return;
      last = Date.now();
      postMailSync(true)
        .then((r) => {
          if (!r.changed) return;
          setExpressPending(null);
          setToast({ ok: true, text: `Gmail — ${r.details.join(" · ") || "mail envoyé détecté"}` });
          router.refresh();
        })
        .catch(() => {});
    };
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, 20_000);
    return () => {
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, [waitingForMail, router]);

  function checkMailbox() {
    startTransition(async () => {
      try {
        const r = await postMailSync(true);
        if (r.status === "reconnect" || r.status === "error") setToast({ ok: false, text: r.message ?? "Gmail indisponible" });
        else if (r.changed) {
          setToast({ ok: true, text: `Gmail — ${r.details.join(" · ")}` });
          router.refresh();
        } else setToast({ ok: true, text: "Gmail : rien de nouveau (aucune réponse, aucun mail à noter)" });
      } catch {
        setToast({ ok: false, text: "Gmail indisponible" });
      }
    });
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) {
        if (active && e.key === "Enter") {
          e.preventDefault();
          formRef.current?.requestSubmit();
        }
        return;
      }
      if (e.key === "Escape") {
        setActive(null);
        setExpressPending(null);
        setEditingContact(false);
        setAddingContact(false);
        (document.activeElement as HTMLElement | null)?.blur();
        return;
      }
      if (isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && lastAction) {
        e.preventDefault();
        undoLast();
        return;
      }
      if (!current) return;
      if (e.key === "Enter" && expressPending) {
        e.preventDefault();
        confirmExpress(expressPending.kind === "LINKEDIN" && linkedinRequestStep ? "LINKEDIN_INVITE" : expressPending.kind);
        return;
      }
      const n = Number(e.key);
      if (n >= 1 && n <= outcomes.length) {
        e.preventDefault();
        choose(outcomes[n - 1]);
        return;
      }
      const actions: Record<string, () => void> = {
        c: () => {
          if (hrefs.call) window.location.assign(hrefs.call);
        },
        m: () => launch("EMAIL"),
        l: () => launch("LINKEDIN"),
        w: () => launch("WHATSAPP"),
        g: () => setActive(demoDef),
        e: () => setEditingContact(true),
        a: () => setAddingContact(true),
        s: skip,
        d: postpone,
        n: () => document.getElementById("cockpit-note")?.focus(),
      };
      if (actions[key]) {
        e.preventDefault();
        actions[key]();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const elapsed = Math.floor((now - startedAt) / 1000);
  const timer = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  const tabHref = (c: Channel, w = who, f = filters) =>
    `${basePath}?canal=${c}${w === "all" ? "&who=all" : ""}${owner ? `&owner=${owner}` : ""}${day ? `&jour=${day}` : ""}${session ? `&session=${session.id}` : ""}${cockpitFilterQuery(f)}`;
  const filtered = filters.cms !== null || filters.rel.length > 0;

  const channelFirst = channel === "EMAIL" ? "M" : channel === "LINKEDIN" ? "L" : channel === "WHATSAPP" ? "W" : "C";
  // Étape du schéma (Mail 1, Relance 2, Cold call · essai 2…) : affichée avec le message, là où elle sert.
  const stageText = !current
    ? null
    : replyTask
      ? "Réponse reçue"
      : current.stage
        ? `${current.stage}${current.type === "CALL" && current.followUpNumber > 0 ? ` · essai ${current.followUpNumber + 1}` : ""}`
        : current.followUpNumber > 0
          ? `Relance n°${current.followUpNumber}`
          : null;
  const stageChip = stageText && (
    <span className={pill} data-testid="cockpit-stage">
      {stageText}
    </span>
  );
  const express = (
    current
      ? [
          { key: "C", label: "Appeler", icon: <PhoneIcon />, className: EXPRESS_TONE, show: !!hrefs.call, href: hrefs.call ?? undefined },
          { key: "M", label: "Mail", icon: <MailIcon />, className: EXPRESS_TONE, show: true, onClick: () => launch("EMAIL") },
          { key: "L", label: "LinkedIn", icon: <LinkedinIcon />, className: EXPRESS_TONE, show: true, onClick: () => launch("LINKEDIN") },
          { key: "W", label: "WhatsApp", icon: <WhatsappIcon />, className: EXPRESS_TONE, show: !!hrefs.whatsapp, onClick: () => launch("WHATSAPP") },
          { key: "", label: "SMS", icon: <SmsIcon />, className: EXPRESS_TONE, show: !!hrefs.sms, onClick: () => launch("SMS") },
          { key: "G", label: "Démo + Meet", icon: <VideoIcon />, className: EXPRESS_TONE, show: true, onClick: () => setActive(demoDef) },
        ]
      : []
  )
    .filter((x) => x.show && !(channel === "EMAIL" && x.key === "M")) // l'onglet Mails a son grand bouton « Envoyer mail »
    .sort((a, b) => Number(b.key === channelFirst) - Number(a.key === channelFirst));

  return (
    <div className="min-w-0">
      {/* Mails : la page défile (l'objet et « Envoyer mail » d'abord, les résultats plus bas) ; les autres canaux tiennent dans l'écran. */}
      <div className={`max-w-[1400px] mx-auto flex flex-col gap-4 lg:gap-3 ${channel === "EMAIL" ? "" : "lg:h-[calc(100dvh-var(--header-h,7rem)-3.5rem)] lg:min-h-[28rem]"}`}>
        <header className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4 flex-wrap">
            <h1 className="text-2xl font-semibold tracking-tight">{mode === "follow" ? "Clients" : "Prospecter"}</h1>
            {mode !== "follow" && (
              <FilterMenu
                testId="cockpit-tier-switch"
                label="Tier"
                value={filters.tier ?? "all"}
                options={[...TIERS.map((t) => ({ value: t, label: TIER_NAMES[t], hint: TIER_LABELS[t] })), { value: "all", label: "Tous les Tiers", hint: "" }].map((o) => ({
                  value: o.value,
                  label: o.label,
                  option: o.hint ? `${o.label} · ${o.hint}` : o.label,
                  href: tabHref(channel, who, { ...filters, tier: o.value as CockpitFilters["tier"] }),
                }))}
              />
            )}
            {mode === "follow" && (
              <Link href="/suivre" className="rounded-md border border-black/15 bg-white px-3 py-1.5 text-sm font-semibold text-slate-800 hover:bg-slate-50">
                ← Tous les clients
              </Link>
            )}
            {mode !== "follow" && (
            <nav className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
              {(Object.keys(CHANNEL_LABELS) as Channel[]).map((c) => (
                <Link
                  key={c}
                  href={tabHref(c)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                    c === channel ? "bg-brand text-on-brand" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {CHANNEL_LABELS[c]} <span className="opacity-60">{counts[c]}</span>
                </Link>
              ))}
            </nav>
            )}
          </div>
          <div className="flex items-center gap-4 text-sm text-slate-500">
            {laterDay && (
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800" data-testid="later-day">
                Les étapes du <strong>{format(new Date(`${laterDay}T00:00`), "EEEE d MMMM", { locale: fr })}</strong> s&apos;ouvrent ce jour-là : voici celles d&apos;aujourd&apos;hui
              </span>
            )}
            {day && (
              <span className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800">
                Tâches jusqu&apos;au <strong className="capitalize">{format(new Date(`${day}T00:00`), "EEEE d MMMM", { locale: fr })}</strong>
                <Link href={`${basePath}?canal=${channel}${cockpitFilterQuery(filters)}`} className="font-semibold underline">
                  Aujourd&apos;hui
                </Link>
              </span>
            )}
            {channel === "CALL" && (
              <label className="flex items-center gap-1.5 cursor-pointer" title="Compose automatiquement le numéro du prospect suivant">
                <input type="checkbox" checked={autoDial} onChange={(e) => writeAutoDial(e.target.checked)} />
                Appel auto
              </label>
            )}
            {lastAction && (
              <button type="button" onClick={undoLast} className="rounded-md border border-black/15 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50" title={`Annuler la dernière action (${lastAction.companyName})`}>
                ↶ Annuler
              </button>
            )}
            {mailDrafts && (
              <button
                type="button"
                onClick={checkMailbox}
                className="rounded-md border border-black/15 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50"
                title="Regarde dans Gmail : réponses des prospects, mails envoyés, mails rejetés"
              >
                ↻ Gmail
              </button>
            )}
            <span className="font-mono text-slate-700" title="Durée de la session">{timer}</span>
          </div>
        </header>
        {subNav}

        <nav className="flex flex-wrap items-center gap-2 text-sm" aria-label="Filtres de la session" data-testid="cockpit-filters">
          {extraFilters}
          {!hideCmsFilter && (
            <FilterMenu
              label="Plateforme"
              value={filters.cms ?? "all"}
              options={([["all", "Toutes"], ...COCKPIT_CMS] as const).map(([v, label]) => ({
                value: v,
                label,
                option: label,
                href: tabHref(channel, who, { ...filters, cms: v === "all" ? null : v }),
              }))}
            />
          )}
          <FilterMenu
            label="Pertinence"
            value={filters.rel.join(",") || "all"}
            options={[[], ...COCKPIT_RELEVANCE.map((r) => [r]), ["EXTREMELY", "VERY"], ...(filters.rel.length > 1 && filters.rel.join(",") !== "EXTREMELY,VERY" ? [filters.rel] : [])].map((rel) => {
              const label = rel.length ? rel.map((r) => companyRelevanceLabels[r as CockpitRelevance]).join(" + ") : "Toutes";
              return { value: rel.join(",") || "all", label, option: label, href: tabHref(channel, who, { ...filters, rel: rel as CockpitFilters["rel"] }) };
            })}
          />
          {filtered && <span className="text-slate-500">Seules les entreprises filtrées sont dans la file et les compteurs.</span>}
        </nav>

        {session && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm flex items-center gap-x-4 gap-y-1 flex-wrap">
            <span className="font-semibold text-slate-900">
              Session sur {session.total} entreprise{session.total > 1 ? "s" : ""} choisie{session.total > 1 ? "s" : ""} dans la liste
            </span>
            {session.skipped.length > 0 && (
              <span className="text-slate-600" title={session.skipped.map((s) => `${s.name} (${s.reason})`).join("\n")}>
                {session.skipped.length} écartée{session.skipped.length > 1 ? "s" : ""} ({[...new Set(session.skipped.map((s) => s.reason))].join(", ")})
              </span>
            )}
            <span className="ml-auto flex items-center gap-4">
              {session.fromLists ? (
                <Link href="/listes" className="text-slate-700 underline hover:text-slate-900">← Retour aux Listes</Link>
              ) : (
                <LastCompaniesLink className="text-slate-700 underline hover:text-slate-900">← Retour à la liste</LastCompaniesLink>
              )}
              <Link href={`/prospecter?canal=${channel}`} className="text-slate-600 hover:underline">
                Quitter la session
              </Link>
            </span>
          </div>
        )}

        {unratedHidden > 0 && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800">
            <strong>{unratedHidden}</strong> tâche{unratedHidden > 1 ? "s" : ""} d&apos;entreprises sans pertinence ne {unratedHidden > 1 ? "sont" : "est"} pas dans la file.
            <Link href="/tri" className="font-semibold underline">
              Les classer dans Tri
            </Link>
          </p>
        )}

        <div className="flex items-center gap-3" aria-label="Avancement de la file">
          <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-200 lg:h-2">
            <div
              className="h-full rounded-full bg-brand transition-all duration-500"
              style={{ width: `${processed + queue.length > 0 ? (processed / (processed + queue.length)) * 100 : 0}%` }}
            />
          </div>
          <span className="text-sm font-semibold tabular-nums text-slate-600">
            {queue.length} restante{queue.length > 1 ? "s" : ""}
            {processed > 0 ? ` · ${processed} traitée${processed > 1 ? "s" : ""}` : ""}
          </span>
        </div>

        {editingTemplate && template && (
          <TemplateEditDialog
            key={template.id}
            template={template}
            channel={channel}
            previewVars={vars}
            onClose={() => setEditingTemplate(false)}
            onSaved={(id) => {
              setTemplateChoice(id);
              setEditingTemplate(false);
            }}
          />
        )}

        {toast && (
          <div
            role="status"
            // Confirmation discrète en haut à gauche, sous la barre du haut.
            className={`fixed top-[calc(var(--header-h,4rem)+0.5rem)] left-4 z-50 w-max max-w-[min(88vw,440px)] shadow-sm rounded-md border px-3 py-1.5 text-xs flex items-center gap-2 flex-wrap opacity-95 ${
              toast.ok ? "border-emerald-200 bg-white text-emerald-900" : "border-red-200 bg-red-50 text-red-800"
            }`}
          >
            <span>
              {toast.ok ? "✓ " : ""}
              {toast.text}
            </span>
            {toast.meetLink && (
              <a href={toast.meetLink} target="_blank" rel="noopener noreferrer" className="underline font-semibold">
                Ouvrir le Meet
              </a>
            )}
            {toast.undo && lastAction && (
              <button type="button" onClick={undoLast} className="rounded border border-emerald-300 bg-white px-1.5 py-0 font-semibold hover:bg-emerald-50">
                Annuler
              </button>
            )}
          </div>
        )}

        {composer && (
          <MailComposer
            request={composer}
            notify={false}
            record={false}
            onClose={() => setComposer(null)}
            onSent={(to) => {
              // Le mail est parti : on note le résultat comme « Mail envoyé » (relances selon la cadence).
              setToast({ ok: true, text: `Mail envoyé à ${to}` });
              confirmExpress("EMAIL");
            }}
            onDrafted={(label, r) => {
              setExpressPending({ kind: "EMAIL", label });
              if (r.warning) setToast({ ok: false, text: r.warning });
            }}
          />
        )}

        {celebration && (
          <div key={celebration.id} className="pointer-events-none fixed inset-0 z-50 overflow-hidden" aria-live="polite">
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="anim-pop rounded-2xl bg-brand text-on-brand px-8 py-5 text-center text-3xl font-black shadow-2xl">{celebration.text}</div>
            </div>
          </div>
        )}

        {!current ? (
          <section className="rounded-2xl border border-black/10 bg-white p-10 flex flex-col items-center gap-4 text-center">
            <h2 className="text-xl font-semibold">{session ? "Session terminée" : `File ${CHANNEL_IN_TEXT[channel]} terminée`}</h2>
            {processed > 0 && (
              <div className="flex flex-wrap justify-center gap-2 text-sm">
                <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold">{processed} action{processed > 1 ? "s" : ""}</span>
                <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold">{timer}</span>
              </div>
            )}
            {mode === "prospect" &&
              !session &&
              (() => {
                const nextChannel = (Object.keys(CHANNEL_LABELS) as Channel[]).filter((c) => c !== channel && counts[c] > 0).sort((a, b) => counts[b] - counts[a])[0];
                return nextChannel ? (
                  <Link href={tabHref(nextChannel)} className="rounded-xl bg-brand text-on-brand px-6 py-3 text-lg font-bold shadow hover:bg-brand-strong">
                    Continuer : {CHANNEL_IN_TEXT[nextChannel]} ({counts[nextChannel]}) →
                  </Link>
                ) : (
                  <Link href="/today" className="rounded-xl bg-brand text-on-brand px-6 py-3 text-lg font-bold shadow hover:bg-brand-strong">
                    Journée bouclée : voir ma journée →
                  </Link>
                );
              })()}
            <p className="text-slate-500 max-w-md">
              {processed > 0 ? `${processed} action(s) traitée(s) en ${timer}. ` : ""}
              {session
                ? "Toutes les entreprises de cette session ont été traitées sur ce canal."
                : mode === "follow"
                  ? "Plus rien à suivre aujourd'hui sur ce canal."
                  : "Plus rien à traiter aujourd'hui sur ce canal. Remplis ta file avec tes meilleurs prospects (score le plus élevé) :"}
            </p>
            {session &&
              (session.fromLists ? (
                <Link href="/listes" className="rounded-md bg-brand text-on-brand text-sm font-semibold px-4 py-2 hover:bg-brand-strong">
                  ← Retour aux Listes
                </Link>
              ) : (
                <LastCompaniesLink className="rounded-md bg-brand text-on-brand text-sm font-semibold px-4 py-2 hover:bg-brand-strong">
                  ← Retour à la liste des entreprises
                </LastCompaniesLink>
              ))}
            {canSeeAll && !session && mode === "prospect" && (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={fillCount}
                  onChange={(e) => setFillCount(Number(e.target.value))}
                  className="w-20 rounded-md border border-black/15 px-3 py-2 text-sm"
                  aria-label="Nombre de prospects"
                />
                <button
                  type="button"
                  disabled={pending}
                  onClick={() =>
                    startTransition(async () => {
                      try {
                        const r = await fillProspectQueue(channel, fillCount, { cms: filters.cms ?? undefined, rel: filters.rel.join(","), tier: filters.tier ?? undefined });
                        setToast({ ok: r.added > 0, text: r.added > 0 ? `${r.added} prospect(s) ajouté(s) à ta file` : "Aucun prospect disponible pour ce canal" });
                        router.refresh();
                      } catch (e) {
                        setToast({ ok: false, text: errorText(e, "Échec") });
                      }
                    })
                  }
                  className="rounded-md bg-brand text-on-brand text-sm font-semibold px-4 py-2 hover:bg-brand-strong disabled:opacity-60"
                >
                  Remplir ma file
                </button>
              </div>
            )}
            <div className="flex gap-3 text-sm">
              {(Object.keys(CHANNEL_LABELS) as Channel[])
                .filter((c) => c !== channel && counts[c] > 0)
                .map((c) => (
                  <Link key={c} href={tabHref(c)} className="text-slate-700 underline hover:text-slate-900">
                    Passer {CHANNEL_GOTO[c]} ({counts[c]}) →
                  </Link>
                ))}
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[minmax(0,1fr)] lg:items-stretch lg:gap-x-4 lg:gap-y-3">
            <section className="flex flex-col gap-5 rounded-2xl border border-black/10 bg-white p-5 sm:p-6 lg:min-h-0 lg:overflow-y-auto">
              {/* Titre (lien vers la fiche complète), le site juste dessous ; puis la pertinence et le CMS, modifiables, à la même taille. */}
              <div className="flex flex-col gap-1">
                <Link
                  href={`/companies/${current.company.id}`}
                  target="_blank"
                  title="Ouvrir la fiche complète (nouvel onglet)"
                  className="min-w-0 self-start text-2xl font-bold tracking-tight text-slate-900 hover:underline"
                  data-testid="cockpit-company-title"
                >
                  <h2 className="break-words">{current.company.name}</h2>
                </Link>
                {current.company.website && (
                  <a href={current.company.website} target="_blank" rel="noopener noreferrer" className="self-start text-sm text-slate-600 underline hover:text-slate-900">
                    {cleanUrl(current.company.website)} ↗
                  </a>
                )}
              </div>

              <div className="-mt-1 flex flex-wrap items-center gap-2">
                <RelevanceSelect key={`rel-${current.company.id}`} companyId={current.company.id} relevance={current.company.relevance} large />
                <CmsSelect key={`cms-${current.company.id}`} companyId={current.company.id} cms={current.company.cms} mono />
              </div>

              {current.notes && !replyTask && (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800">
                  À faire : <LinkedText text={current.notes} />
                </p>
              )}

              {/* Prospecter : les 5 dernières actions sur l'entreprise, juste avant le contact (tout l'historique : colonne de droite). */}
              {mode === "prospect" && (
                <div className="flex flex-col gap-1.5" data-testid="cockpit-last-actions">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Dernières actions</p>
                  {current.history.length === 0 ? (
                    <p className="text-sm text-slate-500">Aucune action pour l&apos;instant : premier contact.</p>
                  ) : (
                    <ol className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                      {current.history.slice(0, 5).map((h) => (
                        <li key={h.id} className="flex items-baseline gap-2 text-sm">
                          <span className="w-14 shrink-0 text-xs tabular-nums text-slate-500">{format(new Date(h.date), "d MMM", { locale: fr })}</span>
                          <span className="w-16 shrink-0 text-xs font-semibold text-slate-600">{exchangeLabel(h)}</span>
                          <span className="min-w-0 flex-1 truncate text-slate-800" title={h.content}>
                            {h.content}
                          </span>
                          <span className="max-w-[9rem] shrink-0 truncate text-xs text-slate-500" title={h.who} data-testid="last-action-who">
                            {h.who}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-black/10 p-4 flex flex-col gap-3">
                {editingContact ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveContact(new FormData(e.currentTarget));
                    }}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2"
                  >
                    <input name="name" required autoFocus defaultValue={current.contact?.name ?? ""} placeholder="Nom du contact" className={field} />
                    <input name="role" defaultValue={current.contact?.role ?? ""} placeholder="Fonction" className={field} />
                    <input name="phone" defaultValue={current.contact?.phone ?? ""} placeholder="Téléphone" className={field} />
                    <input name="phone2" defaultValue={current.contact?.phone2 ?? ""} placeholder="2e téléphone (mobile…)" className={field} />
                    <input name="email" type="email" defaultValue={current.contact?.email ?? ""} placeholder="Email" className={field} />
                    <input name="email2" type="email" defaultValue={current.contact?.email2 ?? ""} placeholder="2e email" className={field} />
                    <input name="linkedin" defaultValue={current.contact?.linkedin ?? ""} placeholder="Profil LinkedIn (https://…)" className={`${field} sm:col-span-2`} />
                    <label className="sm:col-span-2 flex items-center gap-2 text-sm">
                      <input type="hidden" name="decisionField" value="1" />
                      <input type="checkbox" name="isDecisionMaker" defaultChecked={current.contact?.isDecisionMaker ?? false} />
                      Décideur (un « pas intéressé » de sa part passe l&apos;entreprise en Perdu)
                    </label>
                    <div className="sm:col-span-2 flex items-center gap-3">
                      <button className="rounded-md bg-brand text-on-brand text-sm font-semibold px-4 py-2 hover:bg-brand-strong">Enregistrer le contact</button>
                      <button type="button" onClick={() => setEditingContact(false)} className="text-sm text-slate-600 hover:underline">
                        Annuler <span className="opacity-60">Échap</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      {current.contact ? (
                        <div className="min-w-0">
                          <p className="text-slate-900 flex items-center gap-2 flex-wrap">
                            <span>
                              {channel === "CALL" ? "Demander " : channel === "EMAIL" ? "Écrire à " : "Contacter "}
                              <strong>{current.contact.name}</strong>
                            </span>
                            {current.contact.isDecisionMaker && <span className={pill}>Décideur</span>}
                          </p>
                          {current.contact.role && <p className="text-sm text-slate-500">{current.contact.role}</p>}
                        </div>
                      ) : (
                        <p className="text-sm text-slate-700 font-medium">Aucun contact enregistré.</p>
                      )}
                      <div className="shrink-0 flex items-center gap-3">
                        <button type="button" onClick={() => setEditingContact(true)} className="text-sm text-slate-700 underline hover:text-slate-900">
                          {current.contact ? "Modifier" : "Ajouter"}
                        </button>
                        {current.contact && (
                          <button type="button" onClick={() => setAddingContact(true)} className="text-sm text-slate-700 underline hover:text-slate-900">
                            + Autre contact
                          </button>
                        )}
                      </div>
                    </div>

                    {addingContact && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          addContact(new FormData(e.currentTarget));
                        }}
                        className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
                      >
                        <p className="sm:col-span-2 font-semibold text-slate-900">Ajouter un contact à {current.company.name}</p>
                        <input name="name" required autoFocus placeholder="Nom du contact" className={field} />
                        <input name="role" placeholder="Fonction" className={field} />
                        <input name="phone" placeholder="Téléphone" className={field} />
                        <input name="phone2" placeholder="2e téléphone (mobile…)" className={field} />
                        <input name="email" type="email" placeholder="Email" className={field} />
                        <input name="email2" type="email" placeholder="2e email" className={field} />
                        <input name="linkedin" placeholder="Profil LinkedIn (https://…)" className={`${field} sm:col-span-2`} />
                        <label className="sm:col-span-2 flex items-center gap-2 text-sm">
                          <input type="checkbox" name="isDecisionMaker" />
                          Décideur (un « pas intéressé » de sa part passe l&apos;entreprise en Perdu)
                        </label>
                        <label className="sm:col-span-2 flex items-center gap-2 text-sm">
                          <input type="checkbox" name="target" />
                          Cibler ce contact pour la tâche en cours
                        </label>
                        <div className="sm:col-span-2 flex items-center gap-3">
                          <button className="rounded-md bg-brand text-on-brand text-sm font-semibold px-4 py-2 hover:bg-brand-strong">Ajouter le contact</button>
                          <button type="button" onClick={() => setAddingContact(false)} className="text-sm text-slate-600 hover:underline">
                            Annuler <span className="opacity-60">Échap</span>
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="flex flex-col gap-1">
                      {phone ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`${channel === "CALL" || channel === "WHATSAPP" ? "text-3xl" : "text-xl"} font-bold tracking-tight tabular-nums`}>{phone}</span>
                          <button type="button" onClick={() => flash("phone", phone)} className="rounded-md border border-black/15 px-2.5 py-1 text-sm hover:bg-slate-50">
                            {copied === "phone" ? "Copié" : "Copier"}
                          </button>
                          {isMobileNumber(phone) && <span className="text-xs text-slate-500">mobile</span>}
                        </div>
                      ) : (
                        channel === "CALL" && <span className="text-red-600 font-medium">Pas de numéro — ajoute-le (E)</span>
                      )}
                      {otherPhone && (
                        <div className="flex items-center gap-2 flex-wrap text-sm text-slate-600">
                          <a href={`tel:${otherPhone.replace(/\s/g, "")}`} className="hover:underline">{otherPhone}</a>
                          <button type="button" onClick={() => flash("phone2", otherPhone)} className="rounded-md border border-black/15 px-2 py-0.5 text-xs hover:bg-slate-50">
                            {copied === "phone2" ? "Copié" : "Copier"}
                          </button>
                          {isMobileNumber(otherPhone) && <span className="text-xs text-slate-500">mobile</span>}
                        </div>
                      )}
                      {email ? (
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`${channel === "EMAIL" ? "text-xl font-semibold" : "text-sm font-medium text-slate-800"} wrap-anywhere`}>{email}</span>
                          {channel === "EMAIL" && mailKind && (
                            <span title="Repéré d'après la structure de l'adresse : les adresses de personnes passent en premier dans la file de mails" className="pill-mono rounded-full px-2 py-0.5 text-[11px] font-semibold">
                              {mailKind.text}
                            </span>
                          )}
                          <button type="button" onClick={() => flash("email", email)} className="rounded-md border border-black/15 px-2.5 py-1 text-xs hover:bg-slate-50">
                            {copied === "email" ? "Copié" : "Copier"}
                          </button>
                        </div>
                      ) : (
                        channel === "EMAIL" && <span className="text-red-600 font-medium">Pas d&apos;email — ajoute-le (E)</span>
                      )}
                      {otherEmail && <span className="text-sm font-medium text-slate-800 wrap-anywhere">{otherEmail}</span>}
                      {current.contact?.linkedin && (
                        <a
                          href={current.contact.linkedin}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Profil LinkedIn de ${current.contact.name} : ${cleanUrl(current.contact.linkedin)}`}
                          className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-slate-800 hover:underline"
                        >
                          <LinkedinIcon className="h-4 w-4 text-sky-700" />
                          {current.contact.name}
                        </a>
                      )}
                    </div>

                    {current.others.length > 0 && (
                      <div className="flex flex-col gap-1.5 rounded-lg bg-slate-50 border border-black/5 px-3 py-2">
                        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">
                          Autres contacts ({current.others.length})
                        </span>
                        {current.others.map((o) => (
                          <div key={o.id} className="flex items-center justify-between gap-2 text-sm">
                            <span className="truncate">
                              <span className="font-medium">{o.name}</span>
                              {o.role && <span className="text-slate-500"> · {o.role}</span>}
                              {o.isDecisionMaker && <span className={`${pill} ml-1.5`}>Décideur</span>}
                              {channel === "LINKEDIN" && <span className={`text-xs ml-1.5 ${o.linkedin ? "text-slate-700" : "text-slate-400"}`}>{o.linkedin ? "profil LinkedIn" : "pas de profil"}</span>}
                              {channel === "CALL" && !o.phone && !o.phone2 && <span className="text-xs text-slate-400 ml-1.5">pas de numéro</span>}
                              {channel === "WHATSAPP" && !isMobileNumber(o.phone) && !isMobileNumber(o.phone2) && <span className="text-xs text-slate-400 ml-1.5">pas de portable</span>}
                              {o.stoppedHere ? (
                                <span className="text-xs text-slate-500 ml-1.5" title="Profil introuvable, pas intéressé ou demande non acceptée en 2 semaines (ou adresse / numéro invalide)">
                                  {({ CALL: "Appel", EMAIL: "Mail", LINKEDIN: "LinkedIn", WHATSAPP: "WhatsApp" } as const)[channel]} arrêté
                                </span>
                              ) : (
                                o.stopped && <span className="text-xs text-slate-500 ml-1.5">arrêté sur un autre canal</span>
                              )}
                            </span>
                            {!o.stoppedHere && (
                              <button type="button" onClick={() => switchContact(o.id, o.name)} className="shrink-0 rounded-md border border-black/15 bg-white px-2 py-0.5 text-xs font-medium hover:bg-slate-100">
                                Cibler
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap gap-1.5">
                      {express.map((x) =>
                        x.href ? (
                          <a key={x.label} href={x.href} title={x.label} aria-label={x.label} className={`${expressBtn} ${x.className}`}>
                            {x.icon}
                          </a>
                        ) : (
                          <button key={x.label} type="button" onClick={x.onClick} title={x.label} aria-label={x.label} className={`${expressBtn} ${x.className}`}>
                            {x.icon}
                          </button>
                        )
                      )}
                    </div>

                    {expressPending && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 flex items-center gap-3 flex-wrap text-sm">
                        {expressPending.kind === "LINKEDIN" ? (
                          <>
                            <span className="text-slate-800">{expressPending.label}. Qu&apos;as-tu envoyé ?</span>
                            <button
                              type="button"
                              onClick={() => confirmExpress("LINKEDIN_INVITE")}
                              className="rounded-md bg-brand text-on-brand font-semibold px-3 py-1.5 hover:bg-brand-strong"
                            >
                              Demande envoyée, à contacter quand acceptée (J+2)
                            </button>
                            <button
                              type="button"
                              onClick={() => confirmExpress("LINKEDIN")}
                              className="rounded-md bg-brand text-on-brand font-semibold px-3 py-1.5 hover:bg-brand-strong"
                            >
                              Message (relances selon la cadence)
                            </button>
                          </>
                        ) : (
                          <>
                            <span className="text-slate-800">
                              {expressPending.label}. {waitingForMail ? "Envoie-le depuis Gmail : je le détecte tout seul. Déjà envoyé ?" : "C'est envoyé ?"}
                            </span>
                            <button type="button" onClick={() => confirmExpress()} className="rounded-md bg-brand text-on-brand font-semibold px-3 py-1.5 hover:bg-brand-strong">
                              Oui, noter{expressPending.kind === "EMAIL" ? (replyTask ? " + relance dans 3 jours" : " + planifier les relances") : ""}
                            </button>
                          </>
                        )}
                        <button type="button" onClick={() => setExpressPending(null)} className="text-slate-700 hover:underline">
                          Non
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      {current.company.linkedin && (
                        <a className="text-slate-700 underline hover:text-slate-900" href={current.company.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn société</a>
                      )}
                      {current.contact && current.contact.name !== "Contact" && (
                        <a className="text-slate-700 underline hover:text-slate-900" href={linkedinSearch} target="_blank" rel="noopener noreferrer">
                          Chercher {current.contact.name.split(" ")[0]} sur LinkedIn
                        </a>
                      )}
                      {current.company.siren && (
                        <>
                          <a className="text-slate-700 underline hover:text-slate-900" href={`https://annuaire-entreprises.data.gouv.fr/entreprise/${current.company.siren.replace(/\s/g, "")}`} target="_blank" rel="noopener noreferrer">
                            Annuaire des entreprises
                          </a>
                          <a className="text-slate-700 underline hover:text-slate-900" href={`https://www.pappers.fr/recherche?q=${current.company.siren.replace(/\s/g, "")}`} target="_blank" rel="noopener noreferrer">
                            Pappers
                          </a>
                        </>
                      )}
                      {current.company.instagram && (
                        <a className="text-slate-700 underline hover:text-slate-900" href={current.company.instagram} target="_blank" rel="noopener noreferrer">Instagram</a>
                      )}
                    </div>
                  </>
                )}
              </div>

              <dl className="grid grid-cols-3 rounded-xl border border-black/10 overflow-hidden">
                <Stat label="Produits" value={current.company.productCount?.toLocaleString("fr-FR")} />
                <Stat label="Prix moyen" value={current.company.avgPrice != null ? euros(current.company.avgPrice) : null} />
                <Stat
                  label={current.company.revenue == null && current.company.netIncome != null ? "Résultat net" : "CA"}
                  value={current.company.revenue != null ? shortRevenue(current.company.revenue) : current.company.netIncome != null ? shortRevenue(current.company.netIncome) : null}
                  last
                />
                <Stat label="Visites / mois" value={current.company.monthlyVisits != null ? `~${current.company.monthlyVisits.toLocaleString("fr-FR")}` : null} bottom />
                <Stat label="Effectif" value={current.company.size} bottom />
                <Stat label="Ville" value={current.company.city} bottom last />
              </dl>
            </section>

            {/* Colonne de droite : le message, les résultats juste dessous, puis l'historique (téléphone : tout à la suite). */}
            <div className="contents lg:flex lg:min-h-0 lg:flex-col lg:gap-3">
            <div className="flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
              {channel === "EMAIL" && (
                <section className="rounded-2xl border border-black/10 bg-white p-5 flex flex-col gap-3">
                  {/* Une réponse s'affiche à la place du modèle : on la lit au même endroit, juste au-dessus du bouton pour y répondre. */}
                  {replyTask ? (
                    <div className="flex flex-col gap-2" data-testid="cockpit-reply">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">Réponse reçue</span>
                      {replyText && <div className="rounded-xl bg-white border border-black/10 p-4 text-[15px] leading-relaxed whitespace-pre-wrap text-slate-800">{replyText}</div>}
                      <p className="text-xs text-slate-500">
                        Le brouillon sera une réponse dans le fil de discussion de {current.contact?.name ?? "ce contact"} : formule d&apos;appel et signature, à toi d&apos;écrire le reste.
                      </p>
                    </div>
                  ) : template ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">Mail qui sera dans le brouillon</span>
                          {stageChip}
                          {roleBadge}
                          {canSeeAll && (
                            <button
                            type="button"
                            onClick={() => setEditingTemplate(true)}
                            className="rounded-md border border-black/15 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            title="Modifier ce modèle"
                          >
                            Modifier
                          </button>
                          )}
                        </span>
                        {channelTemplates.length > 1 && (
                          <select
                            value={templateId}
                            onChange={(e) => setTemplateChoice(e.target.value)}
                            className="rounded-md border border-black/15 bg-white px-2 py-1 text-sm max-w-full sm:max-w-[55%]"
                            aria-label="Modèle"
                          >
                            {channelTemplates.map((t) => (
                              <option key={t.id} value={t.id}>{t.id === favoriteTemplateId ? `★ ${t.name}` : t.name}</option>
                            ))}
                          </select>
                        )}
                        {channel === "EMAIL" && template && <FavoriteStar key={`${template.id}:${favoriteTemplateId}`} templateId={template.id} favorite={template.id === favoriteTemplateId} />}
                      </div>
                      <p className="text-base" data-testid="cockpit-mail-subject">
                        <span className="text-slate-500">Objet : </span>
                        <span className="font-semibold">{fillTemplateNodes(template.subject, vars)}</span>
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      Aucun modèle de mail.{" "}
                      <Link href="/gestion#modeles" className="text-slate-700 underline hover:text-slate-900">Créer un modèle</Link>
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => launch("EMAIL")}
                    disabled={pending}
                    className="flex items-center justify-between gap-3 rounded-xl bg-brand text-on-brand px-5 py-3.5 text-left hover:bg-brand-strong disabled:opacity-70 transition-colors"
                  >
                    <span className="flex flex-col">
                      <span className="text-lg font-bold">{pending ? "Création du brouillon…" : replyTask ? "Répondre par mail" : "Envoyer mail"}</span>
                      <span className="text-xs font-normal opacity-75">
                        {hrefs.mail
                          ? mailDrafts
                            ? "Aperçu du mail tel qu'il partira (signature et pièces jointes comprises) : relis, modifie si besoin, puis envoie"
                            : "Ouvre Gmail avec le mail pré-rempli"
                          : "Ajoute d'abord l'email du contact"}
                      </span>
                    </span>
                  </button>
                  {hrefs.mail && !replyTask && (
                    <AiMailButton
                      key={`${current.id}:${current.contact?.id ?? ""}`}
                      companyId={current.company.id}
                      contactId={current.contact?.id ?? null}
                      label="Rédiger ce mail avec l'IA (personnalisé d'après le site et l'historique)"
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-black/15 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                      onSent={(to) => {
                        setToast({ ok: true, text: `Mail envoyé à ${to}` });
                        confirmExpress("EMAIL");
                      }}
                      onDrafted={(text, r) => {
                        setExpressPending({ kind: "EMAIL", label: text });
                        if (r.warning) setToast({ ok: false, text: r.warning });
                      }}
                    />
                  )}
                  {/* Le texte du mail sous les boutons : l'aperçu de « Envoyer mail » le montre de toute façon avant l'envoi. */}
                  {!replyTask && template && (
                    <>
                      <div className="rounded-xl bg-white border border-black/10 p-4 text-[15px] leading-relaxed whitespace-pre-wrap text-slate-800" data-testid="cockpit-mail-body">
                        {fillTemplateNodes(template.body, vars)}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => flash("body", fillTemplate(template.body, vars))}
                          className="rounded-md border border-black/15 bg-white px-3 py-1.5 text-sm hover:bg-slate-50"
                        >
                          {copied === "body" ? "Message copié" : "Copier le message"}
                        </button>
                        {current.company.website && <PersonalizeButton key={current.company.id} companyId={current.company.id} done={Object.keys(current.company.pitch).length > 0} />}
                      </div>
                    </>
                  )}
                </section>
              )}

              {channel !== "EMAIL" && (
              <section className="rounded-2xl border border-black/10 bg-white p-5 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-bold">{channel === "CALL" ? "Script d'appel" : "Message"}</h3>
                    {stageChip}
                    {roleBadge}
                    {canSeeAll && template && (
                      <button
                            type="button"
                            onClick={() => setEditingTemplate(true)}
                            className="rounded-md border border-black/15 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            title="Modifier ce modèle"
                          >
                            Modifier
                          </button>
                    )}
                  </span>
                  {channelTemplates.length > 0 && (
                    <select
                      value={templateId}
                      onChange={(e) => setTemplateChoice(e.target.value)}
                      className="rounded-md border border-black/15 px-2 py-1 text-sm max-w-full sm:max-w-[55%]"
                      aria-label="Modèle"
                    >
                      {channelTemplates.map((t) => (
                        <option key={t.id} value={t.id}>{t.id === favoriteTemplateId ? `★ ${t.name}` : t.name}</option>
                      ))}
                    </select>
                  )}
                </div>
                {template ? (
                  <>
                    <div className="rounded-xl bg-slate-50 border border-black/5 p-5 text-[17px] leading-relaxed whitespace-pre-wrap text-slate-900">
                      {fillTemplateNodes(template.body, vars)}
                    </div>
                    {channel !== "CALL" && (
                      <div className="flex flex-wrap items-center gap-2">
                        {/* WhatsApp : le message part pré-rempli vers le portable ; au retour, « Message envoyé » (↵) note l'étape. */}
                        {channel === "WHATSAPP" &&
                          (hrefs.whatsapp ? (
                            <button type="button" onClick={() => launch("WHATSAPP")} className="rounded-md bg-brand text-on-brand px-4 py-2 text-sm font-semibold hover:bg-brand-strong" data-testid="open-whatsapp">
                              Ouvrir WhatsApp avec ce message
                            </button>
                          ) : (
                            <span className="text-sm font-medium text-red-600">Pas de portable (06 / 07) : WhatsApp impossible pour ce contact</span>
                          ))}
                        <button type="button" onClick={() => flash("body", fillTemplate(template.body, vars))} className="rounded-md border border-black/15 px-3 py-1.5 text-sm hover:bg-slate-50">
                          {copied === "body" ? "Message copié" : "Copier le message"}
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-slate-500">
                    Aucun modèle pour ce canal.{" "}
                    <Link href="/gestion#modeles" className="text-slate-700 underline hover:text-slate-900">Créer un modèle</Link>
                  </p>
                )}
              </section>
              )}

            </div>

            {/* Résultats : juste sous le message. Ordinateur : toujours à l'écran (le message défile s'il est long) ; téléphone et tablette : barre collée en bas. */}
            <section className="sticky bottom-[var(--rail-space)] z-20 -mx-3 flex max-h-[78dvh] flex-col gap-2 overflow-y-auto rounded-t-2xl border border-black/10 bg-white p-3 sm:p-4 shadow-[0_-10px_30px_rgba(15,23,42,0.12)] sm:-mx-6 lg:static lg:z-auto lg:mx-0 lg:max-h-[26rem] lg:shrink-0 lg:rounded-2xl lg:p-4 lg:shadow-none">
              <h3 className="sr-only">Résultat</h3>
              <OutcomeGrid outcomes={outcomes} active={active} googleReady={googleReady} columns={3} singleRow={mode === "prospect" && outcomes.length <= 7} compact soft onChoose={choose} />

              {active && (
                <OutcomeForm
                  key={`${current.id}-${active.key}`}
                  def={active}
                  email={email}
                  googleReady={googleReady}
                  note={note}
                  onNoteChange={setNote}
                  onSubmit={(fd) => submit(active, fd)}
                  onCancel={() => setActive(null)}
                  onMeetNow={(fd) => runExpress("MEET_NOW", fd)}
                  formRef={formRef}
                  interestedChoices={mode === "prospect" ? { companyId: current.company.id, contactId: current.contact?.id ?? null } : undefined}
                  nextSteps={steps}
                />
              )}

              <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen} className="self-start rounded-md border border-black/15 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 xl:hidden">
              {moreOpen ? "Masquer" : "Note, suites, passer"} {moreOpen ? "▴" : "▾"}
            </button>

            <div className={`${moreOpen ? "flex" : "hidden"} flex-col gap-2.5 xl:grid xl:grid-cols-[minmax(0,1fr)_auto] xl:items-start xl:gap-2`}>
            <div className="xl:col-span-2">
              <NextStepsBar key={`steps-${current.id}`} steps={steps} onChange={setSteps} />
            </div>

              {active?.input !== "reason" && (
                <textarea
                  id="cockpit-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={1}
                  placeholder="Note (optionnelle) — ajoutée à l'historique avec le résultat"
                  className="min-h-[4.5rem] rounded-lg border border-black/15 px-3 py-2 text-sm xl:h-10 xl:min-h-0 xl:resize-y"
                />
              )}

              <div className="flex items-center gap-2 text-sm">
                <button type="button" onClick={skip} disabled={queue.length < 2} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40">
                  Passer
                </button>
                <button type="button" onClick={postpone} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">
                  Reporter au surlendemain
                </button>
              </div>
              </div>
            </section>

            <aside className="flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pr-1">
              <section className="rounded-2xl border border-black/10 bg-white p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold">Historique</h3>
                  <a href={`/companies/${current.company.id}#historique`} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-slate-700 underline hover:text-slate-900">
                    Tout l&apos;historique (statuts, tâches, modifications) ↗
                  </a>
                </div>
                {current.company.notes && <p className="text-sm text-slate-600 italic">{current.company.notes}</p>}
                {current.history.length === 0 ? (
                  <p className="text-sm text-slate-500">Premier contact avec cette entreprise.</p>
                ) : (
                  <ol className="flex max-h-[28rem] flex-col gap-2.5 overflow-y-auto pr-1">
                    {current.history.map((h) => (
                      <li key={h.id} className="text-sm border-l-2 border-slate-200 pl-3">
                        <p className="text-xs text-slate-500">
                          {format(new Date(h.date), "d MMM yyyy", { locale: fr })} · {exchangeLabel(h)}
                          {` · ${h.who}`}
                        </p>
                        <p className="text-slate-800 whitespace-pre-wrap">{h.content}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              {queue.length > 1 && (
                <section className="rounded-2xl border border-black/10 bg-white p-5 flex flex-col gap-2">
                  <h3 className="font-semibold">Ensuite</h3>
                  <ol className="flex flex-col gap-1 text-sm">
                    {queue.slice(1, 6).map((q) => (
                      <li key={q.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {q.company.name}
                          {q.contact && <span className="text-slate-400"> · {q.contact.name}</span>}
                        </span>
                        {q.overdue && <span className="text-xs text-red-600 shrink-0">en retard</span>}
                      </li>
                    ))}
                    {queue.length > 6 && <li className="text-slate-400">+ {queue.length - 6} autre(s)</li>}
                  </ol>
                </section>
              )}
            </aside>
            </div>
          </div>
        )}
        {/* Stats d'appels de la journée et de la session : en bas de Prospecter (collées en bas de l'écran quand la page défile). */}
        {callStats && <CallStatsBar today={callStats} sessionKey={`cockpit:${startedAt}`} className="shrink-0 lg:sticky lg:bottom-3 lg:z-10" />}
      </div>
    </div>
  );
}

/**
 * Filtre de la session en menu déroulant (Tier, plateforme, pertinence) : la pastille montre le choix, le petit triangle ouvre la liste ;
 * choisir recharge la file avec ce filtre (les autres filtres restent).
 */
export function FilterMenu({ label, value, options, testId }: { label: string; value: string; options: { value: string; label: string; option: string; href: string }[]; testId?: string }) {
  const router = useRouter();
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <span
      data-testid={testId}
      className="relative inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-blue-600"
    >
      {label !== "Tier" && <span className="font-medium text-slate-500">{label} :</span>}
      {current.label}
      <ChevronDown aria-hidden className="h-4 w-4 text-slate-500" />
      <select
        value={current.value}
        onChange={(e) => {
          const next = options.find((o) => o.value === e.target.value);
          if (next) router.push(next.href);
        }}
        aria-label={label}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.option}
          </option>
        ))}
      </select>
    </span>
  );
}

function Stat({ label, value, bottom = false, last = false }: { label: string; value: string | null | undefined; bottom?: boolean; last?: boolean }) {
  return (
    <div className={`px-4 py-3 ${last ? "" : "border-r"} ${bottom ? "" : "border-b"} border-black/10`}>
      <dd className="text-lg font-bold text-slate-900 tabular-nums">{value || "—"}</dd>
      <dt className="text-xs text-slate-500">{label}</dt>
    </div>
  );
}

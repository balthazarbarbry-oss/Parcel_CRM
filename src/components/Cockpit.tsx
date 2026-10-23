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
import { LANES, laneOf, reasonOf } from "@/lib/priority";
import { AiMailButton } from "@/components/AiMailButton";
import { Kbd } from "@/components/Kbd";
import { isMobileNumber, phonesOf, whatsappUrl } from "@/lib/contactPlan";
import { LinkedText } from "@/components/LinkedText";
import { OutcomeForm, OutcomeGrid } from "@/components/OutcomePicker";
import { RelevanceSelect } from "@/components/RelevanceSelect";
import { LastCompaniesLink } from "@/components/CompaniesListMemory";
import { CmsSelect } from "@/components/CmsSelect";
import { fillTemplate, fillTemplateNodes, templateVarsFrom } from "@/lib/templateVars";
import { gmailComposeUrl } from "@/lib/gmailCompose";
import { shortUrl } from "@/lib/format";
import { FAMILY_PATTERN, isStageStatus, playFor, type StageOutcomeDef } from "@/lib/stagePlaybook";
import { TemplateEditDialog } from "@/components/TemplateEditDialog";
import { localDay } from "@/lib/dates";
import { mailKindLabel, mailRank } from "@/lib/mailKind";
import { ROLE_LABELS, roleFamilyOf } from "@/lib/rolePitch";
import { AFTER_CALL_PATTERN, bestTemplate, targetLabel } from "@/lib/templateTarget";
import { TIER_COLORS, TIER_HINTS, isTier } from "@/lib/tierRules";
import type { PitchVars } from "@/lib/pitchTypes";
import { PersonalizeButton } from "@/components/PersonalizeButton";
import { nextSlot, slotAt, type Slot } from "@/lib/callSlots";
import { isCycleStage, stageLabel, stageNamePattern } from "@/lib/salesCycle";
import { DOCS_TEMPLATE_ID, WHATSAPP_TEMPLATE_ID } from "@/lib/stageTemplates";
import { LinkedinIcon, MailIcon, PhoneIcon, SmsIcon, VideoIcon, WhatsappIcon } from "@/components/ChannelIcons";
import { COCKPIT_CMS, COCKPIT_RELEVANCE, cockpitFilterQuery, type CockpitFilters } from "@/lib/cockpitFilters";
import {
  companyCmsLabels,
  companyRelevanceLabels,
  interactionTypeLabels,
  type StatusKey,
} from "@/lib/labels";
import { StatusPill } from "@/components/StatusPill";
import { BriefButton } from "@/components/BriefButton";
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
  };
  contact: CockpitContact | null;
  others: (CockpitContact & { stopped: boolean; /** Arrêté sur le canal de la file (pas de « Cibler »). */ stoppedHere: boolean })[];
  history: { id: string; date: string; type: InteractionType; content: string; authorName: string | null }[];
};

type Template = { id: string; name: string; subject: string; body: string; roles?: string[]; cms?: string[]; stage?: string | null };

/** Points d'une action (mêmes règles que « Ma journée ») : appel 3, mail ou message 1, démo décrochée +10, affaire signée +20. */
function pointsFor(def: OutcomeDef, channel: Channel) {
  let p = channel === "CALL" ? 3 : 1;
  if (def.key === "INTERESTED" || def.key === "ST_REVIVED") p += 10;
  if (def.key === "ST_DEPLOYED") p += 20;
  return p;
}
const CELEBRATE: Record<string, string> = { INTERESTED: "Démo décrochée !", ST_REVIVED: "Il revient : démo planifiée !", ST_DEPLOYED: "Déployé ! 🏆", ST_PILOT_1: "Pilote lancé !", ST_DEMO_DONE: "Démo faite !" };
type Confetto = { left: number; delay: number; emoji: string };
type Toast = { ok: boolean; text: string; undo?: boolean; meetLink?: string | null };
type LastAction = { token: UndoToken; restoreId?: string; companyName: string };

const pill = "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold";
const expressBtn = "inline-flex items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors";
const field = "rounded-md border border-black/15 bg-white px-3 py-2 text-sm";

const cleanUrl = shortUrl;
const euros = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
const shortRevenue = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} M€` : n >= 1e3 ? `${Math.round(n / 1e3)} k€` : euros(n);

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

const noSubscribe = () => () => {};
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
  favoriteTemplateId = null,
  session,
  dayPoints = null,
  streak = 0,
  unratedHidden = 0,
  basePath = "/prospecter",
  mode = "prospect",
  day = null,
  laterDay = null,
  subNav = null,
  embedded = false,
  hideCmsFilter = false,
  owner = null,
  filters = { cms: null, rel: [] },
  dayGoal = null,
  slots = [],
}: {
  /** Objectif du jour (page Semaine) : appels et mails à faire aujourd'hui, et déjà faits ce matin. */
  dayGoal?: { calls: number; mails: number; callsDone: number; mailsDone: number } | null;
  /** Créneaux d'appels de l'équipe (Gestion › Cycle de vente). */
  slots?: Slot[];
  /** Plateforme et pertinence choisies pour la session (vides = tout). */
  filters?: CockpitFilters;
  /** Jour choisi depuis « Aujourd'hui » (yyyy-MM-dd) quand ce n'est pas aujourd'hui : la file va jusqu'à ce jour. */
  day?: string | null;
  /** Session d'un jour à venir : ses étapes ne s'ouvrent que ce jour-là (le cycle ne s'avance jamais) ; la file montre aujourd'hui. */
  laterDay?: string | null;
  /** Sous-navigation sous l'en-tête (Mails : étapes Mail 1, Relance 1…). */
  subNav?: React.ReactNode;
  /** Posé dans une page qui a sa propre colonne à gauche (Mails : secteurs et plateformes) : pas de pleine largeur. */
  embedded?: boolean;
  /** La plateforme se choisit dans la colonne de gauche : pas de puces « Plateforme » ici. */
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
  dayPoints?: number | null;
  streak?: number;
  items: CockpitItem[];
  templates: Record<Channel, Template[]>;
  googleReady: boolean;
  meName: string;
  gmailAccountEmail: string | null;
  /** Gmail connecté avec les droits nécessaires : le bouton Mail crée un vrai brouillon (et l'envoi est détecté). */
  mailDrafts: boolean;
  /** Variables personnelles de l'utilisateur pour les modèles (Gestion › Mes variables). */
  myVars: Record<string, string>;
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
  // Côté jeu : points du jour, combo (actions enchaînées sans passer ni reporter), points qui s'envolent, célébration d'une démo.
  const [points, setPoints] = useState(dayPoints ?? 0);
  const [sessionPoints, setSessionPoints] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [burst, setBurst] = useState<{ id: number; text: string } | null>(null);
  const [celebration, setCelebration] = useState<{ id: number; text: string; confetti: Confetto[] } | null>(null);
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
  // Heure du navigateur seulement après l'affichage (le créneau en cours ne se calcule pas côté serveur).
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const autoDial = useSyncExternalStore(subscribeAutoDial, readAutoDial, () => false);
  const formRef = useRef<HTMLFormElement>(null);
  const dialArmed = useRef(false);

  const demoDef = OUTCOMES[channel].find((o) => o.input === "demo")!;

  const queue = useMemo(() => {
    const open = items.filter((i) => !doneIds.has(i.id));
    const rank = (id: string) => skipped.indexOf(id);
    return [...open].sort((a, b) => rank(a.id) - rank(b.id));
  }, [items, doneIds, skipped]);
  const current = queue[0] ?? null;
  const replyTask = !!current && isReplyTask(current.notes);
  const outcomes = outcomesForTask(channel, current?.notes, current?.company.status);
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
  const channelTemplates = templates[channel].filter(
    (t) =>
      !t.id.startsWith("builtin:") || stageFamilies.some((f) => t.id.startsWith(`builtin:${f}:`)) || (docsTask && t.id === DOCS_TEMPLATE_ID) || t.id === WHATSAPP_TEMPLATE_ID
  );
  // Poste du contact : le modèle proposé est celui écrit pour sa fonction (et le CMS de la boutique), et l'accroche et les questions des modèles
  // ([Accroche poste], [Questions poste]) s'y adaptent.
  const roleFamily = roleFamilyOf(current?.contact?.role);
  const best = (list: Template[], match: (t: Template) => boolean) => bestTemplate(list.filter(match), roleFamily, current?.company.cms, !!current?.company.demoUrl)?.id;
  // Mail demandé au téléphone (« Veut un mail », documentation) : un mail « Après appel », pas un premier contact.
  const afterCall = channel === "EMAIL" && (docsTask || !!current?.notes?.startsWith(WANTS_MAIL_NOTE));
  const templateId =
    templateChoice ??
    (current
      ? (afterCall && best(channelTemplates, (t) => AFTER_CALL_PATTERN.test(t.name))) ||
        (docsTask && (channelTemplates.find((t) => !t.id.startsWith("builtin:") && /documentation|plaquette/i.test(t.name))?.id ?? DOCS_TEMPLATE_ID)) ||
        // Étape du cycle de vente (Cold call, Mail 1…) : le modèle qui porte son nom.
        // Modèle de l'étape du schéma (choisie dans l'éditeur, sinon d'après son nom), puis celui du poste du contact parmi eux.
        (current.stage && !replyTask && best(channelTemplates, (t) => (isCycleStage(t.stage) ? stageLabel(t.stage) === current.stage : stageNamePattern(current.stage!).test(t.name)))) ||
        ((stageFamily && best(channelTemplates, (t) => FAMILY_PATTERN[stageFamily].test(t.name))) ||
          defaultTemplateId(channelTemplates, current.followUpNumber, current.notes === LINKEDIN_REQUEST_NOTE, channel === "EMAIL" ? favoriteTemplateId : null))
      : "");
  const template = channelTemplates.find((t) => t.id === templateId);
  const templateTarget = template?.roles?.includes(roleFamily) ? targetLabel(template) : null;
  const roleBadge = template && (templateTarget || (mode === "prospect" && /\[(accroche|questions)[^\]]*poste\]/i.test(template.body))) && (
    <span
      className="whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-inset ring-amber-200"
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
      : templates[c].find(
          (t) => t.id === ((c === "EMAIL" && best(templates[c], (t) => AFTER_CALL_PATTERN.test(t.name))) || best(templates[c], (t) => /premier|contact/i.test(t.name)) || defaultTemplateId(templates[c], 0))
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
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec de l'enregistrement" });
      }
    });
  }

  function reward(def: OutcomeDef) {
    const gained = pointsFor(def, channel);
    const nextCombo = combo + 1;
    setPoints((p) => p + gained);
    setSessionPoints((p) => p + gained);
    setCombo(nextCombo);
    setBestCombo((b) => Math.max(b, nextCombo));
    const milestone = nextCombo === 5 || nextCombo === 10 || nextCombo % 20 === 0;
    fxSeq.current += 1;
    setBurst({ id: fxSeq.current, text: milestone ? `Combo ×${nextCombo} 🔥 +${gained}` : `+${gained}` });
    const party = CELEBRATE[def.key];
    if (party) {
      const emojis = ["🎉", "✨", "🎊", "⭐", "🚀"];
      const confetti = Array.from({ length: 26 }, (_, i) => ({ left: Math.random() * 100, delay: Math.random() * 0.5, emoji: emojis[i % emojis.length] }));
      setCelebration({ id: fxSeq.current, text: `${party} +${gained}`, confetti });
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
        setToast({ ok: false, text: "Ajoute l'email du contact pour lui écrire (touche E)" });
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
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec" });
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
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec de l'annulation" });
      }
    });
  }

  function skip() {
    if (!current || queue.length < 2) return;
    const id = current.id;
    setCombo(0);
    setSkipped((s) => [...s.filter((x) => x !== id), id]);
    // Mémorisé : la tâche reste derrière les autres quelques jours, même après un rechargement.
    skipEntry(id).catch(() => {});
    resetForNext();
  }

  function postpone() {
    if (!current) return;
    const { id, company } = current;
    setCombo(0);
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
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec du report" });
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
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec de la mise à jour du contact" });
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
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec de l'ajout du contact" });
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
        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec du changement de contact" });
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
  const express = (
    current
      ? [
          { key: "C", label: "Appeler", icon: <PhoneIcon />, className: "bg-violet-50 text-violet-900 ring-1 ring-inset ring-violet-200 hover:bg-violet-100", show: !!hrefs.call, href: hrefs.call ?? undefined },
          { key: "M", label: "Mail", icon: <MailIcon />, className: "bg-red-50 text-red-900 ring-1 ring-inset ring-red-200 hover:bg-red-100", show: true, onClick: () => launch("EMAIL") },
          { key: "L", label: "LinkedIn", icon: <LinkedinIcon />, className: "bg-sky-50 text-sky-900 ring-1 ring-inset ring-sky-200 hover:bg-sky-100", show: true, onClick: () => launch("LINKEDIN") },
          { key: "W", label: "WhatsApp", icon: <WhatsappIcon />, className: "bg-green-50 text-green-900 ring-1 ring-inset ring-green-200 hover:bg-green-100", show: !!hrefs.whatsapp, onClick: () => launch("WHATSAPP") },
          { key: "", label: "SMS", icon: <SmsIcon />, className: "bg-slate-50 text-slate-800 ring-1 ring-inset ring-slate-200 hover:bg-slate-100", show: !!hrefs.sms, onClick: () => launch("SMS") },
          { key: "G", label: "Démo + Meet", icon: <VideoIcon />, className: "bg-blue-50 text-blue-900 ring-1 ring-inset ring-blue-200 hover:bg-blue-100", show: true, onClick: () => setActive(demoDef) },
        ]
      : []
  )
    .filter((x) => x.show && !(channel === "EMAIL" && x.key === "M")) // l'onglet Mails a son grand bouton « Envoyer mail »
    .sort((a, b) => Number(b.key === channelFirst) - Number(a.key === channelFirst));

  return (
    <div className={embedded ? "min-w-0" : "mx-[calc(50%-50vw)] px-4 sm:px-6"}>
      <div className="max-w-[1400px] mx-auto flex flex-col gap-4 lg:h-[calc(100dvh-var(--header-h,7rem)-3.5rem)] lg:min-h-[28rem] lg:gap-3">
        <header className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-4 flex-wrap">
            <h1 className="text-2xl font-semibold tracking-tight">{mode === "follow" ? "Clients" : "Prospecter"}</h1>
            {mode === "follow" && (
              <Link href="/suivre" className="rounded-md border border-sky-300 bg-sky-50 px-3 py-1.5 text-sm font-semibold text-sky-900 hover:bg-sky-100">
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
                    c === channel ? "bg-blue-950 text-white" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {CHANNEL_LABELS[c]} <span className={c === channel ? "text-blue-200" : "text-slate-400"}>{counts[c]}</span>
                </Link>
              ))}
            </nav>
            )}
            {mode !== "follow" && canSeeAll && !session && (
              <nav className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 text-sm">
                {(["me", "all"] as const).map((w) => (
                  <Link
                    key={w}
                    href={tabHref(channel, w)}
                    className={`rounded-md px-3 py-1.5 font-medium ${w === who ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}
                  >
                    {w === "me" ? "Ma file" : "Toute l'équipe"}
                  </Link>
                ))}
              </nav>
            )}
          </div>
          <div className="flex items-center gap-4 text-sm text-slate-500">
            {laterDay && (
              <span className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-950" data-testid="later-day">
                Les étapes du <strong>{format(new Date(`${laterDay}T00:00`), "EEEE d MMMM", { locale: fr })}</strong> s&apos;ouvrent ce jour-là : voici celles d&apos;aujourd&apos;hui
              </span>
            )}
            {day && (
              <span className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-amber-950">
                Tâches jusqu&apos;au <strong className="capitalize">{format(new Date(`${day}T00:00`), "EEEE d MMMM", { locale: fr })}</strong>
                <Link href={`${basePath}?canal=${channel}`} className="font-semibold underline">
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
            <span>
              <strong className="text-slate-900">{queue.length}</strong> à traiter · <strong className="text-slate-900">{processed}</strong> traité(s)
            </span>
            {mode === "prospect" && dayGoal && (channel === "CALL" || channel === "EMAIL") && (channel === "CALL" ? dayGoal.calls : dayGoal.mails) > 0 && (
              <span
                className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-950 ring-1 ring-inset ring-blue-200 tabular-nums"
                title="Objectif du jour, calculé d'après tes taux réels pour tenir ton objectif de démos de la semaine (page Semaine)"
                data-testid="day-goal"
              >
                🎯 {(channel === "CALL" ? dayGoal.callsDone : dayGoal.mailsDone) + processed} / {channel === "CALL" ? dayGoal.calls : dayGoal.mails} {channel === "CALL" ? "appels" : "mails"} aujourd&apos;hui
              </span>
            )}
            {mode === "prospect" && channel === "CALL" && mounted && slots.length > 0 && (
              <span className="text-xs text-slate-500" data-testid="cockpit-slot">
                {(() => {
                  const d = new Date(now);
                  const cur = slotAt(slots, d);
                  const next = cur ? null : nextSlot(slots, d);
                  return cur ? `📞 Créneau d'appels jusqu'à ${cur.end}` : next ? `Prochain créneau d'appels à ${next.start}` : "Créneaux d'appels terminés pour aujourd'hui";
                })()}
              </span>
            )}
            {mode === "prospect" && dayPoints !== null && (
              <span className="relative flex items-center gap-1.5">
                <span key={`pts-${points}`} className="anim-pulse-once rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900 tabular-nums" title="Points du jour : appel 3, mail ou message 1, démo décrochée +10">
                  ⭐ {points} pts
                </span>
                {combo >= 2 && (
                  <span key={`combo-${combo}`} className="anim-pulse-once rounded-full bg-orange-500 px-2.5 py-1 text-xs font-bold text-white tabular-nums" title="Actions enchaînées sans passer ni reporter">
                    🔥 ×{combo}
                  </span>
                )}
                {streak > 1 && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700" title="Jours ouvrés d'affilée avec au moins une action">{streak} j d&apos;affilée</span>}
                {burst && (
                  <span key={burst.id} className="anim-float-up pointer-events-none absolute -top-5 left-2 whitespace-nowrap text-sm font-black text-emerald-600">
                    {burst.text}
                  </span>
                )}
              </span>
            )}
            {lastAction && (
              <button type="button" onClick={undoLast} className="rounded-md border border-black/15 bg-white px-2.5 py-1 text-slate-700 hover:bg-slate-50" title={`Annuler la dernière action (${lastAction.companyName})`}>
                ↶ Annuler <Kbd>Z</Kbd>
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

        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm" aria-label="Filtres de la session" data-testid="cockpit-filters">
          {!hideCmsFilter && (
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-600">Plateforme</span>
            {([[null, "Toutes"], ...COCKPIT_CMS] as const).map(([v, label]) => (
              <Link
                key={v ?? "all"}
                href={tabHref(channel, who, { ...filters, cms: v })}
                data-filter={`cms:${v ?? "all"}`}
                aria-current={filters.cms === v ? "true" : undefined}
                className={`rounded-full border px-3 py-1 font-medium ${filters.cms === v ? "border-blue-950 bg-blue-950 text-white" : "border-black/10 bg-white text-slate-600 hover:bg-slate-100"}`}
              >
                {label}
              </Link>
            ))}
          </span>
          )}
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-600">Pertinence</span>
            <Link
              href={tabHref(channel, who, { ...filters, rel: [] })}
              data-filter="rel:all"
              aria-current={filters.rel.length === 0 ? "true" : undefined}
              className={`rounded-full border px-3 py-1 font-medium ${filters.rel.length === 0 ? "border-blue-950 bg-blue-950 text-white" : "border-black/10 bg-white text-slate-600 hover:bg-slate-100"}`}
            >
              Toutes
            </Link>
            {COCKPIT_RELEVANCE.map((r) => {
              const on = filters.rel.includes(r);
              const next = on ? filters.rel.filter((x) => x !== r) : COCKPIT_RELEVANCE.filter((x) => x === r || filters.rel.includes(x));
              return (
                <Link
                  key={r}
                  href={tabHref(channel, who, { ...filters, rel: next })}
                  data-filter={`rel:${r}`}
                  aria-current={on ? "true" : undefined}
                  title="Plusieurs pertinences possibles"
                  className={`rounded-full border px-3 py-1 font-medium ${on ? "border-blue-950 bg-blue-950 text-white" : "border-black/10 bg-white text-slate-600 hover:bg-slate-100"}`}
                >
                  {companyRelevanceLabels[r]}
                </Link>
              );
            })}
          </span>
          {filtered && <span className="text-slate-500">Seules les entreprises filtrées sont dans la file et les compteurs.</span>}
        </nav>

        {session && (
          <div className="rounded-lg border-2 border-violet-200 bg-violet-50 px-4 py-2.5 text-sm flex items-center gap-x-4 gap-y-1 flex-wrap">
            <span className="font-semibold text-violet-950">
              Session sur {session.total} entreprise{session.total > 1 ? "s" : ""} choisie{session.total > 1 ? "s" : ""} dans la liste
            </span>
            {session.skipped.length > 0 && (
              <span className="text-slate-600" title={session.skipped.map((s) => `${s.name} (${s.reason})`).join("\n")}>
                {session.skipped.length} écartée{session.skipped.length > 1 ? "s" : ""} ({[...new Set(session.skipped.map((s) => s.reason))].join(", ")})
              </span>
            )}
            <span className="ml-auto flex items-center gap-4">
              {session.fromLists ? (
                <Link href="/listes" className="text-blue-800 hover:underline">← Retour aux Listes</Link>
              ) : (
                <LastCompaniesLink className="text-blue-800 hover:underline">← Retour à la liste</LastCompaniesLink>
              )}
              <Link href={`/prospecter?canal=${channel}`} className="text-slate-600 hover:underline">
                Quitter la session
              </Link>
            </span>
          </div>
        )}

        {unratedHidden > 0 && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <strong>{unratedHidden}</strong> tâche{unratedHidden > 1 ? "s" : ""} d&apos;entreprises sans pertinence ne {unratedHidden > 1 ? "sont" : "est"} pas dans la file.
            <Link href="/tri" className="font-semibold underline">
              Les classer dans Tri
            </Link>
          </p>
        )}

        <div className="flex items-center gap-3" aria-label="Avancement de la file">
          <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-200 lg:h-2">
            <div
              className={`h-full rounded-full transition-all duration-500 ${channel === "CALL" ? "bg-violet-600" : channel === "EMAIL" ? "bg-red-600" : channel === "WHATSAPP" ? "bg-green-600" : "bg-blue-950"}`}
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
                Annuler <Kbd>Z</Kbd>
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
            {celebration.confetti.map((c, i) => (
              <span key={i} className="anim-confetti absolute top-0 text-2xl" style={{ left: `${c.left}%`, animationDelay: `${c.delay}s` }}>
                {c.emoji}
              </span>
            ))}
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="anim-pop rounded-2xl bg-emerald-600 px-8 py-5 text-center text-3xl font-black text-white shadow-2xl">{celebration.text}</div>
            </div>
          </div>
        )}

        {!current ? (
          <section className="rounded-2xl border border-black/10 bg-white p-10 flex flex-col items-center gap-4 text-center">
            <h2 className="text-xl font-semibold">{session ? "Session terminée 🏁" : `File ${CHANNEL_LABELS[channel].toLowerCase()} terminée 🏁`}</h2>
            {processed > 0 && (
              <div className="flex flex-wrap justify-center gap-2 text-sm">
                <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold">{processed} action{processed > 1 ? "s" : ""}</span>
                <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold">⏱ {timer}</span>
                {sessionPoints > 0 && <span className="rounded-full bg-amber-100 px-3 py-1 font-semibold text-amber-900">⭐ +{sessionPoints} pts</span>}
                {bestCombo >= 2 && <span className="rounded-full bg-orange-100 px-3 py-1 font-semibold text-orange-900">🔥 meilleur combo ×{bestCombo}</span>}
              </div>
            )}
            {mode === "prospect" &&
              !session &&
              (() => {
                const nextChannel = (Object.keys(CHANNEL_LABELS) as Channel[]).filter((c) => c !== channel && counts[c] > 0).sort((a, b) => counts[b] - counts[a])[0];
                return nextChannel ? (
                  <Link href={tabHref(nextChannel)} className="rounded-xl bg-blue-950 px-6 py-3 text-lg font-bold text-white shadow hover:bg-blue-900">
                    Continuer : {CHANNEL_LABELS[nextChannel].toLowerCase()} ({counts[nextChannel]}) →
                  </Link>
                ) : (
                  <Link href="/today" className="rounded-xl bg-emerald-600 px-6 py-3 text-lg font-bold text-white shadow hover:bg-emerald-700">
                    Journée bouclée 🎉 Voir ma journée →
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
                <Link href="/listes" className="rounded-md bg-blue-950 text-white text-sm font-semibold px-4 py-2 hover:bg-blue-900">
                  ← Retour aux Listes
                </Link>
              ) : (
                <LastCompaniesLink className="rounded-md bg-blue-950 text-white text-sm font-semibold px-4 py-2 hover:bg-blue-900">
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
                        const r = await fillProspectQueue(channel, fillCount, { cms: filters.cms ?? undefined, rel: filters.rel.join(",") });
                        setToast({ ok: r.added > 0, text: r.added > 0 ? `${r.added} prospect(s) ajouté(s) à ta file` : "Aucun prospect disponible pour ce canal" });
                        router.refresh();
                      } catch (e) {
                        setToast({ ok: false, text: e instanceof Error ? e.message : "Échec" });
                      }
                    })
                  }
                  className="rounded-md bg-blue-950 text-white text-sm font-semibold px-4 py-2 hover:bg-blue-900 disabled:opacity-60"
                >
                  Remplir ma file
                </button>
              </div>
            )}
            <div className="flex gap-3 text-sm">
              {(Object.keys(CHANNEL_LABELS) as Channel[])
                .filter((c) => c !== channel && counts[c] > 0)
                .map((c) => (
                  <Link key={c} href={tabHref(c)} className="text-blue-800 hover:underline">
                    Passer aux {CHANNEL_LABELS[c].toLowerCase()} ({counts[c]}) →
                  </Link>
                ))}
            </div>
          </section>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[minmax(0,1fr)_auto] lg:items-stretch lg:gap-x-4 lg:gap-y-3">
            <section className="flex flex-col gap-5 rounded-2xl border border-black/10 bg-white p-5 sm:p-6 lg:row-span-2 lg:min-h-0 lg:overflow-y-auto">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    {mode === "prospect" && isTier(current.company.tier) && (
                      <span className={`${pill} ${TIER_COLORS[current.company.tier]}`} title={TIER_HINTS[current.company.tier]} data-testid="cockpit-tier">
                        {current.company.tier}
                      </span>
                    )}
                    <h2 className="text-2xl font-bold tracking-tight truncate">{current.company.name}</h2>
                    {replyTask && <span className={`${pill} bg-emerald-600 text-white`}>Réponse reçue</span>}
                    {current.overdue && <span className={`${pill} bg-red-100 text-red-700`}>En retard</span>}
                    {current.stage ? (
                      <span className={`${pill} bg-violet-100 text-violet-900`} data-testid="cockpit-stage">
                        {current.stage}
                        {current.type === "CALL" && current.followUpNumber > 0 ? ` · essai ${current.followUpNumber + 1}` : ""}
                      </span>
                    ) : (
                      current.followUpNumber > 0 && <span className={`${pill} bg-blue-100 text-blue-800`}>Relance n°{current.followUpNumber}</span>
                    )}
                    {mode === "prospect" && !replyTask && (
                      <span className={`${pill} text-white ${LANES[laneOf(current)].header}`} title={LANES[laneOf(current)].hint}>
                        {reasonOf(current)}
                      </span>
                    )}
                  </div>
                  {current.company.website && (
                    <a href={current.company.website} target="_blank" rel="noopener noreferrer" className="text-blue-800 hover:underline text-sm">
                      {cleanUrl(current.company.website)} ↗
                    </a>
                  )}
                  <div className="mt-2">
                    <RelevanceSelect key={`rel-${current.company.id}`} companyId={current.company.id} relevance={current.company.relevance} large />
                  </div>
                </div>
                <span className="flex shrink-0 flex-col items-end gap-2">
                  <Link
                    href={`/companies/${current.company.id}`}
                    target="_blank"
                    className="rounded-md border border-black/15 px-3 py-1.5 text-sm hover:bg-slate-50"
                  >
                    Fiche complète ↗
                  </Link>
                  <BriefButton key={`brief-${current.company.id}`} companyId={current.company.id} />
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <StatusPill k={current.company.statusKey} compact />
                {current.company.sector && <span className={`${pill} bg-blue-50 text-blue-900`}>{current.company.sector}</span>}
                <CmsSelect key={`cms-${current.company.id}`} companyId={current.company.id} cms={current.company.cms} compact />
                {current.company.score != null && <span className={`${pill} bg-slate-100 text-slate-700`}>Score {current.company.score}</span>}
                {current.company.competitors.map((c) => (
                  <span key={c} className={`${pill} bg-amber-900 text-white`} title="Concurrent déjà en place chez cette entreprise">
                    Concurrent : {c}
                  </span>
                ))}
              </div>

              {current.notes && (
                <p className="rounded-lg border-2 border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-950">
                  À faire : <LinkedText text={current.notes} />
                </p>
              )}
              {replyText && <p className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-950 whitespace-pre-wrap">{replyText}</p>}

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
                      <button className="rounded-md bg-blue-950 text-white text-sm font-semibold px-4 py-2 hover:bg-blue-900">Enregistrer le contact</button>
                      <button type="button" onClick={() => setEditingContact(false)} className="text-sm text-slate-600 hover:underline">
                        Annuler <span className="opacity-60">Échap</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      {current.contact ? (
                        <div>
                          <p className="text-slate-900 flex items-center gap-2 flex-wrap">
                            <span>
                              {channel === "CALL" ? "Demander " : channel === "EMAIL" ? "Écrire à " : "Contacter "}
                              <strong>{current.contact.name}</strong>
                            </span>
                            {current.contact.isDecisionMaker && <span className={`${pill} bg-amber-100 text-amber-800`}>Décideur</span>}
                          </p>
                          {current.contact.role && <p className="text-sm text-slate-500">{current.contact.role}</p>}
                        </div>
                      ) : (
                        <p className="text-sm text-amber-700 font-medium">Aucun contact enregistré.</p>
                      )}
                      <div className="shrink-0 flex items-center gap-3">
                        <button type="button" onClick={() => setEditingContact(true)} className="text-sm text-blue-800 hover:underline">
                          {current.contact ? "Modifier" : "Ajouter"} <Kbd>E</Kbd>
                        </button>
                        {current.contact && (
                          <button type="button" onClick={() => setAddingContact(true)} className="text-sm text-blue-800 hover:underline">
                            + Autre contact <Kbd>A</Kbd>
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
                        className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border-2 border-blue-200 bg-blue-50 p-3"
                      >
                        <p className="sm:col-span-2 font-semibold text-blue-950">Ajouter un contact à {current.company.name}</p>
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
                          <button className="rounded-md bg-blue-950 text-white text-sm font-semibold px-4 py-2 hover:bg-blue-900">Ajouter le contact</button>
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
                            <span title="Repéré d'après la structure de l'adresse : les adresses de personnes passent en premier dans la file de mails" className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${mailKind.className}`}>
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
                        <a href={current.contact.linkedin} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-800 hover:underline wrap-anywhere">
                          Profil LinkedIn : {cleanUrl(current.contact.linkedin)}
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
                              {o.isDecisionMaker && <span className={`${pill} bg-amber-100 text-amber-800 ml-1.5`}>Décideur</span>}
                              {channel === "LINKEDIN" && <span className={`text-xs ml-1.5 ${o.linkedin ? "text-blue-700" : "text-slate-400"}`}>{o.linkedin ? "profil LinkedIn" : "pas de profil"}</span>}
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
                            {x.icon} <Kbd>{x.key}</Kbd>
                          </a>
                        ) : (
                          <button key={x.label} type="button" onClick={x.onClick} title={x.label} aria-label={x.label} className={`${expressBtn} ${x.className}`}>
                            {x.icon} {x.key && <Kbd>{x.key}</Kbd>}
                          </button>
                        )
                      )}
                    </div>

                    {expressPending && (
                      <div className="rounded-lg border-2 border-amber-300 bg-amber-50 px-3 py-2.5 flex items-center gap-3 flex-wrap text-sm">
                        {expressPending.kind === "LINKEDIN" ? (
                          <>
                            <span className="text-amber-900">{expressPending.label}. Qu&apos;as-tu envoyé ?</span>
                            <button
                              type="button"
                              onClick={() => confirmExpress("LINKEDIN_INVITE")}
                              className="rounded-md bg-amber-600 text-white font-semibold px-3 py-1.5 hover:bg-amber-700"
                            >
                              Demande envoyée, à contacter quand acceptée (J+2) {linkedinRequestStep && <Kbd dark>↵</Kbd>}
                            </button>
                            <button
                              type="button"
                              onClick={() => confirmExpress("LINKEDIN")}
                              className="rounded-md bg-amber-600 text-white font-semibold px-3 py-1.5 hover:bg-amber-700"
                            >
                              Message (relances selon la cadence) {!linkedinRequestStep && <Kbd dark>↵</Kbd>}
                            </button>
                          </>
                        ) : (
                          <>
                            <span className="text-amber-900">
                              {expressPending.label}. {waitingForMail ? "Envoie-le depuis Gmail : je le détecte tout seul. Déjà envoyé ?" : "C'est envoyé ?"}
                            </span>
                            <button type="button" onClick={() => confirmExpress()} className="rounded-md bg-amber-600 text-white font-semibold px-3 py-1.5 hover:bg-amber-700">
                              Oui, noter{expressPending.kind === "EMAIL" ? (replyTask ? " + relance dans 3 jours" : " + planifier les relances") : ""} <Kbd dark>↵</Kbd>
                            </button>
                          </>
                        )}
                        <button type="button" onClick={() => setExpressPending(null)} className="text-amber-900 hover:underline">
                          Non
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                      {current.company.linkedin && (
                        <a className="text-blue-800 hover:underline" href={current.company.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn société</a>
                      )}
                      {current.contact && current.contact.name !== "Contact" && (
                        <a className="text-blue-800 hover:underline" href={linkedinSearch} target="_blank" rel="noopener noreferrer">
                          Chercher {current.contact.name.split(" ")[0]} sur LinkedIn
                        </a>
                      )}
                      {current.company.siren && (
                        <>
                          <a className="text-blue-800 hover:underline" href={`https://annuaire-entreprises.data.gouv.fr/entreprise/${current.company.siren.replace(/\s/g, "")}`} target="_blank" rel="noopener noreferrer">
                            Annuaire des entreprises
                          </a>
                          <a className="text-blue-800 hover:underline" href={`https://www.pappers.fr/recherche?q=${current.company.siren.replace(/\s/g, "")}`} target="_blank" rel="noopener noreferrer">
                            Pappers
                          </a>
                        </>
                      )}
                      {current.company.instagram && (
                        <a className="text-blue-800 hover:underline" href={current.company.instagram} target="_blank" rel="noopener noreferrer">Instagram</a>
                      )}
                    </div>
                  </>
                )}
              </div>

              <dl className="grid grid-cols-3 rounded-xl border border-black/10 overflow-hidden">
                <Stat label="Produits" value={current.company.productCount?.toLocaleString("fr-FR")} />
                <Stat label="Prix moyen" value={current.company.avgPrice != null ? euros(current.company.avgPrice) : null} />
                <Stat label="CA" value={current.company.revenue != null ? shortRevenue(current.company.revenue) : null} last />
                <Stat label="Visites / mois" value={current.company.monthlyVisits != null ? `~${current.company.monthlyVisits.toLocaleString("fr-FR")}` : null} bottom />
                <Stat label="Effectif" value={current.company.size} bottom />
                <Stat label="Ville" value={current.company.city} bottom last />
              </dl>
            </section>

            <aside className="flex flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
              {channel === "EMAIL" && (
                <section className="rounded-2xl border-2 border-red-200 bg-red-50/40 p-5 flex flex-col gap-3">
                  {replyTask ? (
                    <p className="text-sm text-slate-700">
                      Le brouillon sera une réponse dans le fil de discussion de {current.contact?.name ?? "ce contact"} : formule d&apos;appel et signature, à toi d&apos;écrire le reste.
                    </p>
                  ) : template ? (
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide whitespace-nowrap">Mail qui sera dans le brouillon</span>
                          {roleBadge}
                          {canSeeAll && (
                            <button
                            type="button"
                            onClick={() => setEditingTemplate(true)}
                            className="rounded-md border border-black/15 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            title="Modifier ce modèle"
                          >
                            ✎ Modifier
                          </button>
                          )}
                        </span>
                        {channelTemplates.length > 1 && (
                          <select
                            value={templateId}
                            onChange={(e) => setTemplateChoice(e.target.value)}
                            className="rounded-md border border-black/15 bg-white px-2 py-1 text-sm max-w-[55%]"
                            aria-label="Modèle"
                          >
                            {channelTemplates.map((t) => (
                              <option key={t.id} value={t.id}>{t.id === favoriteTemplateId ? `★ ${t.name}` : t.name}</option>
                            ))}
                          </select>
                        )}
                        {channel === "EMAIL" && template && <FavoriteStar key={`${template.id}:${favoriteTemplateId}`} templateId={template.id} favorite={template.id === favoriteTemplateId} />}
                      </div>
                      <p className="text-sm">
                        <span className="text-slate-500">Objet : </span>
                        <span className="font-semibold">{fillTemplateNodes(template.subject, vars)}</span>
                      </p>
                      <div className="rounded-xl bg-white border border-black/10 p-4 text-[15px] leading-relaxed whitespace-pre-wrap text-slate-800">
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
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      Aucun modèle de mail.{" "}
                      <Link href="/gestion#modeles" className="text-blue-800 hover:underline">Créer un modèle</Link>
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => launch("EMAIL")}
                    disabled={pending}
                    className="flex items-center justify-between gap-3 rounded-xl bg-red-600 text-white px-5 py-3.5 text-left hover:bg-red-700 disabled:opacity-70 transition-colors"
                  >
                    <span className="flex flex-col">
                      <span className="text-lg font-bold">{pending ? "Création du brouillon…" : replyTask ? "Répondre par mail" : "Envoyer mail"}</span>
                      <span className="text-xs font-normal text-red-100">
                        {hrefs.mail
                          ? mailDrafts
                            ? "Aperçu du mail tel qu'il partira (signature et pièces jointes comprises) : relis, modifie si besoin, puis envoie"
                            : "Ouvre Gmail avec le mail pré-rempli"
                          : "Ajoute d'abord l'email du contact (touche E)"}
                      </span>
                    </span>
                    <Kbd dark>M</Kbd>
                  </button>
                  {hrefs.mail && !replyTask && (
                    <AiMailButton
                      key={`${current.id}:${current.contact?.id ?? ""}`}
                      companyId={current.company.id}
                      contactId={current.contact?.id ?? null}
                      label="Rédiger ce mail avec l'IA (personnalisé d'après le site et l'historique)"
                      className="inline-flex items-center justify-center gap-2 rounded-xl border-2 border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-800 hover:bg-violet-100"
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
                </section>
              )}

              {channel !== "EMAIL" && (
              <section className="rounded-2xl border border-black/10 bg-white p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2">
                    <h3 className="text-lg font-bold">{channel === "CALL" ? "Script d'appel" : "Message"}</h3>
                    {roleBadge}
                    {canSeeAll && template && (
                      <button
                            type="button"
                            onClick={() => setEditingTemplate(true)}
                            className="rounded-md border border-black/15 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            title="Modifier ce modèle"
                          >
                            ✎ Modifier
                          </button>
                    )}
                  </span>
                  {channelTemplates.length > 0 && (
                    <select
                      value={templateId}
                      onChange={(e) => setTemplateChoice(e.target.value)}
                      className="rounded-md border border-black/15 px-2 py-1 text-sm max-w-[55%]"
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
                            <button type="button" onClick={() => launch("WHATSAPP")} className="rounded-md bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700" data-testid="open-whatsapp">
                              Ouvrir WhatsApp avec ce message <Kbd dark>W</Kbd>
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
                    <Link href="/gestion#modeles" className="text-blue-800 hover:underline">Créer un modèle</Link>
                  </p>
                )}
              </section>
              )}

              <section className="rounded-2xl border border-black/10 bg-white p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold">Historique</h3>
                  <a href={`/companies/${current.company.id}#historique`} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-blue-800 hover:underline">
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
                          {format(new Date(h.date), "d MMM yyyy", { locale: fr })} · {interactionTypeLabels[h.type]}
                          {h.authorName ? ` · ${h.authorName}` : ""}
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

            {/* Résultats : toujours à l'écran. Ordinateur : sous la colonne de droite ; téléphone et tablette : barre collée en bas. */}
            <section className="sticky bottom-0 z-20 -mx-4 flex max-h-[78dvh] flex-col gap-2 overflow-y-auto rounded-t-2xl border border-black/10 bg-white p-3 sm:p-4 shadow-[0_-10px_30px_rgba(15,23,42,0.12)] sm:-mx-6 lg:static lg:z-auto lg:col-start-2 lg:row-start-2 lg:mx-0 lg:max-h-[26rem] lg:rounded-2xl lg:p-4 lg:shadow-none">
              <h3 className="sr-only">Résultat</h3>
              <OutcomeGrid outcomes={outcomes} active={active} googleReady={googleReady} columns={3} singleRow={mode === "prospect" && outcomes.length <= 7} compact onChoose={choose} />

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
                  Passer <Kbd>S</Kbd>
                </button>
                <button type="button" onClick={postpone} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">
                  Reporter au surlendemain <Kbd>D</Kbd>
                </button>
              </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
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

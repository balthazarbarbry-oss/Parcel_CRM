"use client";

import { CircleCheck, Pencil, X } from "lucide-react";
import { LogActionDialog } from "@/components/LogActionDialog";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { logWhatsappMessage } from "@/app/actions";
import { hasRealName, isMobileNumber, whatsappUrl } from "@/lib/contactPlan";
import { fillTemplate, fillTemplateNodes, lastTouchOf, templateVarsFrom } from "@/lib/templateVars";
import { gmailComposeUrl } from "@/lib/gmailCompose";
import { GoogleMeetButton } from "@/components/SessionRunner";
import { LinkedinIcon, MailIcon, PhoneIcon, WhatsappIcon } from "@/components/ChannelIcons";
import { CompanyFacts, ContactCard, OtherContacts, type CompanyFactsData, type ProspectContact } from "@/components/ProspectInfo";
import { OutcomePicker } from "@/components/OutcomePicker";
import { FAMILY_PATTERN, STAGE_GOALS, isStageStatus, playFor } from "@/lib/stagePlaybook";
import { TemplateEditDialog } from "@/components/TemplateEditDialog";
import { MailComposer, type MailRequest } from "@/components/MailComposer";
import { FavoriteStar } from "@/components/FavoriteStar";
import type { CompanyCms, PipelineStatus } from "@/generated/prisma";
import { bestTemplate, forTier } from "@/lib/templateTarget";
import { mailPain, type CompanyPain, type PainNode } from "@/lib/painPoints";
import { MAIL_STEPS } from "@/lib/salesCycle";
import { roleFamilyOf, type RoleFamily } from "@/lib/rolePitch";
import type { PitchVars } from "@/lib/pitchTypes";
import { PersonalizeButton } from "@/components/PersonalizeButton";

type TemplateData = { id: string; name: string; subject: string; body: string; roles?: string[]; cms?: string[]; sectors?: string[]; tiers?: string[] };
type Channel = "CALL" | "EMAIL" | "LINKEDIN";

/**
 * Modèle proposé par défaut : celui de la famille de l'action (relance, confirmation de démo…) écrit pour la fonction du contact et le CMS
 * de la boutique, sinon le premier contact.
 */
function pickDefault(all: TemplateData[], family: keyof typeof FAMILY_PATTERN, favorite: string | null, role: RoleFamily, cms: CompanyCms | null, demo: boolean, sector: string | null, tier: string | null) {
  const templates = forTier(all, tier);
  const own = bestTemplate(templates.filter((t) => FAMILY_PATTERN[family].test(t.name)), role, cms, demo, sector, tier);
  // Un modèle écrit pour le secteur ou le Tier de la boutique passe avant tout, même le favori.
  if (own?.sectors?.length || own?.tiers?.length) return own.id;
  // ★ Modèle favori : par défaut pour un nouveau mail (les autres actions gardent le modèle de leur famille).
  if (family === "FIRST" && favorite && templates.some((t) => t.id === favorite)) return favorite;
  if (own) return own.id;
  if (family === "FIRST") return templates[0]?.id ?? "";
  return templates.find((t) => FAMILY_PATTERN.FIRST.test(t.name) && !t.id.startsWith("builtin:"))?.id ?? templates.find((t) => !t.id.startsWith("builtin:"))?.id ?? "";
}

const buttonBase = "inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition-colors shrink-0";

export type QuickContact = ProspectContact & { email: string | null; phone: string | null };

const PANEL_HEAD: Record<Channel, string> = {
  CALL: "border-violet-200 bg-violet-50 text-violet-800",
  EMAIL: "border-red-200 bg-red-50 text-red-800",
  LINKEDIN: "border-sky-200 bg-sky-50 text-sky-900",
};

export function QuickLaunch({
  companyId,
  company,
  companyLinkedin,
  contact: defaultContact,
  contactsByChannel,
  contacts = [],
  templates,
  gmailAccountEmail,
  googleReady = false,
  meName = null,
  extraVars,
  companyCms = null,
  demoUrl = null,
  pitch = {},
  mailDrafts = false,
  myVars,
  pains,
  status,
  tier,
  contacted = { CALL: false, EMAIL: false, LINKEDIN: false },
  canEditTemplates = false,
  favoriteTemplateId = null,
  primary = null,
  whatsappTemplate = null,
  touches = [],
}: {
  /** Échanges de la fiche (contact, canal, date) : le dernier contact avec la personne visée, que les relances citent ([Fil rouge]). */
  touches?: { contactId: string | null; type: string; subject: string | null; date: string }[];
  companyId: string;
  company: CompanyFactsData & { name: string };
  companyLinkedin: string | null;
  contact: QuickContact | null;
  contactsByChannel?: Record<Channel, QuickContact | null>;
  /** Tous les contacts de l'entreprise (décideur d'abord) : les autres sont listés sous le contact ciblé. */
  contacts?: QuickContact[];
  templates: Record<Channel, TemplateData[]>;
  gmailAccountEmail: string | null;
  googleReady?: boolean;
  meName?: string | null;
  extraVars?: { productCount?: number | null; cms?: string | null };
  /** CMS de la boutique : un modèle écrit pour un autre CMS n'est pas proposé. */
  companyCms?: CompanyCms | null;
  /** Démo de Parcel sur leur catalogue (variable [Lien démo] ; le mail « démo » passe alors en premier). */
  demoUrl?: string | null;
  /** Personnalisation écrite par l'IA d'après le site. */
  pitch?: PitchVars;
  /** Gmail connecté avec les droits nécessaires : « Créer le brouillon » enregistre un vrai brouillon pré-rempli dans Gmail. */
  mailDrafts?: boolean;
  myVars?: Record<string, string>;
  /** Pain points (grille, segment et problèmes retenus) et mails déjà envoyés à chaque contact : le problème du secteur de chaque mail. */
  pains?: { grid: PainNode[]; segmentId: string | null; points: CompanyPain[]; sent: Record<string, number> };
  /** Étape de la pipeline : les boutons, les modèles et les résultats proposés s'y adaptent. */
  status: PipelineStatus;
  tier?: string | null;
  /** Un premier essai a déjà été fait sur ce canal : les boutons passent en « Relance ». */
  contacted?: Record<Channel, boolean>;
  /** Peut modifier les modèles (pas les profils restreints). */
  canEditTemplates?: boolean;
  /** ★ Modèle de mail favori de l'utilisateur. */
  favoriteTemplateId?: string | null;
  /** Canal de la prochaine étape (cycle ou tâche prévue) : son bouton est le bouton principal, les autres restent discrets. */
  primary?: Channel | "WHATSAPP" | null;
  /** Message WhatsApp de prospection (modèle de l'étape « WhatsApp », le tien ou celui par défaut), rempli pour le contact au moment d'ouvrir. */
  whatsappTemplate?: string | null;
}) {
  const [editingTemplate, setEditingTemplate] = useState(false);
  // Contact ciblé par canal (message ou invitation LinkedIn, appel, mail) : par défaut le meilleur contact du canal, sinon celui qu'on choisit.
  const [targeted, setTargeted] = useState<Partial<Record<Channel, string>>>({});
  const [open, setOpen] = useState<Channel | null>(null);
  const [logging, setLogging] = useState(false);
  // WhatsApp : vers un portable (06 / 07) seulement. On ouvre la conversation avec le message du modèle, puis on demande si le message est
  // parti pour le noter (l'étape WhatsApp du cycle due aujourd'hui est alors faite ; un seul message, pas de relance).
  const router = useRouter();
  const [waAsked, setWaAsked] = useState<{ contactId: string; name: string } | null>(null);
  const [waNoted, setWaNoted] = useState(false);
  const [waPending, startWa] = useTransition();
  const waContact = (contacts.length ? contacts : defaultContact ? [defaultContact] : []).find((c) => c.phones.some((p) => isMobileNumber(p)));
  const waPhone = waContact?.phones.find((p) => isMobileNumber(p)) ?? null;
  function openWhatsapp() {
    if (!waContact || !waPhone) return;
    const first = hasRealName(waContact.name) ? waContact.name.trim().split(/\s+/)[0] : "";
    const text = whatsappTemplate
      ? fillTemplate(
          whatsappTemplate,
          templateVarsFrom({
            lastTouch: lastTouchOf(touches, waContact.id),
            contactName: waContact.name,
            contactRole: waContact.role,
            contactEmail: waContact.email,
            contactPhone: waPhone,
            companyName: company.name,
            city: company.companyCity,
            sector: company.companySector,
            website: company.companyWebsite,
            productCount: extraVars?.productCount,
            cms: extraVars?.cms,
            competitors: company.companyCompetitors,
            demoUrl,
            pitch,
            pain: pains ? mailPain(pains.grid, { sector: company.companySector, painSegmentId: pains.segmentId, painPoints: pains.points }, roleFamilyOf(waContact.role), 0) : null,
            meName,
            custom: myVars,
          })
        )
      : `Bonjour${first ? ` ${first}` : ""}, ${meName ? `${meName} de Parcel` : "Parcel"}. J'ai essayé de vous joindre au sujet de ${company.name} : quand seriez-vous disponible pour un court échange ?`;
    window.open(whatsappUrl(waPhone, text)!, "_blank", "noopener,noreferrer");
    setWaNoted(false);
    setWaAsked({ contactId: waContact.id, name: waContact.name });
  }
  function noteWhatsapp() {
    if (!waAsked) return;
    startWa(async () => {
      await logWhatsappMessage(companyId, waAsked.contactId);
      setWaAsked(null);
      setWaNoted(true);
      router.refresh();
    });
  }
  const [draftState, setDraftState] = useState<{ pending: boolean; text: string | null; ok: boolean }>({ pending: false, text: null, ok: true });
  // Modèle choisi à la main, par canal et par type d'action (l'action change avec l'étape : le choix ne doit pas la suivre).
  const [picked, setPicked] = useState<Record<string, string>>({});

  const plays = {
    CALL: playFor(status, "CALL", contacted.CALL),
    EMAIL: playFor(status, "EMAIL", contacted.EMAIL),
    LINKEDIN: playFor(status, "LINKEDIN", contacted.LINKEDIN),
  };

  // Fenêtre d'envoi : le mail rempli à relire, puis « Envoyer maintenant » depuis le CRM ou « Brouillon Gmail ».
  const [composer, setComposer] = useState<MailRequest | null>(null);
  function createDraft(contactId: string | null | undefined, templateId: string | undefined, thread: boolean) {
    setDraftState({ pending: false, text: null, ok: true });
    setComposer({ companyId, contactId: contactId ?? null, templateId, thread });
  }

  const buttons: { key: Channel; className: string; icon: React.ReactNode; tone: string; shortcut: string }[] = [
    { key: "CALL", className: "bg-violet-500 hover:bg-violet-600", icon: <PhoneIcon />, tone: "text-violet-600", shortcut: "C" },
    { key: "EMAIL", className: "bg-red-500 hover:bg-red-600", icon: <MailIcon />, tone: "text-red-600", shortcut: "M" },
    { key: "LINKEDIN", className: "bg-sky-600 hover:bg-sky-700", icon: <LinkedinIcon />, tone: "text-sky-700", shortcut: "L" },
  ];

  // Raccourcis de la fiche : C appel, M mail, L LinkedIn, W WhatsApp, J « J'ai fait… », Échap ferme le panneau (N : note rapide).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (logging || composer || editingTemplate || document.querySelector('[role="dialog"]')) return;
      const k = e.key.toLowerCase();
      const go: Record<string, () => void> = {
        c: () => setOpen("CALL"),
        m: () => setOpen("EMAIL"),
        l: () => setOpen("LINKEDIN"),
        j: () => setLogging(true),
        ...(waPhone ? { w: openWhatsapp } : {}),
      };
      if (k === "escape") return setOpen(null);
      if (!go[k]) return;
      e.preventDefault();
      go[k]();
      mainBar.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const secondary = "inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300 transition-colors hover:bg-slate-50 shrink-0";
  const miniSecondary = "bg-white text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50";

  // Barre d'actions qui reste visible sous la barre du haut quand on descend dans la fiche (Appel, Mail, Message à portée de clic).
  const mainBar = useRef<HTMLDivElement>(null);
  const miniBar = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const bar = mainBar.current;
    const header = document.querySelector("header");
    if (!bar) return;
    const offset = () => header?.getBoundingClientRect().height ?? 0;
    const place = () => {
      if (miniBar.current) miniBar.current.style.top = `${offset()}px`;
    };
    place();
    const seen = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < offset()), { rootMargin: `-${Math.round(offset())}px 0px 0px 0px` });
    seen.observe(bar);
    const resized = header ? new ResizeObserver(place) : null;
    if (header) resized?.observe(header);
    return () => {
      seen.disconnect();
      resized?.disconnect();
    };
  }, []);

  const play = open ? plays[open] : null;
  // Chaque canal cible le meilleur contact de l'entreprise (décideur, donnée disponible), pas forcément le contact principal.
  const chosenContact = open ? contacts.find((c) => c.id === targeted[open]) : undefined;
  const contact = chosenContact ?? (open && contactsByChannel?.[open]) ?? defaultContact;
  const others = contacts.filter((c) => c.id !== contact?.id);
  // Ses modèles du Tier de la fiche (et ceux pour tous), plus les modèles par défaut de l'action en cours (jamais ceux des autres étapes).
  const list = open && play ? forTier(templates[open], tier).filter((t) => !t.id.startsWith("builtin:") || [play.family, ...(play.also ?? [])].some((f) => t.id.startsWith(`builtin:${f}:`))) : [];
  const pickKey = open && play ? `${open}:${play.family}` : "";
  const templateId = open && play ? (picked[pickKey] && list.some((t) => t.id === picked[pickKey]) ? picked[pickKey] : pickDefault(list, play.family, open === "EMAIL" ? favoriteTemplateId : null, roleFamilyOf(contact?.role), companyCms, !!demoUrl, company.companySector ?? null, tier ?? null)) : "";
  const template = list.find((t) => t.id === templateId);
  // Problème du secteur : un autre à chaque relance (Mail 1, Relance 1…), choisi selon la fonction du contact.
  const mailStep = open === "EMAIL" && contact ? Math.min(pains?.sent[contact.id] ?? 0, MAIL_STEPS.length - 1) : 0;
  const pain = pains ? mailPain(pains.grid, { sector: company.companySector, painSegmentId: pains.segmentId, painPoints: pains.points }, roleFamilyOf(contact?.role), mailStep) : null;
  const vars = templateVarsFrom({
    lastTouch: lastTouchOf(touches, contact?.id),
    contactName: contact?.name,
    contactRole: contact?.role,
    contactEmail: contact?.email,
    contactPhone: contact?.phone,
    companyName: company.name,
    city: company.companyCity,
    sector: company.companySector,
    website: company.companyWebsite,
    productCount: extraVars?.productCount,
    cms: extraVars?.cms,
    competitors: company.companyCompetitors,
    demoUrl,
    pitch,
    pain,
    meName,
    custom: myVars,
  });
  const subject = template ? fillTemplate(template.subject, vars) : "";
  const body = template ? fillTemplate(template.body, vars) : "";

  const templateSelect = open && list.length > 0 && (
    <span className="flex items-center gap-2">
      {canEditTemplates && template && (
        <button type="button" onClick={() => setEditingTemplate(true)} title="Modifier ce modèle" className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
          <Pencil aria-hidden className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />
          Modifier
        </button>
      )}
    <label className="flex items-center gap-2 text-xs">
      <span className="text-slate-500">Modèle</span>
      <select
        value={templateId}
        onChange={(e) => setPicked((p) => ({ ...p, [pickKey]: e.target.value }))}
        className="max-w-[12rem] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
      >
        {list.map((t) => (
          <option key={t.id} value={t.id}>{t.id === favoriteTemplateId ? `★ ${t.name}` : t.name}</option>
        ))}
      </select>
    </label>
    {open === "EMAIL" && template && <FavoriteStar key={`${template.id}:${favoriteTemplateId}`} templateId={template.id} favorite={template.id === favoriteTemplateId} />}
    {open === "EMAIL" && template && company.companyWebsite && <PersonalizeButton companyId={companyId} done={Object.keys(pitch).length > 0} />}
    </span>
  );

  return (
    <div className="flex flex-col gap-3">
      {composer && (
        <MailComposer
          request={composer}
          onClose={() => setComposer(null)}
          onSent={(to, r) => setDraftState({ pending: false, text: `✓ Mail envoyé à ${to} depuis le CRM — ${r?.summary ?? "noté dans l'historique"}.`, ok: true })}
          onDrafted={(label, r) =>
            setDraftState({ pending: false, text: `${label}${r.missing?.length ? ` — à compléter : ${r.missing.join(", ")}` : ""}${r.warning ? ` — ${r.warning}` : ""}. Envoie-le depuis Gmail : le CRM le détecte tout seul.`, ok: !r.warning })
          }
        />
      )}
      <div ref={mainBar} id="quick-actions" className="flex flex-wrap items-center gap-2 scroll-mt-28">
        {/* Le canal de la prochaine étape d'abord, en bouton principal ; les autres canaux en boutons discrets. */}
        {[...buttons].sort((a, b) => Number(b.key === primary) - Number(a.key === primary)).map((b) => (
          <button
            key={b.key}
            type="button"
            title={`${plays[b.key].label}`}
            aria-label={plays[b.key].label}
            data-launch={b.key}
            data-primary={b.key === primary ? "1" : undefined}
            onClick={() => setOpen((o) => (o === b.key ? null : b.key))}
            className={`${b.key === primary ? `${buttonBase} h-10 px-5 ${b.className}` : secondary} ${open === b.key ? "ring-2 ring-offset-2 ring-slate-400" : ""}`}
          >
            <span className={b.key === primary ? "" : b.tone}>{b.icon}</span>
            {plays[b.key].pill}
          </button>
        ))}
        {waPhone && (
          <button
            type="button"
            onClick={openWhatsapp}
            title="Écrire sur WhatsApp (message pré-rempli)"
            aria-label="Écrire sur WhatsApp"
            className={primary === "WHATSAPP" ? `${buttonBase} h-10 px-5 bg-green-600 hover:bg-green-700` : secondary}
            data-testid="quick-whatsapp"
            data-primary={primary === "WHATSAPP" ? "1" : undefined}
          >
            <span className={primary === "WHATSAPP" ? "" : "text-emerald-600"}>
              <WhatsappIcon />
            </span>
            WhatsApp
          </button>
        )}
        <button
          type="button"
          onClick={() => setLogging(true)}
          title="Noter un appel, un mail ou un message déjà fait (hors du CRM) : la suite se planifie toute seule"
          className={secondary}
        >
          <CircleCheck aria-hidden className="h-4 w-4 text-emerald-600" />
          J&apos;ai fait…
        </button>
      </div>
      {waAsked && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-950" data-testid="whatsapp-confirm">
          <span>WhatsApp ouvert pour {waAsked.name}, message pré-rempli. Tu l&apos;as envoyé ?</span>
          <button type="button" onClick={noteWhatsapp} disabled={waPending} className="rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50">
            Oui, noter sur la fiche
          </button>
          <button type="button" onClick={() => setWaAsked(null)} className="text-xs font-medium text-green-900 hover:underline">
            Non
          </button>
        </div>
      )}
      {waNoted && (
        <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-900">
          ✓ Message WhatsApp noté sur la fiche (étape WhatsApp du cycle faite). Pas de relance : quand il répond, « Réponse WhatsApp reçue ».
        </p>
      )}
      {logging && (
        <LogActionDialog
          companyId={companyId}
          companyName={company.name}
          status={status}
          tier={tier}
          contacts={contacts.length ? contacts.map((c) => ({ id: c.id, name: c.name, email: c.email })) : defaultContact ? [{ id: defaultContact.id, name: defaultContact.name, email: defaultContact.email }] : []}
          defaultContactId={(contactsByChannel?.EMAIL ?? defaultContact)?.id ?? null}
          googleReady={googleReady}
          onClose={() => setLogging(false)}
        />
      )}

      <div ref={miniBar} aria-hidden={!stuck} className={`glass-bar fixed inset-x-0 z-[9] border-b border-black/10 shadow-sm ${stuck ? "" : "hidden"}`} data-testid="quick-actions-sticky">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-2 px-6 py-2">
          <span className="mr-2 min-w-0 max-w-[16rem] truncate text-sm font-bold text-slate-800">{company.name}</span>
          {buttons.map((b) => (
            <button
              key={b.key}
              type="button"
              tabIndex={stuck ? 0 : -1}
              title={plays[b.key].label}
              aria-label={plays[b.key].label}
              onClick={() => {
                setOpen(b.key);
                mainBar.current?.scrollIntoView({ block: "start", behavior: "smooth" });
              }}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${b.key === primary ? `text-white ${b.className}` : miniSecondary}`}
            >
              <span className={b.key === primary ? "" : b.tone}>{b.icon}</span>
              {plays[b.key].pill}
            </button>
          ))}
          {waPhone && (
            <button type="button" tabIndex={stuck ? 0 : -1} onClick={openWhatsapp} title="Écrire sur WhatsApp (message pré-rempli)" aria-label="Écrire sur WhatsApp" className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${primary === "WHATSAPP" ? "bg-green-600 text-white hover:bg-green-700" : miniSecondary}`}>
              <WhatsappIcon className={`h-3.5 w-3.5 ${primary === "WHATSAPP" ? "" : "text-emerald-600"}`} />
              WhatsApp
            </button>
          )}
          <button
            type="button"
            tabIndex={stuck ? 0 : -1}
            onClick={() => setLogging(true)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${miniSecondary}`}
          >
            <CircleCheck aria-hidden className="h-3.5 w-3.5 text-emerald-600" />
            J&apos;ai fait…
          </button>
        </div>
      </div>

      {open && play && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className={`flex items-center justify-between gap-3 border-b px-5 py-3 ${PANEL_HEAD[open]}`}>
            <p className="flex min-w-0 items-baseline gap-2">
              <span className="text-base font-bold">{play.title}</span>
              <span className="truncate text-sm opacity-70">{company.name}</span>
            </p>
            <button
              type="button"
              onClick={() => setOpen(null)}
              aria-label="Fermer"
              title="Fermer"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-black/5"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          </div>
          {isStageStatus(status) && (
            <p className="border-b border-slate-100 bg-slate-50 px-5 py-2 text-sm text-slate-700">{STAGE_GOALS[status]}</p>
          )}

          <div className="grid gap-5 p-5 text-sm lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <div className="flex flex-col gap-4">
              <ContactCard
                channel={open}
                contact={contact}
                companyName={company.name}
                companyLinkedin={companyLinkedin}
                options={contacts}
                onChoose={(id) => setTargeted((t) => ({ ...t, [open]: id }))}
              >
                {open === "CALL" && <GoogleMeetButton companyName={company.name} attendeeEmail={contact?.email} />}
              </ContactCard>
              <OtherContacts channel={open} contacts={others} onPick={(id) => setTargeted((t) => ({ ...t, [open]: id }))} />
              <CompanyFacts data={{ ...company, companyLinkedin }} />
              <OutcomePicker key={open} companyId={companyId} channel={open} email={contact?.email ?? null} googleReady={googleReady} status={status} tier={tier} contactId={contact?.id ?? null} />
            </div>

            <div className="flex flex-col gap-4">
              {open === "EMAIL" && (
                <div className="flex flex-col gap-3 rounded-xl border-2 border-red-200 bg-red-50/40 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-red-700">Le mail</h3>
                    {templateSelect}
                  </div>
                  {template ? (
                    <>
                      <div className="flex flex-col gap-1">
                        <span className="text-xs font-bold uppercase tracking-wide text-slate-500">Objet</span>
                        <p className="text-base font-semibold text-slate-900">{fillTemplateNodes(template.subject, vars)}</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-3">
                        <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">Message</p>
                        <p className="whitespace-pre-wrap leading-relaxed text-slate-800">{fillTemplateNodes(template.body, vars)}</p>
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-slate-500">Aucun modèle de mail : crée-en un dans Gestion.</p>
                  )}

                  {contact?.email ? (
                    mailDrafts ? (
                      <button
                        type="button"
                        disabled={draftState.pending || !template}
                        onClick={() => createDraft(contact.id, template?.id, play.threaded)}
                        className="flex flex-col items-start rounded-lg bg-red-600 px-4 py-3 text-left text-white transition-colors hover:bg-red-700 disabled:opacity-70"
                      >
                        <span className="text-base font-bold">{draftState.pending ? "Création du brouillon…" : play.send}</span>
                        <span className="text-xs font-normal text-red-100">Aperçu du mail tel qu&apos;il partira (signature et pièces jointes comprises) : relis, modifie si besoin, puis envoie</span>
                      </button>
                    ) : (
                      <a
                        href={gmailComposeUrl({ to: contact.email, subject, body, authuser: gmailAccountEmail })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex flex-col items-start rounded-lg bg-red-600 px-4 py-3 text-white transition-colors hover:bg-red-700"
                      >
                        <span className="text-base font-bold">{play.send}</span>
                        <span className="text-xs font-normal text-red-100">Ouvre Gmail avec le mail pré-rempli</span>
                      </a>
                    )
                  ) : (
                    <span className="font-medium text-red-600">Aucun email connu : ajoute-le à gauche pour écrire à ce contact.</span>
                  )}
                  {draftState.text && <p className={`text-xs ${draftState.ok ? "text-emerald-700" : "text-amber-700"}`}>{draftState.text}</p>}

                  {template && contact?.email && (
                    <a
                      href={`mailto:${contact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
                      className="self-start text-xs text-blue-800 hover:underline"
                    >
                      Ou l&apos;ouvrir dans mon client mail →
                    </a>
                  )}
                </div>
              )}

              {open !== "EMAIL" && (
                <section
                  className={`overflow-hidden rounded-xl border-2 ${open === "CALL" ? "border-violet-200 bg-violet-50" : "border-slate-200 bg-slate-50"}`}
                >
                  <div className="flex items-center justify-between gap-3 px-4 pt-3">
                    <h3 className={`text-xs font-bold uppercase tracking-wide ${open === "CALL" ? "text-violet-700" : "text-slate-500"}`}>
                      {open === "CALL" && play.kind !== "stage" ? "Pitch" : "Script"}
                    </h3>
                    {templateSelect}
                  </div>
                  {template ? (
                    <p className="whitespace-pre-wrap px-4 pb-4 pt-2 text-[15px] leading-relaxed text-slate-900">{fillTemplateNodes(template.body, vars)}</p>
                  ) : (
                    <p className="px-4 pb-4 pt-2 text-sm text-slate-500">Aucun modèle : crée-en un dans Gestion.</p>
                  )}
                </section>
              )}
            </div>
          </div>
        </div>
      )}
      {editingTemplate && open && template && (
        <TemplateEditDialog
          key={template.id}
          template={template}
          channel={open}
          previewVars={vars}
          onClose={() => setEditingTemplate(false)}
          onSaved={(id) => {
            setPicked((p) => ({ ...p, [pickKey]: id }));
            setEditingTemplate(false);
          }}
        />
      )}
    </div>
  );
}

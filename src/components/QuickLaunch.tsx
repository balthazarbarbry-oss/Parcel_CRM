"use client";

import { useState } from "react";
import { fillTemplate, fillTemplateNodes, templateVarsFrom } from "@/lib/templateVars";
import { gmailComposeUrl } from "@/lib/gmailCompose";
import { CompanyInfo, CopyButton, GoogleMeetButton, type CompanyInfoData } from "@/components/SessionRunner";
import { OutcomePicker } from "@/components/OutcomePicker";

type TemplateData = { id: string; name: string; subject: string; body: string };
type Channel = "CALL" | "EMAIL" | "LINKEDIN";

function pickDefault(templates: TemplateData[]) {
  return templates.find((t) => /premier|contact/i.test(t.name))?.id ?? templates[0]?.id ?? "";
}

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.362 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.338 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 6-10 7L2 6" />
    </svg>
  );
}

function LinkedinIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5">
      <rect x="2" y="2" width="20" height="20" rx="3" fill="none" stroke="currentColor" strokeWidth={2} />
      <circle cx="7.2" cy="8" r="1.4" />
      <rect x="6" y="10.5" width="2.4" height="7.5" />
      <path d="M11.5 10.5h2.3v1.1c.5-.8 1.4-1.3 2.5-1.3 2 0 3.2 1.3 3.2 3.9v3.8h-2.4v-3.4c0-1.2-.5-2-1.6-2-.8 0-1.4.6-1.6 1.2-.1.2-.1.5-.1.8v3.4h-2.3v-7.5Z" />
    </svg>
  );
}

const buttonBase = "inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-white transition-colors shrink-0";

function InfoField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">{label}</span>
      <div className="text-sm text-slate-800">{children}</div>
    </div>
  );
}

type QuickContact = { id: string; name: string; email: string | null; phone: string | null; role?: string | null; linkedin?: string | null };

export function QuickLaunch({
  companyId,
  company,
  companyLinkedin,
  contact: defaultContact,
  contactsByChannel,
  templates,
  gmailAccountEmail,
  googleReady = false,
  meName = null,
  extraVars,
  mailDrafts = false,
  myVars,
}: {
  companyId: string;
  company: CompanyInfoData & { name: string };
  companyLinkedin: string | null;
  contact: QuickContact | null;
  contactsByChannel?: Record<Channel, QuickContact | null>;
  templates: Record<Channel, TemplateData[]>;
  gmailAccountEmail: string | null;
  googleReady?: boolean;
  meName?: string | null;
  extraVars?: { productCount?: number | null; cms?: string | null };
  /** Gmail connecté avec les droits nécessaires : « Créer le brouillon » enregistre un vrai brouillon pré-rempli dans Gmail. */
  mailDrafts?: boolean;
  myVars?: Record<string, string>;
}) {
  const [open, setOpen] = useState<Channel | null>(null);
  const [draftState, setDraftState] = useState<{ pending: boolean; text: string | null; ok: boolean }>({ pending: false, text: null, ok: true });

  // Fenêtre ouverte tout de suite (clic de l'utilisateur) pour ne pas être bloquée pendant la création du brouillon.
  async function createDraft(contactId: string | null | undefined, templateId: string | undefined) {
    const popup = window.open("about:blank", "_blank");
    setDraftState({ pending: true, text: null, ok: true });
    try {
      const res = await fetch("/api/mail/draft", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ companyId, contactId: contactId ?? null, templateId }),
      });
      const r = (await res.json()) as { ok: boolean; error?: string; url?: string; mode?: string; missing?: string[]; threaded?: boolean; warning?: string };
      if (!r.ok || !r.url) throw new Error(r.error ?? "Brouillon impossible");
      if (popup) popup.location.href = r.url;
      else window.open(r.url, "_blank");
      const parts = [
        r.mode === "draft" ? (r.threaded ? "Brouillon créé dans le fil du premier mail" : "Brouillon Gmail créé, tout est pré-rempli") : "Mail ouvert dans Gmail",
        r.missing?.length ? `à compléter : ${r.missing.join(", ")}` : null,
        r.warning ?? null,
      ].filter(Boolean);
      setDraftState({ pending: false, text: `${parts.join(" — ")}. Envoie-le depuis Gmail : le CRM le détecte tout seul.`, ok: !r.warning });
    } catch (e) {
      popup?.close();
      setDraftState({ pending: false, text: e instanceof Error ? e.message : "Brouillon impossible", ok: false });
    }
  }
  const [templateIds, setTemplateIds] = useState<Record<Channel, string>>({
    CALL: pickDefault(templates.CALL),
    EMAIL: pickDefault(templates.EMAIL),
    LINKEDIN: pickDefault(templates.LINKEDIN),
  });

  const buttons: { key: Channel; label: string; pillLabel: string; className: string; icon: React.ReactNode }[] = [
    { key: "CALL", label: "Lancer un cold call", pillLabel: "Appeler", className: "bg-violet-500 hover:bg-violet-600", icon: <PhoneIcon /> },
    { key: "EMAIL", label: "Envoyer un mail", pillLabel: "Envoyer Mail", className: "bg-red-500 hover:bg-red-600", icon: <MailIcon /> },
    { key: "LINKEDIN", label: "Envoyer un message LinkedIn", pillLabel: "Envoyer message", className: "bg-blue-950 hover:bg-blue-900", icon: <LinkedinIcon /> },
  ];

  // Chaque canal cible le meilleur contact de l'entreprise (décideur, donnée disponible), pas forcément le contact principal.
  const contact = (open && contactsByChannel?.[open]) || defaultContact;
  const linkedinUrl = contact?.linkedin ?? companyLinkedin;
  const list = open ? templates[open] : [];
  const templateId = open ? templateIds[open] : "";
  const template = list.find((t) => t.id === templateId);
  const vars = templateVarsFrom({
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
    meName,
    custom: myVars,
  });
  const subject = template ? fillTemplate(template.subject, vars) : "";
  const body = template ? fillTemplate(template.body, vars) : "";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        {buttons.map((b) => (
          <button
            key={b.key}
            type="button"
            title={b.label}
            aria-label={b.label}
            onClick={() => setOpen((o) => (o === b.key ? null : b.key))}
            className={`${buttonBase} ${b.className} ${open === b.key ? "ring-2 ring-offset-2 ring-slate-400" : ""}`}
          >
            {b.icon}
            {b.pillLabel}
          </button>
        ))}
      </div>

      {open && (
        <div className="rounded-lg border border-black/10 bg-white p-4 text-sm grid md:grid-cols-2 gap-5">
          <div className="flex flex-col gap-3">
            <div>
              <p className="font-bold text-base text-slate-900">{company.name}</p>
              {company.companyWebsite && (
                <a
                  href={company.companyWebsite}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-blue-800 hover:underline"
                >
                  {company.companyWebsite.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                </a>
              )}
              <p className="text-xs text-slate-500 mt-1">
                {[company.companySector, company.companyCity].filter(Boolean).join(" · ") || "Secteur non renseigné"}
                {company.companyScore != null && ` · score ${company.companyScore}`}
              </p>
            </div>

            <div className="rounded-lg border border-black/10 bg-slate-50 p-3 flex flex-col gap-2">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">
                {open === "CALL" ? "Contact" : open === "EMAIL" ? "Destinataire" : "Profil LinkedIn"}
              </span>

              {open === "CALL" && (
                <>
                  {contact?.name && <p className="font-semibold text-slate-900">{contact.name}</p>}
                  {contact?.phone ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <a href={`tel:${contact.phone.replace(/\s/g, "")}`} className="text-xl font-bold text-slate-900 hover:underline">
                        {contact.phone}
                      </a>
                      <CopyButton value={contact.phone} />
                    </div>
                  ) : (
                    <span className="text-red-600 font-medium">Non renseigné</span>
                  )}
                  <GoogleMeetButton companyName={company.name} attendeeEmail={contact?.email} />
                </>
              )}

              {open === "EMAIL" && (
                contact?.email ? (
                  <div className="flex flex-col gap-1">
                    {contact.name && <p className="font-semibold text-slate-900">{contact.name}</p>}
                    <div className="flex items-center gap-2 flex-wrap">
                      <a href={`mailto:${contact.email}`} className="font-semibold text-blue-800 hover:underline break-all">
                        {contact.email}
                      </a>
                      <CopyButton value={contact.email} />
                    </div>
                  </div>
                ) : (
                  <span className="text-red-600 font-medium">Aucun email connu</span>
                )
              )}

              {open === "LINKEDIN" && (
                linkedinUrl ? (
                  <a
                    href={linkedinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-blue-800 hover:underline break-all"
                  >
                    {linkedinUrl.replace(/^https?:\/\/(www\.)?/, "")}
                  </a>
                ) : (
                  <span className="text-red-600 font-medium">Non renseigné</span>
                )
              )}
            </div>

            <CompanyInfo entry={company} />
          </div>

          <div className="flex flex-col gap-3">
            {open === "EMAIL" && (
              <div className="rounded-lg border-2 border-red-200 bg-red-50/40 p-3 flex flex-col gap-3">
                {contact?.email ? (
                  mailDrafts ? (
                    <button
                      type="button"
                      disabled={draftState.pending}
                      onClick={() => createDraft(contact.id, template?.id)}
                      className="flex flex-col items-start rounded-lg bg-red-600 text-white px-4 py-3 text-left hover:bg-red-700 disabled:opacity-70 transition-colors"
                    >
                      <span className="text-base font-bold">{draftState.pending ? "Création du brouillon…" : "Envoyer mail"}</span>
                      <span className="text-xs font-normal text-red-100">Crée le brouillon Gmail pré-rempli : tu n&apos;as plus qu&apos;à cliquer sur « Envoyer » dans Gmail</span>
                    </button>
                  ) : (
                    <a
                      href={gmailComposeUrl({ to: contact.email, subject, body, authuser: gmailAccountEmail })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex flex-col items-start rounded-lg bg-red-600 text-white px-4 py-3 hover:bg-red-700 transition-colors"
                    >
                      <span className="text-base font-bold">Envoyer mail</span>
                      <span className="text-xs font-normal text-red-100">Ouvre Gmail avec le mail pré-rempli</span>
                    </a>
                  )
                ) : (
                  <span className="text-red-600 font-medium">Aucun email connu : ajoute-le sur la fiche pour écrire à ce contact.</span>
                )}
                {draftState.text && <p className={`text-xs ${draftState.ok ? "text-emerald-700" : "text-amber-700"}`}>{draftState.text}</p>}

                {list.length > 0 && (
                  <label className="flex items-center gap-2 text-xs">
                    <span className="text-slate-600">Modèle</span>
                    <select
                      value={templateId}
                      onChange={(e) => setTemplateIds((ids) => ({ ...ids, [open]: e.target.value }))}
                      className="border border-black/15 rounded-md px-2 py-1 text-xs bg-white"
                    >
                      {list.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </label>
                )}
                {template ? (
                  <>
                    <InfoField label="Objet">{fillTemplateNodes(template.subject, vars)}</InfoField>
                    <div className="rounded-lg border border-black/10 bg-white p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wide mb-1.5 text-slate-400">Message</p>
                      <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">{fillTemplateNodes(template.body, vars)}</p>
                    </div>
                    {contact?.email && (
                      <a
                        href={`mailto:${contact.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}
                        className="text-blue-800 hover:underline text-xs self-start"
                      >
                        Ou l&apos;ouvrir dans mon client mail →
                      </a>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-slate-500">Aucun modèle de mail : crée-en un dans Gestion.</p>
                )}
              </div>
            )}

            <OutcomePicker key={open} companyId={companyId} channel={open} email={contact?.email ?? null} googleReady={googleReady} />

            {open !== "EMAIL" && list.length > 0 && (
              <label className="flex items-center gap-2 text-xs">
                <span className="text-slate-600">Modèle</span>
                <select
                  value={templateId}
                  onChange={(e) => setTemplateIds((ids) => ({ ...ids, [open]: e.target.value }))}
                  className="border border-black/15 rounded-md px-2 py-1 text-xs"
                >
                  {list.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </label>
            )}

            {open !== "EMAIL" && template && (
              <div
                className={`rounded-lg border-2 p-3 flex-1 ${
                  open === "CALL" ? "border-violet-200 bg-violet-50" : "border-black/10 bg-slate-50"
                }`}
              >
                <p
                  className={`text-[11px] font-bold uppercase tracking-wide mb-1.5 ${
                    open === "CALL" ? "text-violet-700" : "text-slate-400"
                  }`}
                >
                  {open === "CALL" ? "Pitch" : "Script"}
                </p>
                <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">{fillTemplateNodes(template.body, vars)}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

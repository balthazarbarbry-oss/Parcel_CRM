"use client";

import { ExternalLink } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { saveContactDetail } from "@/app/actions";
import { CopyButton } from "@/components/CopyButton";
import { hasRealName, isMobileNumber } from "@/lib/contactPlan";
import { mailKindLabel, mailRank } from "@/lib/mailKind";
import { cleanHref, euros, formatPhone, revenueOrNet, shortUrl } from "@/lib/format";

type Channel = "CALL" | "EMAIL" | "LINKEDIN";

export type ProspectContact = {
  id: string;
  name: string;
  role: string | null;
  isDecisionMaker: boolean;
  phones: string[];
  emails: string[];
  linkedin: string | null;
  /** Canaux arrêtés pour ce contact (profil introuvable, pas intéressé, demande LinkedIn non acceptée en 2 semaines…). */
  stopped?: string[];
};

const CHANNEL_NAME: Record<Channel, string> = { CALL: "Appel", EMAIL: "Mail", LINKEDIN: "LinkedIn" };
const isStopped = (c: ProspectContact, channel: Channel) => !!c.stopped?.includes(channel);

const THEME: Record<Channel, { title: string; bar: string; avatar: string }> = {
  CALL: { title: "Contact à appeler", bar: "bg-violet-50 text-violet-700 border-violet-200", avatar: "bg-violet-600" },
  EMAIL: { title: "Destinataire", bar: "bg-red-50 text-red-700 border-red-200", avatar: "bg-red-500" },
  LINKEDIN: { title: "Profil LinkedIn", bar: "bg-blue-50 text-blue-900 border-blue-200", avatar: "bg-blue-950" },
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("") || "?";

const displayName = (c: { name: string }) => (hasRealName(c.name) ? c.name : "Contact sans nom");

/** Saisie rapide d'une coordonnée manquante : elle est enregistrée sur le contact sans quitter la prospection. */
function InlineAdd({ contactId, field, label, placeholder }: { contactId: string; field: "phone" | "email" | "linkedin"; label: string; placeholder: string }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setError(null);
    setWarning(null);
    startTransition(async () => {
      try {
        const r = await saveContactDetail(contactId, field, value);
        setWarning(r.warning);
        setValue("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Enregistrement impossible");
      }
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      className="flex flex-col gap-1.5"
    >
      <div className="flex gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={label}
          placeholder={placeholder}
          inputMode={field === "phone" ? "tel" : field === "email" ? "email" : "url"}
          className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={pending || !value.trim()}
          className="shrink-0 rounded-lg bg-blue-950 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50"
        >
          {pending ? "…" : "Ajouter"}
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {warning && <p className="text-xs font-medium text-amber-700">Enregistré. Attention : {warning}</p>}
    </form>
  );
}

function Missing({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5">
      <p className="text-sm font-semibold text-amber-900">{title}</p>
      {children}
    </div>
  );
}

function CopyRow({ value, children, big }: { value: string; children: ReactNode; big?: boolean }) {
  return (
    <div className={`flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 ${big ? "py-2.5" : "py-2"}`}>
      <div className="flex min-w-0 flex-1 items-center gap-2 flex-wrap">{children}</div>
      <CopyButton value={value} />
    </div>
  );
}

/** La personne à contacter sur ce canal : identité lisible, coordonnées en grand avec copie en un clic, ajout rapide de ce qui manque. */
const missingFor = (channel: Channel, c: ProspectContact) =>
  isStopped(c, channel)
    ? ` — ${CHANNEL_NAME[channel]} arrêté`
    : channel === "LINKEDIN" ? (c.linkedin ? "" : " — pas de profil") : channel === "CALL" ? (c.phones.length ? "" : " — pas de numéro") : c.emails.length ? "" : " — pas d'email";

export function ContactCard({
  channel,
  contact,
  companyName,
  companyLinkedin,
  options,
  onChoose,
  children,
}: {
  channel: Channel;
  contact: ProspectContact | null;
  companyName: string;
  companyLinkedin: string | null;
  /** Tous les contacts de l'entreprise : avec `onChoose`, on choisit à qui s'adresse l'action (message, invitation, appel, mail). */
  options?: ProspectContact[];
  onChoose?: (contactId: string) => void;
  children?: ReactNode;
}) {
  const theme = THEME[channel];
  const first = contact && hasRealName(contact.name) ? contact.name.split(" ")[0] : null;
  const searchUrl = `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${contact && hasRealName(contact.name) ? contact.name : ""} ${companyName}`.trim())}`;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <h3 className={`border-b px-4 py-2 text-xs font-bold uppercase tracking-wide ${theme.bar}`}>{theme.title}</h3>
      <div className="flex flex-col gap-3 p-4">
        {options && options.length > 1 && onChoose && (
          <label className="flex flex-col gap-1 text-xs">
            <span className="font-bold uppercase tracking-wide text-slate-500">
              {channel === "LINKEDIN" ? "Envoyer à (message ou invitation)" : channel === "CALL" ? "Appeler" : "Écrire à"}
            </span>
            <select
              value={contact?.id ?? ""}
              onChange={(e) => onChoose(e.target.value)}
              aria-label="Contact ciblé"
              className="rounded-lg border-2 border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
            >
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {displayName(o)}
                  {o.role ? ` · ${o.role}` : ""}
                  {o.isDecisionMaker ? " (décideur)" : ""}
                  {missingFor(channel, o)}
                </option>
              ))}
            </select>
          </label>
        )}
        {contact ? (
          <div className="flex items-center gap-3">
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${theme.avatar}`}>
              {hasRealName(contact.name) ? initials(contact.name) : "?"}
            </span>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-lg font-bold leading-tight text-slate-900">
                <span className={hasRealName(contact.name) ? "" : "italic font-medium text-slate-500"}>{displayName(contact)}</span>
                {contact.isDecisionMaker && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Décideur</span>
                )}
              </p>
              {contact.role && <p className="text-sm text-slate-500">{contact.role}</p>}
            </div>
          </div>
        ) : (
          <Missing title="Aucun contact enregistré pour cette entreprise">
            <a href="#contacts" className="text-sm font-semibold text-blue-800 hover:underline">
              Ajouter un contact ↓
            </a>
          </Missing>
        )}

        {contact && isStopped(contact, channel) && (
          <p className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-700">
            <strong>{CHANNEL_NAME[channel]} arrêté</strong> pour {displayName(contact)}
            {channel === "LINKEDIN" ? " (profil introuvable, pas intéressé ou demande non acceptée en 2 semaines)" : ""}. Choisis un autre contact, ou
            reprends-le dans l&apos;onglet Contacts.
          </p>
        )}

        {contact && channel === "CALL" && (
          <>
            {contact.phones.length > 0 ? (
              <div className="flex flex-col gap-2">
                {contact.phones.map((p, i) => (
                  <CopyRow key={p} value={p} big={i === 0}>
                    <a
                      href={`tel:${p.replace(/\s/g, "")}`}
                      className={`${i === 0 ? "text-2xl" : "text-lg"} font-bold tabular-nums tracking-tight text-slate-900 hover:underline`}
                    >
                      {formatPhone(p)}
                    </a>
                    {isMobileNumber(p) && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">Mobile</span>}
                  </CopyRow>
                ))}
              </div>
            ) : (
              <Missing title={`Aucun numéro pour ${first ?? "ce contact"}`}>
                <InlineAdd contactId={contact.id} field="phone" label="Numéro de téléphone" placeholder="Ajouter un numéro (06 12 34 56 78)" />
              </Missing>
            )}
            {children}
          </>
        )}

        {contact && channel === "EMAIL" &&
          (contact.emails.length > 0 ? (
            <div className="flex flex-col gap-2">
              {contact.emails.map((m) => (
                <CopyRow key={m} value={m}>
                  <a href={`mailto:${m}`} className="wrap-anywhere text-base font-semibold text-blue-800 hover:underline">
                    {m}
                  </a>
                  {(() => {
                    const kind = mailKindLabel(mailRank(m, { contactName: contact.name, companyName }));
                    return kind ? <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${kind.className}`}>{kind.text}</span> : null;
                  })()}
                </CopyRow>
              ))}
            </div>
          ) : (
            <Missing title={`Aucun email pour ${first ?? "ce contact"}`}>
              <InlineAdd contactId={contact.id} field="email" label="Adresse email" placeholder="Ajouter une adresse email" />
            </Missing>
          ))}

        {contact && channel === "LINKEDIN" && (
          <>
            {contact.linkedin ? (
              <a
                href={cleanHref(contact.linkedin)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-blue-900 hover:bg-blue-100"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-bold">Ouvrir le profil LinkedIn</span>
                  <span className="block truncate text-xs text-blue-800/80">{shortUrl(contact.linkedin)}</span>
                </span>
                <ExternalLink aria-hidden className="h-4 w-4 shrink-0" />
              </a>
            ) : (
              <Missing title={`Pas de profil LinkedIn pour ${first ?? "ce contact"}`}>
                <a href={searchUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-blue-800 hover:underline">
                  {first ? `Chercher ${first} sur LinkedIn` : "Chercher sur LinkedIn"}
                </a>
                <InlineAdd contactId={contact.id} field="linkedin" label="Profil LinkedIn" placeholder="Coller l'URL du profil" />
              </Missing>
            )}
            {companyLinkedin && (
              <a
                href={cleanHref(companyLinkedin)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm hover:bg-slate-100"
              >
                <span className="min-w-0">
                  <span className="block font-semibold text-slate-800">Page LinkedIn de l&apos;entreprise</span>
                  <span className="block truncate text-xs text-slate-500">{shortUrl(companyLinkedin)}</span>
                </span>
                <ExternalLink aria-hidden className="h-4 w-4 shrink-0" />
              </a>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** Les autres personnes de l'entreprise, avec la coordonnée utile sur ce canal (un numéro quand on appelle, un email quand on écrit…). */
export function OtherContacts({ channel, contacts, onPick }: { channel: Channel; contacts: ProspectContact[]; onPick?: (contactId: string) => void }) {
  if (contacts.length === 0) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white">
      <h3 className="border-b border-slate-100 px-4 py-2 text-xs font-bold uppercase tracking-wide text-slate-500">Autres contacts ({contacts.length})</h3>
      <ul className="divide-y divide-black/5">
        {contacts.map((c) => {
          const value = channel === "CALL" ? c.phones[0] : channel === "EMAIL" ? c.emails[0] : c.linkedin;
          return (
            <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-semibold text-slate-900">
                  {displayName(c)}
                  {c.isDecisionMaker && <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 align-middle text-xs font-semibold text-amber-800">Décideur</span>}
                </span>
                {c.role && <span className="block truncate text-xs text-slate-500">{c.role}</span>}
              </span>
              {onPick && !isStopped(c, channel) && (
                <button type="button" onClick={() => onPick(c.id)} className="shrink-0 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium hover:bg-slate-100">
                  Cibler
                </button>
              )}
              {isStopped(c, channel) ? (
                <span className="shrink-0 text-xs font-medium text-slate-500">{CHANNEL_NAME[channel]} arrêté</span>
              ) : value ? (
                <span className="flex shrink-0 items-center gap-2">
                  {channel === "LINKEDIN" ? (
                    <a href={cleanHref(value)} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-800 hover:underline">
                      Profil
                    </a>
                  ) : (
                    <>
                      <span className="font-semibold tabular-nums text-slate-800">{channel === "CALL" ? formatPhone(value) : value}</span>
                      <CopyButton value={value} />
                    </>
                  )}
                </span>
              ) : (
                <span className="shrink-0 text-xs text-slate-500">{channel === "CALL" ? "pas de numéro" : channel === "EMAIL" ? "pas d'email" : "pas de profil"}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export type CompanyFactsData = {
  companyWebsite: string | null;
  companyLinkedin?: string | null;
  companySector: string | null;
  companyCity: string | null;
  companyScore: number | null;
  companySize: string | null;
  companyRevenue: number | null;
  companyRevenueYear?: string | null;
  /** Résultat net (annuaire sans CA publié) : affiché à la place du chiffre d'affaires. */
  companyNetIncome?: number | null;
  companyNetIncomeYear?: string | null;
  companyNotes: string | null;
  companyProductCount?: number | null;
  companyAvgPrice?: number | null;
  companyMonthlyVisits?: number | null;
  companyCms?: string | null;
  /** Concurrents déjà en place chez l'entreprise (Ask Dialog, iAdvize…). */
  companyCompetitors?: string[];
};

/** L'entreprise en un coup d'œil : liens, chiffres clés avec leur intitulé, notes. Seules les informations connues sont affichées. */
export function CompanyFacts({ data, title = "L'entreprise" }: { data: CompanyFactsData; title?: string }) {
  const facts: [string, string][] = [];
  if (data.companySector) facts.push(["Secteur", data.companySector]);
  if (data.companyCity) facts.push(["Ville", data.companyCity]);
  if (data.companySize) facts.push(["Effectif", data.companySize]);
  const money = revenueOrNet({ revenue: data.companyRevenue, revenueYear: data.companyRevenueYear, netIncome: data.companyNetIncome, netIncomeYear: data.companyNetIncomeYear });
  if (money) facts.push([money.label, money.value]);
  if (data.companyProductCount != null) facts.push(["Produits", data.companyProductCount.toLocaleString("fr-FR")]);
  if (data.companyAvgPrice != null) facts.push(["Prix moyen", euros(data.companyAvgPrice)]);
  if (data.companyMonthlyVisits != null) facts.push(["Visites / mois", `~${data.companyMonthlyVisits.toLocaleString("fr-FR")}`]);
  if (data.companyCms) facts.push(["CMS", data.companyCms]);
  const hasLinks = !!data.companyWebsite;
  const competitors = data.companyCompetitors ?? [];
  if (!facts.length && !hasLinks && !data.companyNotes && data.companyScore == null && competitors.length === 0) return null;

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">{title}</h3>
      </div>
      {competitors.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-4 pt-3">
          <span className="text-xs font-bold uppercase tracking-wide text-amber-900">Concurrent en place</span>
          {competitors.map((c) => (
            <span key={c} className="rounded-full bg-amber-900 px-2.5 py-0.5 text-xs font-bold text-white">
              {c}
            </span>
          ))}
        </div>
      )}
      {data.companyWebsite && (
        <div className="px-4 pt-3">
          <a
            href={cleanHref(data.companyWebsite)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-900 hover:bg-blue-100"
          >
            <span className="truncate">{shortUrl(data.companyWebsite)}</span>
            <ExternalLink aria-hidden className="h-4 w-4 shrink-0" />
          </a>
        </div>
      )}
      {facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-4">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
              <dd className="break-words text-sm font-semibold text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {data.companyNotes && (
        <div className="mx-4 mb-4 mt-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
          <p className="text-xs font-bold uppercase tracking-wide text-amber-700">Notes</p>
          <p className="max-h-40 overflow-auto whitespace-pre-wrap text-sm text-slate-800">{data.companyNotes}</p>
        </div>
      )}
    </section>
  );
}

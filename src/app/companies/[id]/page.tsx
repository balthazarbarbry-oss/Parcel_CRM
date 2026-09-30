import { notFound } from "next/navigation";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { syncProspectingStatuses } from "@/lib/statusSync";
import {
  createCalendarEntry,
  createContact,
  createNote,
  deleteCalendarEntry,
  deleteCompany,
  deleteContact,
  deleteInteraction,
  markNoResponse,
  setPrimaryContact,
  updateCalendarEntryStatus,
  updateCompany,
  updateContact,
  addCompanyTag,
  removeCompanyTag,
  logProspectionAction,
  resumeContact,
} from "@/app/actions";
import { canFollowUp } from "@/lib/followUps";
import { DoneButton, NoResponseButton } from "@/components/StatusButtons";
import { CallOutcomeButtons } from "@/components/CallOutcomeButtons";
import { FollowUpBadge } from "@/components/FollowUpBadge";
import { StatusSelect } from "@/components/StatusSelect";
import { RelevanceSelect } from "@/components/RelevanceSelect";
import { CmsSelect } from "@/components/CmsSelect";
import { AssigneeSelect } from "@/components/AssigneeSelect";
import { EmailComposer } from "@/components/EmailComposer";
import { ConfirmButton } from "@/components/ConfirmButton";
import { QuickLaunch } from "@/components/QuickLaunch";
import { phonesOf, pickForChannel, sortContacts } from "@/lib/contactPlan";
import { LinkedText } from "@/components/LinkedText";
import { LastCompaniesLink } from "@/components/CompaniesListMemory";
import { googleCalendarUrl } from "@/lib/gcal";
import { currentUser } from "@/lib/currentUser";
import { getGoogleAccount, hasGmailAccess, isGoogleConfigured } from "@/lib/google";
import { getMyVars } from "@/lib/myVars";
import {
  calendarEntryTypeColors,
  companyCmsLabels,
  calendarEntryTypeLabels,
  hasTime,
  interactionTypeLabels,
  pipelineStatusColors,
  pipelineStatusLabels,
  pipelineStatusOrder,
} from "@/lib/labels";
import { isSmtpConfigured } from "@/lib/mail";

export const dynamic = "force-dynamic";

const input = "border border-black/15 rounded-md px-3 py-2 text-sm";
const primaryBtn = "rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900 transition-colors";
const link = "text-blue-800 hover:underline break-all";

export default async function CompanyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await syncProspectingStatuses({ companyId: id });

  const [company, templates, linkedinTemplates, callTemplates, users, user] = await Promise.all([
    prisma.company.findUnique({
      where: { id },
      include: {
        contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
        interactions: { orderBy: { date: "desc" }, include: { contact: true } },
        statusChanges: { orderBy: { createdAt: "desc" } },
        calendarEntries: {
          where: { OR: [{ status: "PLANNED" }, { status: "DONE" }] },
          orderBy: { date: "asc" },
          include: { contact: true },
        },
      },
    }),
    prisma.emailTemplate.findMany({ where: { channel: "EMAIL" }, orderBy: { name: "asc" } }),
    prisma.emailTemplate.findMany({ where: { channel: "LINKEDIN" }, orderBy: { name: "asc" } }),
    prisma.emailTemplate.findMany({ where: { channel: "CALL" }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    currentUser(),
  ]);

  if (!company) notFound();

  const [mailAccount, calendarAccount] = await Promise.all([
    user ? getGoogleAccount(user.uid, "MAIL") : null,
    user && isGoogleConfigured() ? getGoogleAccount(user.uid, "CALENDAR") : null,
  ]);

  const planned = company.calendarEntries.filter((e) => e.status === "PLANNED");
  const done = company.calendarEntries.filter((e) => e.status === "DONE").slice(-5).reverse();
  const next = planned[0];

  const contactChannels = ["EMAIL", "LINKEDIN", "CALL"] as const;
  const contactStats = contactChannels.map((type) => {
    const doneForType = company.calendarEntries.filter((e) => e.type === type && e.status === "DONE");
    const nextForType = planned
      .filter((e) => e.type === type)
      .sort((a, b) => a.date.getTime() - b.date.getTime())[0];
    const lastDate = doneForType.reduce<Date | null>((acc, e) => {
      const at = e.completedAt ?? e.date;
      return !acc || at > acc ? at : acc;
    }, null);
    return { type, attempts: doneForType.length, lastDate, next: nextForType };
  });
  const totalAttempts = contactStats.reduce((sum, s) => sum + s.attempts, 0);
  const knownContact = sortContacts(company.contacts)[0];
  const asQuick = (c: (typeof company.contacts)[number] | null | undefined) =>
    c ? { id: c.id, name: c.name, email: c.email ?? c.email2, phone: phonesOf(c)[0] ?? null, role: c.role, linkedin: c.linkedin } : null;
  const contactsByChannel = {
    CALL: asQuick(pickForChannel(company.contacts, "CALL")),
    EMAIL: asQuick(pickForChannel(company.contacts, "EMAIL")),
    LINKEDIN: asQuick(pickForChannel(company.contacts, "LINKEDIN")),
  };
  const today = format(new Date(), "yyyy-MM-dd");
  const sirenUrl = company.siren ? `https://annuaire-entreprises.data.gouv.fr/entreprise/${company.siren.replace(/\s/g, "")}` : null;
  const mapsUrl = company.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(company.address)}` : null;
  const revenue = company.revenue
    ? `${company.revenue.toLocaleString("fr-FR")} €${company.revenueYear ? ` (${company.revenueYear})` : ""}`
    : null;

  return (
    <div className="flex flex-col gap-8">
      <div>
        <LastCompaniesLink className="text-sm text-slate-500 hover:text-slate-900">← Entreprises</LastCompaniesLink>
        <div className="mt-2 flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{company.name}</h1>
            <p className="text-sm text-slate-500">
              {[company.sector, company.city].filter(Boolean).join(" · ") || "Secteur non renseigné"}
              {company.score != null && <span> · score {company.score}</span>}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {company.tags.map((tag) => (
                <span key={tag} className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 text-xs font-medium pl-2.5 pr-1 py-1">
                  {tag}
                  <form action={removeCompanyTag.bind(null, company.id, tag)}>
                    <button className="h-4 w-4 rounded-full hover:bg-slate-300 flex items-center justify-center text-slate-500" title="Retirer le tag">✕</button>
                  </form>
                </span>
              ))}
              <form action={addCompanyTag.bind(null, company.id)} className="flex items-center">
                <input
                  name="tag"
                  placeholder="+ tag"
                  className="w-20 focus:w-32 transition-all rounded-full border border-black/15 px-2.5 py-1 text-xs outline-none focus:border-blue-400"
                />
              </form>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {users.length > 0 && (
              <AssigneeSelect
                companyId={company.id}
                assignedToId={company.assignedToId}
                users={users.map((u) => ({ id: u.id, displayName: u.displayName }))}
              />
            )}
            <StatusSelect companyId={company.id} status={company.status} />
            <RelevanceSelect companyId={company.id} relevance={company.relevance} />
            <CmsSelect companyId={company.id} cms={company.cms} />
            <ConfirmButton
              action={deleteCompany.bind(null, company.id)}
              message={`Supprimer ${company.name} et tout son historique ?`}
              className="text-sm text-red-600 hover:underline"
            >
              Supprimer
            </ConfirmButton>
          </div>
        </div>

        <div className="mt-3">
          <QuickLaunch
            companyId={company.id}
            company={{
              name: company.name,
              companySector: company.sector,
              companyCity: company.city,
              companyScore: company.score,
              companyWebsite: company.website,
              companySize: company.size,
              companyRevenue: company.revenue,
              companyNotes: company.notes,
            }}
            companyLinkedin={company.linkedin}
            contactsByChannel={contactsByChannel}
            contact={knownContact ? { id: knownContact.id, name: knownContact.name, email: knownContact.email, phone: knownContact.phone, role: knownContact.role } : null}
            templates={{
              EMAIL: templates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body })),
              LINKEDIN: linkedinTemplates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body })),
              CALL: callTemplates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body })),
            }}
            gmailAccountEmail={mailAccount?.email ?? null}
            googleReady={Boolean(calendarAccount)}
            meName={user?.displayName ?? null}
            extraVars={{ productCount: company.productCount, cms: company.cms ? companyCmsLabels[company.cms] : null }}
            mailDrafts={hasGmailAccess(mailAccount)}
            myVars={await getMyVars(user?.uid)}
          />
        </div>

        <div
          className={`mt-4 rounded-lg px-4 py-4 text-sm flex items-center gap-3 flex-wrap shadow-sm ${
            next ? `${calendarEntryTypeColors[next.type].bg} ${calendarEntryTypeColors[next.type].text}` : "border border-blue-200 bg-blue-50"
          }`}
        >
          <span className="font-bold text-base uppercase tracking-wide">Prochaine action</span>
          {next ? (
            <span className="font-semibold text-base">
              {calendarEntryTypeLabels[next.type]}
              {next.contact ? ` — ${next.contact.name}` : ""} ·{" "}
              <span className="capitalize">{format(next.date, hasTime(next.type) ? "EEE d MMM 'à' HH:mm" : "EEE d MMM", { locale: fr })}</span>
              {next.notes ? ` · ${next.notes}` : ""}
            </span>
          ) : (
            <span className="text-slate-600">Aucune action planifiée.</span>
          )}
          <a href="#taches" className={`ml-auto underline font-medium ${next ? "" : "text-blue-800"}`}>Planifier une action</a>
        </div>

        {company.status === "TO_CONTACT" && (
          <div className="mt-3 rounded-lg border-2 border-amber-300 bg-amber-50 px-5 py-4 text-sm shadow-sm">
            <p className="font-bold text-base text-amber-900 mb-2.5">
              Suivi de prospection · {totalAttempts === 0 ? "jamais contactée" : `${totalAttempts} tentative(s)`}
            </p>
            <ul className="flex flex-col gap-1.5">
              {contactStats.map((s) => (
                <li key={s.type} className="flex items-center gap-2 flex-wrap text-amber-900">
                  <span className="w-20 shrink-0 font-bold">{calendarEntryTypeLabels[s.type]}</span>
                  <span className="font-medium">
                    {s.attempts === 0 ? "aucune tentative" : `${s.attempts} tentative(s)`}
                    {s.lastDate ? ` · dernière le ${format(s.lastDate, "dd/MM/yyyy")}` : ""}
                  </span>
                  {s.next && (
                    <span className="text-amber-700 inline-flex items-center gap-1 font-medium">
                      → <FollowUpBadge n={s.next.followUpNumber} />
                      {s.next.followUpNumber === 0 && "prévu"} le{" "}
                      {format(s.next.date, "dd/MM/yyyy")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 flex flex-col gap-6">
          <Section title="Infos">
            <div className="grid grid-cols-2 border border-black/10 rounded-lg overflow-hidden">
              <StatCell
                label="Produits"
                value={company.productCount != null ? company.productCount.toLocaleString("fr-FR") : "—"}
                className="border-r border-b border-black/10"
              />
              <StatCell
                label="Prix moyen"
                value={company.avgPrice != null ? `${Math.round(company.avgPrice).toLocaleString("fr-FR")} €` : "—"}
                className="border-b border-black/10"
              />
              <StatCell label="CA" value={revenue ?? "—"} className="border-r border-b border-black/10" />
              <StatCell
                label="Visites / mois"
                value={company.monthlyVisits != null ? `~${company.monthlyVisits.toLocaleString("fr-FR")}` : "—"}
                className="border-b border-black/10"
              />
              <StatCell label="Effectif" value={company.size ?? "—"} className="border-r border-black/10" />
              <StatCell label="Ville" value={company.city ? company.city.toUpperCase() : "—"} />
            </div>
          </Section>

          <Section title="Informations">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
              <Info label="Raison sociale" value={company.legalName} />
              <Info label="SIREN" value={company.siren && (sirenUrl ? <a className={link} href={sirenUrl} target="_blank" rel="noopener noreferrer">{company.siren}</a> : company.siren)} />
              <Info label="NAF" value={company.naf} />
              <Info label="Effectif" value={company.size} />
              <Info label="Chiffre d'affaires" value={revenue} />
              <Info label="Département" value={company.department} />
              <Info
                label="Adresse"
                value={
                  (company.address || company.city) &&
                  (mapsUrl ? <a className={link} href={mapsUrl} target="_blank" rel="noopener noreferrer">{company.address ?? company.city}</a> : company.address ?? company.city)
                }
              />
              <Info label="Site web" value={company.website && <a className={link} href={company.website} target="_blank" rel="noopener noreferrer">{company.website.replace(/^https?:\/\//, "")}</a>} />
              <Info label="LinkedIn" value={company.linkedin && <a className={link} href={company.linkedin} target="_blank" rel="noopener noreferrer">{company.linkedin.replace(/^https?:\/\/(www\.)?/, "")}</a>} />
              <Info label="Instagram" value={company.instagram && <a className={link} href={company.instagram} target="_blank" rel="noopener noreferrer">{company.instagram.replace(/^https?:\/\/(www\.)?/, "")}</a>} />
              <Info label="Facebook" value={company.facebook && <a className={link} href={company.facebook} target="_blank" rel="noopener noreferrer">{company.facebook.replace(/^https?:\/\/(www\.)?/, "")}</a>} />
            </dl>
            {company.notes && <p className="text-sm text-slate-700 whitespace-pre-wrap mt-4 pt-4 border-t border-black/10">{company.notes}</p>}

            <details className="mt-4 group" open>
              <summary className="list-none">
                <span className="inline-flex items-center gap-2 rounded-md border border-blue-300 bg-blue-50 text-blue-900 text-sm font-semibold px-4 py-2 cursor-pointer hover:bg-blue-100 transition-colors">
                  ✎ Modifier toutes les informations de l&apos;entreprise
                </span>
              </summary>
              <form action={updateCompany.bind(null, company.id)} className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-3">
                <input name="name" required defaultValue={company.name} placeholder="Nom" className={input} />
                <input name="legalName" defaultValue={company.legalName ?? ""} placeholder="Raison sociale" className={input} />
                <input name="sector" defaultValue={company.sector ?? ""} placeholder="Secteur" className={input} />
                <input name="website" defaultValue={company.website ?? ""} placeholder="Site web" className={input} />
                <input name="siren" defaultValue={company.siren ?? ""} placeholder="SIREN" className={input} />
                <input name="naf" defaultValue={company.naf ?? ""} placeholder="Code NAF" className={input} />
                <input name="size" defaultValue={company.size ?? ""} placeholder="Effectif" className={input} />
                <input name="score" type="number" min={0} max={100} defaultValue={company.score ?? ""} placeholder="Score" className={input} />
                <input name="revenue" defaultValue={company.revenue ?? ""} placeholder="CA (€)" className={input} />
                <input name="revenueYear" defaultValue={company.revenueYear ?? ""} placeholder="Année du CA" className={input} />
                <input name="productCount" type="number" min={0} defaultValue={company.productCount ?? ""} placeholder="Nombre de produits" className={input} />
                <input name="avgPrice" defaultValue={company.avgPrice ?? ""} placeholder="Prix moyen (€)" className={input} />
                <input name="monthlyVisits" type="number" min={0} defaultValue={company.monthlyVisits ?? ""} placeholder="Visites / mois" className={input} />
                <input name="address" defaultValue={company.address ?? ""} placeholder="Adresse" className={`${input} sm:col-span-2`} />
                <input name="postalCode" defaultValue={company.postalCode ?? ""} placeholder="Code postal" className={input} />
                <input name="city" defaultValue={company.city ?? ""} placeholder="Ville" className={input} />
                <input name="linkedin" defaultValue={company.linkedin ?? ""} placeholder="LinkedIn" className={input} />
                <input name="instagram" defaultValue={company.instagram ?? ""} placeholder="Instagram" className={input} />
                <input name="facebook" defaultValue={company.facebook ?? ""} placeholder="Facebook" className={input} />
                <textarea name="notes" rows={3} defaultValue={company.notes ?? ""} placeholder="Notes générales" className={`${input} sm:col-span-2`} />
                <button className={`${primaryBtn} self-start`}>Enregistrer</button>
              </form>
            </details>
          </Section>

          <Section title={`Contacts (${company.contacts.length})`}>
            <ul className="flex flex-col gap-2">
              {company.contacts.map((contact) => (
                <li key={contact.id} className={`border rounded-md px-3 py-2 text-sm ${contact.isPrimary ? "border-blue-300 bg-blue-50/50" : "border-black/10"}`}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium">{contact.name}</span>
                    {contact.isPrimary && (
                      <span className="rounded-full bg-blue-950 text-white text-[11px] px-2 py-0.5">Principal</span>
                    )}
                    {contact.isDecisionMaker && (
                      <span className="rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold px-2 py-0.5">Décideur</span>
                    )}
                    {contact.role && <span className="text-slate-500">{contact.role}</span>}
                    {contact.email && <a className={link} href={`mailto:${contact.email}`}>{contact.email}</a>}
                    {contact.email2 && <a className={link} href={`mailto:${contact.email2}`}>{contact.email2}</a>}
                    {contact.phone && <a className={link} href={`tel:${contact.phone.replace(/\s/g, "")}`}>{contact.phone}</a>}
                    {contact.phone2 && <a className={link} href={`tel:${contact.phone2.replace(/\s/g, "")}`}>{contact.phone2}</a>}
                    {contact.linkedin && <a className={link} href={contact.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</a>}
                    {contact.stoppedChannels.length > 0 && (
                      <span className="text-xs text-slate-400 flex items-center gap-1.5" title="Canaux de prospection arrêtés pour ce contact">
                        arrêté : {contact.stoppedChannels.map((c) => ({ CALL: "appel", EMAIL: "mail", LINKEDIN: "LinkedIn" })[c] ?? c).join(", ")}
                        <form action={resumeContact.bind(null, contact.id)}>
                          <button className="text-blue-800 hover:underline">reprendre</button>
                        </form>
                      </span>
                    )}
                    <span className="ml-auto flex items-center gap-3">
                      {!contact.isPrimary && (
                        <form action={setPrimaryContact.bind(null, contact.id)}>
                          <button className="text-xs text-blue-800 hover:underline">Définir comme principal</button>
                        </form>
                      )}
                      <ConfirmButton
                        action={deleteContact.bind(null, contact.id)}
                        message={`Supprimer le contact ${contact.name} ?`}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Supprimer
                      </ConfirmButton>
                    </span>
                  </div>
                  <details className="mt-2">
                    <summary className="text-xs cursor-pointer text-slate-500 hover:text-slate-900">Modifier</summary>
                    <form action={updateContact.bind(null, contact.id)} className="flex flex-wrap gap-2 mt-2">
                      <input name="name" required defaultValue={contact.name} placeholder="Nom" className={`${input} flex-1 min-w-[140px]`} />
                      <input name="role" defaultValue={contact.role ?? ""} placeholder="Fonction" className={`${input} flex-1 min-w-[140px]`} />
                      <input name="email" type="email" defaultValue={contact.email ?? ""} placeholder="Email" className={`${input} flex-1 min-w-[160px]`} />
                      <input name="phone" defaultValue={contact.phone ?? ""} placeholder="Téléphone" className={`${input} flex-1 min-w-[140px]`} />
                      <input name="email2" type="email" defaultValue={contact.email2 ?? ""} placeholder="2e email" className={`${input} flex-1 min-w-[160px]`} />
                      <input name="phone2" defaultValue={contact.phone2 ?? ""} placeholder="2e téléphone" className={`${input} flex-1 min-w-[140px]`} />
                      <input name="linkedin" defaultValue={contact.linkedin ?? ""} placeholder="Profil LinkedIn (https://…)" className={`${input} flex-1 min-w-[220px]`} />
                      <label className="flex items-center gap-2 text-sm w-full">
                        <input type="hidden" name="decisionField" value="1" />
                        <input type="checkbox" name="isDecisionMaker" defaultChecked={contact.isDecisionMaker} />
                        Décideur (un « pas intéressé » de sa part passe l&apos;entreprise en Perdu)
                      </label>
                      <button className={primaryBtn}>Enregistrer</button>
                    </form>
                  </details>
                </li>
              ))}
              {company.contacts.length === 0 && <p className="text-sm text-slate-500">Aucun contact pour le moment.</p>}
            </ul>

            <form action={createContact.bind(null, company.id)} className="flex flex-wrap gap-2 mt-4">
              <input name="name" required placeholder="Nom" className={`${input} flex-1 min-w-[140px]`} />
              <input name="role" placeholder="Fonction" className={`${input} flex-1 min-w-[140px]`} />
              <input name="email" type="email" defaultValue={knownContact?.email ?? ""} placeholder="Email" className={`${input} flex-1 min-w-[160px]`} />
              <input name="phone" defaultValue={knownContact?.phone ?? ""} placeholder="Téléphone" className={`${input} flex-1 min-w-[140px]`} />
              <input name="phone2" placeholder="2e téléphone" className={`${input} flex-1 min-w-[140px]`} />
              <input name="linkedin" placeholder="Profil LinkedIn (https://…)" className={`${input} flex-1 min-w-[220px]`} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isDecisionMaker" />
                Décideur
              </label>
              <button type="submit" className={primaryBtn}>Ajouter</button>
            </form>
          </Section>

          <Section title={`Tâches planifiées (${planned.length})`} id="taches">
            <ul className="flex flex-col gap-2">
              {planned.map((e) => (
                <li key={e.id} className="border border-black/10 rounded-md px-3 py-2 text-sm flex items-center gap-3 flex-wrap">
                  <span className="text-slate-500 w-28 shrink-0">{format(e.date, hasTime(e.type) ? "dd/MM HH:mm" : "dd/MM/yyyy")}</span>
                  <span className="rounded-full bg-blue-50 text-blue-900 text-xs px-2 py-1">{calendarEntryTypeLabels[e.type]}</span>
                  <FollowUpBadge n={e.followUpNumber} />
                  {e.contact && <span className="text-slate-500">{e.contact.name}</span>}
                  {e.notes && <LinkedText text={e.notes} className="text-slate-500" />}
                  <span className="ml-auto flex gap-3 text-xs">
                    {hasTime(e.type) && (
                      <a className="text-blue-800 hover:underline" target="_blank" rel="noopener noreferrer" href={googleCalendarUrl({ ...e, company: { name: company.name } })}>
                        + Google Agenda
                      </a>
                    )}
                    {e.type === "CALL" ? (
                      <CallOutcomeButtons entryId={e.id} />
                    ) : canFollowUp(e.type, e.followUpNumber) ? (
                      <>
                        <DoneButton action={updateCalendarEntryStatus.bind(null, e.id, "DONE")} label="Répondu" />
                        <NoResponseButton action={markNoResponse.bind(null, e.id)} />
                      </>
                    ) : (
                      <DoneButton action={updateCalendarEntryStatus.bind(null, e.id, "DONE")} />
                    )}
                    <form action={deleteCalendarEntry.bind(null, e.id)}>
                      <button className="text-red-600 hover:underline">Suppr.</button>
                    </form>
                  </span>
                </li>
              ))}
              {planned.length === 0 && <p className="text-sm text-slate-500">Aucune tâche planifiée.</p>}
            </ul>

            <form action={createCalendarEntry} className="flex flex-wrap gap-2 items-end mt-4">
              <input type="hidden" name="companyId" value={company.id} />
              <select name="type" defaultValue="CALL" className={input}>
                {Object.entries(calendarEntryTypeLabels).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
              {company.contacts.length > 0 && (
                <select name="contactId" defaultValue={company.contacts[0]?.id} className={input}>
                  <option value="">Sans contact</option>
                  {company.contacts.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              )}
              <input type="date" name="date" required defaultValue={today} className={input} />
              <input type="time" name="time" defaultValue={format(new Date(), "HH:mm")} title="Heure (call de démo, visite)" className={input} />
              <input name="notes" placeholder="Notes" className={`${input} flex-1 min-w-[140px]`} />
              <button className={primaryBtn}>Planifier</button>
            </form>

            {done.length > 0 && (
              <div className="mt-4 pt-3 border-t border-black/10 text-xs text-slate-500">
                <p className="font-medium mb-1">Dernières tâches faites</p>
                <ul className="flex flex-col gap-0.5">
                  {done.map((e) => (
                    <li key={e.id} className="flex items-center gap-1.5">
                      <span>
                        {format(e.date, "dd/MM/yyyy")} · {calendarEntryTypeLabels[e.type]}
                        {e.notes ? ` · ${e.notes}` : ""}
                      </span>
                      <FollowUpBadge n={e.followUpNumber} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          <Section title="Notes & historique">
            <form action={createNote.bind(null, company.id)} className="flex flex-col gap-2">
              <textarea name="content" required rows={2} placeholder="Ajouter une note…" className={input} />
              <div className="flex items-center gap-2">
                {company.contacts.length > 0 && (
                  <select name="contactId" className="border border-black/15 rounded-md px-2 py-1.5 text-sm">
                    <option value="">Note générale</option>
                    {company.contacts.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                )}
                <button type="submit" className={primaryBtn}>Ajouter la note</button>
              </div>
            </form>

            <ul className="flex flex-col gap-3 mt-4">
              {company.interactions.map((interaction) => (
                <li key={interaction.id} className="border-l-2 border-blue-200 pl-3">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span className="font-medium text-slate-700">{interactionTypeLabels[interaction.type]}</span>
                    <span>{format(interaction.date, "dd/MM/yyyy HH:mm")}</span>
                    {interaction.contact && <span>· {interaction.contact.name}</span>}
                    {interaction.authorName && <span>· par {interaction.authorName}</span>}
                    <ConfirmButton
                      action={deleteInteraction.bind(null, interaction.id)}
                      message="Supprimer cette entrée de l'historique ?"
                      className="text-red-600 hover:underline"
                    >
                      Suppr.
                    </ConfirmButton>
                  </div>
                  {interaction.subject && <p className="text-sm font-medium mt-0.5">{interaction.subject}</p>}
                  <p className="text-sm text-slate-700 whitespace-pre-wrap">{interaction.content}</p>
                </li>
              ))}
              {company.interactions.length === 0 && <p className="text-sm text-slate-500">Aucune interaction pour le moment.</p>}
            </ul>
          </Section>
        </div>

        <div className="flex flex-col gap-6">
          <div className="rounded-lg border-2 border-emerald-300 bg-emerald-50 p-5 flex flex-col gap-3">
            <h2 className="font-bold text-base text-emerald-900">✓ Action réalisée</h2>
            <form action={logProspectionAction.bind(null, company.id)} className="flex flex-col gap-2">
              <textarea
                name="result"
                rows={3}
                placeholder="Résultat / réponse du prospect…"
                className="rounded-md border border-emerald-300 bg-white px-3 py-2 text-sm"
              />
              <select name="status" defaultValue="" className="rounded-md border border-emerald-300 bg-white px-3 py-2 text-sm">
                <option value="">Statut inchangé</option>
                {pipelineStatusOrder.map((s) => (
                  <option key={s} value={s}>{pipelineStatusLabels[s]}</option>
                ))}
              </select>
              {users.length > 0 && (
                <select name="assignedToId" defaultValue={company.assignedToId ?? ""} className="rounded-md border border-emerald-300 bg-white px-3 py-2 text-sm">
                  <option value="">Non assigné</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>{u.displayName}</option>
                  ))}
                </select>
              )}
              <button className="self-start rounded-md bg-emerald-600 text-white text-sm font-semibold px-4 py-2 hover:bg-emerald-700">
                Enregistrer
              </button>
            </form>
          </div>

          <Section title="Envoyer un email">
            <EmailComposer
              companyId={company.id}
              companyName={company.name}
              contacts={company.contacts.map((c) => ({ id: c.id, name: c.name, email: c.email }))}
              templates={templates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body }))}
              smtpReady={isSmtpConfigured()}
            />
          </Section>

          <Section title="Historique des statuts">
            <ol className="flex flex-col gap-2 text-sm">
              {company.statusChanges.map((c) => (
                <li key={c.id} className="flex items-center gap-2">
                  <span className="text-slate-500 text-xs w-24 shrink-0">{format(c.createdAt, "dd/MM/yyyy HH:mm")}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${pipelineStatusColors[c.status]}`}>
                    {pipelineStatusLabels[c.status]}
                  </span>
                </li>
              ))}
              <li className="flex items-center gap-2">
                <span className="text-slate-500 text-xs w-24 shrink-0">{format(company.createdAt, "dd/MM/yyyy HH:mm")}</span>
                <span className="text-slate-600 text-xs">Fiche ajoutée au CRM</span>
              </li>
            </ol>
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="rounded-lg border border-black/10 bg-white p-5 scroll-mt-32">
      <h2 className="font-medium mb-3">{title}</h2>
      {children}
    </section>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  if (!value) return null;
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-slate-800">{value}</dd>
    </div>
  );
}

function StatCell({ label, value, className = "" }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={`px-4 py-3 ${className}`}>
      <div className="text-lg font-bold text-slate-900">{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}

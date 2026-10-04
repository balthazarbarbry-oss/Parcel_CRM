import { notFound } from "next/navigation";
import { CalendarClock, ChevronLeft, Pencil, Plus, Trash2, X } from "lucide-react";
import { btn, card, field, iconBtn, pageTitle, sectionTitle, textarea } from "@/lib/ui";
import type { CalendarEntryType } from "@/generated/prisma";
import { format, formatDistanceToNowStrict } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import {
  createCalendarEntry,
  createContact,
  createNote,
  deleteCompany,
  deleteContact,
  deleteInteraction,
  setPrimaryContact,
  updateCalendarEntryStatus,
  updateCompany,
  updateContact,
  addCompanyTag,
  removeCompanyTag,
  resumeContact,
} from "@/app/actions";
import { DoneButton } from "@/components/StatusButtons";
import { treatHref } from "@/lib/treat";
import { FollowUpBadge } from "@/components/FollowUpBadge";
import { StatusSelect } from "@/components/StatusSelect";
import { RelevanceSelect } from "@/components/RelevanceSelect";
import { CmsSelect, SourceSelect } from "@/components/CmsSelect";
import { AssigneeSelect } from "@/components/AssigneeSelect";
import { CompanyInfoSection } from "@/components/CompanyInfoSection";
import { ConfirmButton } from "@/components/ConfirmButton";
import { QuickLaunch } from "@/components/QuickLaunch";
import { Tabs } from "@/components/Tabs";
import { MoreMenu } from "@/components/MoreMenu";
import { QuickNote } from "@/components/QuickNote";
import { preferredChannel } from "@/lib/contactPref";
import Link from "next/link";
import { ShareButton } from "@/components/ShareButton";
import { AiMailButton } from "@/components/AiMailButton";
import { BriefButton } from "@/components/BriefButton";
import { isMobileNumber, phonesOf, pickForChannel, sortContacts } from "@/lib/contactPlan";
import { CHANNEL_ENTRY_TYPES, type Channel } from "@/lib/outcomes";
import { withBuiltinTemplates } from "@/lib/stageTemplates";
import { LinkedText } from "@/components/LinkedText";
import { CopyButton } from "@/components/CopyButton";
import { LinkedinIcon, MailIcon, PhoneIcon } from "@/components/ChannelIcons";
import { cleanHref, formatPhone, shortUrl } from "@/lib/format";
import { LastCompaniesLink } from "@/components/CompaniesListMemory";
import { googleCalendarUrl } from "@/lib/gcal";
import { currentUser } from "@/lib/currentUser";
import { getGoogleAccount, hasGmailAccess, isGoogleConfigured } from "@/lib/google";
import { getMyVars } from "@/lib/myVars";
import { getSectorOptions } from "@/lib/sectorSettings";
import { getCompetitorOptions } from "@/lib/competitorSettings";
import { CompetitorButton } from "@/components/CompetitorButton";
import { DateField, TimeField } from "@/components/DateFields";
import { competitorsOf, isCompetitorTag, tagLabel } from "@/lib/competitors";
import { messagesAbout } from "@/lib/messages";
import {
  companyCmsLabels,
  calendarEntryTypeLabels,
  hasTime,
  interactionTypeLabels,
  isFilterStatus,
  isProspectStatus,
  pipelineStatusLabels,
  pipelineStatusTone,
  reachOf,
} from "@/lib/labels";

export const dynamic = "force-dynamic";

/** Bandeau « Prochaine action » : la teinte claire du type de tâche (comme les pastilles), pas un aplat vif. */
const NEXT_TONE: Record<CalendarEntryType, string> = {
  DEMO: "border-blue-200 bg-blue-50 text-blue-800",
  CALL: "border-violet-200 bg-violet-50 text-violet-800",
  EMAIL: "border-red-200 bg-red-50 text-red-800",
  LINKEDIN: "border-sky-200 bg-sky-50 text-sky-800",
  VISIT: "border-emerald-200 bg-emerald-50 text-emerald-800",
  FOLLOW_UP: "border-amber-200 bg-amber-50 text-amber-800",
  OTHER: "border-slate-200 bg-slate-50 text-slate-700",
};

const input = field;
const primaryBtn = btn("primary");
const link = "text-blue-800 hover:underline wrap-anywhere";

export default async function CompanyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [company, templates, linkedinTemplates, callTemplates, users, user] = await Promise.all([
    prisma.company.findUnique({
      where: { id },
      include: {
        contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
        interactions: { orderBy: { date: "desc" }, include: { contact: true, calendarEntry: { select: { id: true, type: true, date: true } } } },
        statusChanges: { orderBy: { createdAt: "desc" }, include: { user: { select: { displayName: true } } } },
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
  const reach = reachOf(company.contacts);

  // Passerelles vers le reste du CRM : mêmes contacts ailleurs, clients du même secteur, messages de l'équipe sur la fiche.
  const emails = company.contacts.flatMap((c) => [c.email, c.email2]).filter((m): m is string => !!m?.trim());
  const linkedins = company.contacts.map((c) => c.linkedin).filter((l): l is string => !!l?.trim());
  const [mailAccount, calendarAccount, elsewhere, sectorClients, discussions] = await Promise.all([
    user ? getGoogleAccount(user.uid, "MAIL") : null,
    user && isGoogleConfigured() ? getGoogleAccount(user.uid, "CALENDAR") : null,
    emails.length || linkedins.length
      ? prisma.contact.findMany({
          where: {
            companyId: { not: company.id },
            OR: [{ email: { in: emails, mode: "insensitive" } }, { email2: { in: emails, mode: "insensitive" } }, { linkedin: { in: linkedins } }],
          },
          select: { id: true, name: true, role: true, company: { select: { id: true, name: true, status: true } } },
          take: 10,
        })
      : [],
    company.sector
      ? prisma.company.findMany({
          where: { id: { not: company.id }, sector: { equals: company.sector, mode: "insensitive" }, status: { in: ["WON", "DEPLOYMENT"] } },
          select: { id: true, name: true, city: true, status: true },
          orderBy: { updatedAt: "desc" },
          take: 5,
        })
      : [],
    user ? messagesAbout(company.id, user.uid) : [],
  ]);
  const assignee = users.find((u) => u.id === company.assignedToId);
  const competitorTags = company.tags.filter(isCompetitorTag);
  const listHref = (key: string, value: string) => `/companies?${new URLSearchParams({ [key]: value })}`;
  const agendaHref = (e: { id: string; date: Date }) => `/calendar?view=day&date=${format(e.date, "yyyy-MM-dd")}&focus=${e.id}`;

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
  const asQuick = (c: (typeof company.contacts)[number] | null | undefined) =>
    c
      ? {
          id: c.id,
          name: c.name,
          role: c.role,
          isDecisionMaker: c.isDecisionMaker,
          linkedin: c.linkedin,
          phones: phonesOf(c),
          emails: [c.email, c.email2].filter((m): m is string => !!m?.trim()),
          email: c.email ?? c.email2,
          phone: phonesOf(c)[0] ?? null,
          stopped: c.stoppedChannels,
        }
      : null;
  const sortedContacts = sortContacts(company.contacts);
  const knownContact = asQuick(sortedContacts[0]);
  const quickContacts = sortedContacts.map((c) => asQuick(c)!);
  const contactsByChannel = {
    CALL: asQuick(pickForChannel(company.contacts, "CALL")),
    EMAIL: asQuick(pickForChannel(company.contacts, "EMAIL")),
    LINKEDIN: asQuick(pickForChannel(company.contacts, "LINKEDIN")),
  };
  // Un premier essai a déjà été fait sur ce canal : les boutons deviennent des relances.
  const contactedOn = (channel: Channel) =>
    company.calendarEntries.some((e) => e.status === "DONE" && (CHANNEL_ENTRY_TYPES[channel] as readonly string[]).includes(e.type)) ||
    company.interactions.some((i) => (channel === "LINKEDIN" ? i.subject === "LinkedIn" : i.type === channel));
  const competitorOptions = await getCompetitorOptions();
  const sirenUrl = company.siren ? `https://annuaire-entreprises.data.gouv.fr/entreprise/${company.siren.replace(/\s/g, "")}` : null;
  const mapsUrl = company.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(company.address)}` : null;
  const revenue = company.revenue
    ? `${company.revenue.toLocaleString("fr-FR")} €${company.revenueYear ? ` (${company.revenueYear})` : ""}`
    : null;

  const lastExchange = (contactId: string) => {
    const times: { at: Date; label: string }[] = [
      ...company.interactions
        .filter((i) => i.contactId === contactId)
        .map((i) => ({ at: i.date, label: i.subject === "LinkedIn" ? "LinkedIn" : interactionTypeLabels[i.type] })),
      ...company.calendarEntries
        .filter((e) => e.status === "DONE" && e.contactId === contactId)
        .map((e) => ({ at: e.completedAt ?? e.date, label: calendarEntryTypeLabels[e.type] })),
    ];
    return times.sort((a, b) => b.at.getTime() - a.at.getTime())[0] ?? null;
  };
  const channelLabels: Record<Channel, string> = { CALL: "Appel", EMAIL: "Mail", LINKEDIN: "LinkedIn" };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <LastCompaniesLink className="inline-flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900">
          <ChevronLeft aria-hidden className="h-4 w-4" />
          Entreprises
        </LastCompaniesLink>
        <div className="mt-2 flex items-start justify-between flex-wrap gap-3">
          <div>
            <h1 className={pageTitle}>{company.name}</h1>
            <p className="text-sm text-slate-500">
              {company.sector && (
                <Link href={listHref("sector", company.sector)} className="hover:text-slate-900 hover:underline" title="Toutes les entreprises de ce secteur">
                  {company.sector}
                </Link>
              )}
              {company.sector && company.city && " · "}
              {company.city && (
                <Link href={listHref("city", company.city)} className="hover:text-slate-900 hover:underline" title="Toutes les entreprises de cette ville">
                  {company.city}
                </Link>
              )}
              {!company.sector && !company.city && "Secteur non renseigné"}
              {company.score != null && <span> · score {company.score}</span>}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <CompetitorButton companyId={company.id} companyName={company.name} current={competitorsOf(company.tags)} options={competitorOptions} />
              {company.tags.filter((tag) => !isCompetitorTag(tag)).map((tag) => (
                <span key={tag} className="inline-flex h-7 items-center gap-1 rounded-full bg-slate-100 pl-2.5 pr-1 text-xs font-medium text-slate-700">
                  <Link href={listHref("tag", tag)} className="hover:underline" title="Toutes les entreprises avec ce tag">
                    {tagLabel(tag)}
                  </Link>
                  <form action={removeCompanyTag.bind(null, company.id, tag)}>
                    <button className="flex h-5 w-5 items-center justify-center rounded-full text-slate-500 hover:bg-slate-300" title="Retirer le tag" aria-label={`Retirer le tag ${tagLabel(tag)}`}>
                      <X aria-hidden className="h-3 w-3" />
                    </button>
                  </form>
                </span>
              ))}
              <form action={addCompanyTag.bind(null, company.id)} className="flex items-center">
                <input
                  name="tag"
                  placeholder="+ tag"
                  className="h-7 w-20 rounded-full border border-dashed border-slate-300 px-2.5 text-xs outline-none transition-all placeholder:text-slate-500 focus:w-32 focus:border-solid focus:border-blue-600"
                />
              </form>
            </div>
            {knownContact && (knownContact.phone || knownContact.email) && (
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5">
                <a href="#contacts" className="text-sm font-medium text-slate-600 hover:text-slate-900 hover:underline">
                  {knownContact.name}
                  {knownContact.role ? ` · ${knownContact.role}` : ""}
                </a>
                {knownContact.phone && (
                  <a href={`tel:${knownContact.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 text-base font-semibold tabular-nums text-slate-900 hover:text-blue-800 hover:underline">
                    <PhoneIcon className="h-4 w-4 text-slate-500" />
                    {formatPhone(knownContact.phone)}
                  </a>
                )}
                {knownContact.email && (
                  <a href={`mailto:${knownContact.email}`} className="inline-flex min-w-0 items-center gap-1.5 text-base font-semibold text-slate-900 wrap-anywhere hover:text-blue-800 hover:underline">
                    <MailIcon className="h-4 w-4 shrink-0 text-slate-500" />
                    {knownContact.email}
                  </a>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {/* Qualification de la fiche : responsable, statut, pertinence, CMS (un seul bloc) ; les actions rares sont dans le menu « … ». */}
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5">
              {users.length > 0 && (
                <AssigneeSelect
                  companyId={company.id}
                  assignedToId={company.assignedToId}
                  users={users.map((u) => ({ id: u.id, displayName: u.displayName }))}
                />
              )}
              <StatusSelect companyId={company.id} status={company.status} companyName={company.name} archived={company.relevance === "LOW"} contact={reach.contact} call={reach.call} />
              <RelevanceSelect companyId={company.id} relevance={company.relevance} />
              <CmsSelect companyId={company.id} cms={company.cms} />
              <SourceSelect companyId={company.id} source={company.source} />
            </div>
            <AiMailButton companyId={company.id} label="Mail IA" />
            <BriefButton companyId={company.id} />
            <ShareButton kind="company" id={company.id} />
            <MoreMenu>
              <Link href="/companies/duplicates" role="menuitem" className="rounded-md px-3 py-2 text-slate-700 hover:bg-slate-50">
                Voir les doublons
              </Link>
              <ConfirmButton
                action={deleteCompany.bind(null, company.id)}
                message={`Mettre ${company.name} à la corbeille ? La fiche et son historique restent récupérables 30 jours.`}
                className="w-full rounded-md px-3 py-2 text-left font-medium text-red-600 hover:bg-red-50"
              >
                Supprimer la fiche…
              </ConfirmButton>
            </MoreMenu>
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
              companyProductCount: company.productCount,
              companyAvgPrice: company.avgPrice,
              companyMonthlyVisits: company.monthlyVisits,
              companyCms: company.cms ? companyCmsLabels[company.cms] : null,
              companyCompetitors: competitorsOf(company.tags),
            }}
            companyLinkedin={company.linkedin}
            contactsByChannel={contactsByChannel}
            contact={knownContact}
            contacts={quickContacts}
            templates={{
              EMAIL: withBuiltinTemplates("EMAIL", templates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body }))),
              LINKEDIN: withBuiltinTemplates("LINKEDIN", linkedinTemplates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body }))),
              CALL: withBuiltinTemplates("CALL", callTemplates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body }))),
            }}
            status={company.status}
            canEditTemplates={user?.role !== "RESTRICTED"}
            contacted={{ CALL: contactedOn("CALL"), EMAIL: contactedOn("EMAIL"), LINKEDIN: contactedOn("LINKEDIN") }}
            gmailAccountEmail={mailAccount?.email ?? null}
            googleReady={Boolean(calendarAccount)}
            meName={user?.displayName ?? null}
            extraVars={{ productCount: company.productCount, cms: company.cms ? companyCmsLabels[company.cms] : null }}
            mailDrafts={hasGmailAccess(mailAccount)}
            myVars={await getMyVars(user?.uid)}
          />
        </div>

        <div className={`mt-4 flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm ${next ? NEXT_TONE[next.type] : "border-slate-200 bg-slate-50"}`}>
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${next ? "bg-white/70" : "bg-white"}`}>
            <CalendarClock aria-hidden className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide opacity-80">Prochaine action</p>
            {next ? (
              <p className="font-semibold text-slate-900">
                {calendarEntryTypeLabels[next.type]}
                {next.contact ? ` — ${next.contact.name}` : ""} ·{" "}
                <Link href={agendaHref(next)} className="capitalize hover:underline" title="Voir dans l'agenda">
                  {format(next.date, hasTime(next.type) ? "EEE d MMM 'à' HH:mm" : "EEE d MMM", { locale: fr })}
                </Link>
                {next.notes ? <span className="font-normal text-slate-600"> · {next.notes}</span> : ""}
              </p>
            ) : (
              <p className="text-slate-600">Aucune action planifiée.</p>
            )}
          </div>
          <a href="#taches" className={`${btn("secondary", "sm")} ml-auto`}>
            <Plus aria-hidden className="h-4 w-4" />
            Planifier une action
          </a>
        </div>

        <div className="mt-3">
          <QuickNote companyId={company.id} />
        </div>

        {isProspectStatus(company.status) && (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
            <p className="mb-1 font-semibold">Suivi de prospection · {totalAttempts === 0 ? "jamais contactée" : `${totalAttempts} tentative(s)`}</p>
            <ul className="flex flex-col gap-0.5">
              {contactStats.map((s) => (
                <li key={s.type} className="flex flex-wrap items-center gap-x-2">
                  <span className="w-16 shrink-0 font-semibold">{calendarEntryTypeLabels[s.type]}</span>
                  <span>
                    {s.attempts === 0 ? "aucune tentative" : `${s.attempts} tentative(s)`}
                    {s.lastDate ? ` · dernière le ${format(s.lastDate, "dd/MM/yyyy")}` : ""}
                  </span>
                  {s.next && (
                    <span className="inline-flex items-center gap-1 font-medium text-blue-800">
                      → <FollowUpBadge n={s.next.followUpNumber} />
                      {s.next.followUpNumber === 0 && "prévu"} le {format(s.next.date, "dd/MM/yyyy")}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <Tabs
        tabs={[
          { id: "apercu", label: "Aperçu" },
          { id: "contacts", label: "Contacts", count: company.contacts.length },
          { id: "taches", label: "Tâches", count: planned.length },
          { id: "historique", label: "Historique", count: company.interactions.length },
        ]}
        panels={{
          apercu: (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 flex flex-col gap-6">
                <Section title="Informations">
                  <CompanyInfoSection
                    sectors={await getSectorOptions()}
                    initial={{
                      name: company.name,
                      legalName: company.legalName ?? "",
                      siren: company.siren ?? "",
                      naf: company.naf ?? "",
                      sector: company.sector ?? "",
                      size: company.size ?? "",
                      website: company.website ?? "",
                      linkedin: company.linkedin ?? "",
                      instagram: company.instagram ?? "",
                      facebook: company.facebook ?? "",
                      address: company.address ?? "",
                      postalCode: company.postalCode ?? "",
                      city: company.city ?? "",
                      revenue: company.revenue != null ? String(company.revenue) : "",
                      revenueYear: company.revenueYear ?? "",
                      productCount: company.productCount != null ? String(company.productCount) : "",
                      avgPrice: company.avgPrice != null ? String(company.avgPrice) : "",
                      monthlyVisits: company.monthlyVisits != null ? String(company.monthlyVisits) : "",
                      score: company.score != null ? String(company.score) : "",
                      notes: company.notes ?? "",
                    }}
                    save={updateCompany.bind(null, company.id)}
                    view={
                      <>
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                          <Info label="Raison sociale" value={company.legalName} />
                          <Info label="SIREN" value={company.siren && (sirenUrl ? <a className={link} href={sirenUrl} target="_blank" rel="noopener noreferrer">{company.siren}</a> : company.siren)} />
                          <Info label="NAF" value={company.naf} />
                          <Info label="Effectif" value={company.size} />
                          <Info label="Chiffre d'affaires" value={revenue} />
                          <Info label="Département" value={company.department && <Link className={link} href={listHref("dept", company.department)}>{company.department}</Link>} />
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
                        <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-slate-200">
                          <span className="text-xs text-slate-500">Concurrent en place</span>
                          {competitorsOf(company.tags).length === 0 && <span className="text-sm text-slate-500">Aucun connu</span>}
                          <CompetitorButton companyId={company.id} companyName={company.name} current={competitorsOf(company.tags)} options={competitorOptions} />
                        </div>
                        {company.notes && <p className="text-sm text-slate-700 whitespace-pre-wrap pt-4 border-t border-slate-200">{company.notes}</p>}
                      </>
                    }
                  />
                </Section>
              </div>
              <div className="flex flex-col gap-6">
                <Section title="Chiffres clés">
                  <div className="grid grid-cols-2 border border-slate-200 rounded-lg overflow-hidden">
                    <StatCell
                      label="Produits"
                      value={company.productCount != null ? company.productCount.toLocaleString("fr-FR") : "—"}
                      className="border-r border-b border-slate-200"
                    />
                    <StatCell
                      label="Prix moyen"
                      value={company.avgPrice != null ? `${Math.round(company.avgPrice).toLocaleString("fr-FR")} €` : "—"}
                      className="border-b border-slate-200"
                    />
                    <StatCell label="CA" value={revenue ?? "—"} className="border-r border-b border-slate-200" />
                    <StatCell
                      label="Visites / mois"
                      value={company.monthlyVisits != null ? `~${company.monthlyVisits.toLocaleString("fr-FR")}` : "—"}
                      className="border-b border-slate-200"
                    />
                    <StatCell label="Effectif" value={company.size ?? "—"} className="border-r border-slate-200" />
                    <StatCell label="Ville" value={company.city ? company.city.toUpperCase() : "—"} />
                  </div>
                </Section>
                <Section title="Liens">
                  <div className="flex flex-col gap-4 text-sm">
                    <div className="flex flex-wrap gap-1.5">
                      {assignee && <LinkChip href={listHref("assignedTo", assignee.id)}>Fiches de {assignee.displayName}</LinkChip>}
                      {company.department && <LinkChip href={listHref("dept", company.department)}>Département {company.department}</LinkChip>}
                      {competitorTags.map((tag) => (
                        <LinkChip key={tag} href={listHref("tag", tag)}>Même concurrent : {tag.slice(tag.indexOf(":") + 1)}</LinkChip>
                      ))}
                    </div>
                    {sectorClients.length > 0 && (
                      <LinkList title={`Clients du secteur ${company.sector}`}>
                        {sectorClients.map((c) => (
                          <li key={c.id}>
                            <Link href={`/companies/${c.id}`} className="font-medium text-slate-900 hover:underline">{c.name}</Link>
                            <span className="text-slate-500">{c.city ? ` · ${c.city}` : ""} · {pipelineStatusLabels[c.status]}</span>
                          </li>
                        ))}
                      </LinkList>
                    )}
                    {elsewhere.length > 0 && (
                      <LinkList title="Contacts aussi présents ailleurs">
                        {elsewhere.map((c) => (
                          <li key={c.id}>
                            <span className="text-slate-700">{c.name}</span>
                            <span className="text-slate-500"> chez </span>
                            <Link href={`/companies/${c.company.id}`} className="font-medium text-slate-900 hover:underline">{c.company.name}</Link>
                            <span className="text-slate-500"> · {pipelineStatusLabels[c.company.status]}</span>
                          </li>
                        ))}
                      </LinkList>
                    )}
                    {discussions.length > 0 && (
                      <LinkList title="Discussions de l'équipe">
                        {discussions.map((m) => (
                          <li key={m.key}>
                            <Link href={`/messages?c=${encodeURIComponent(m.conv)}`} className="hover:underline">
                              <span className="font-medium text-slate-900">{m.mine ? "Vous" : m.fromName}</span>
                              <span className="text-slate-500"> · {format(new Date(m.at), "dd/MM")}</span>
                              {m.text && <span className="block truncate text-slate-600">{m.text}</span>}
                            </Link>
                          </li>
                        ))}
                      </LinkList>
                    )}
                  </div>
                </Section>
              </div>
            </div>
          ),
          contacts: (
            <div className="flex flex-col gap-6">
              <Section title={`Contacts (${company.contacts.length})`}>
                <ul className="flex flex-col gap-2">
                  {sortedContacts.map((contact) => {
                    const pref = preferredChannel(contact, company.name);
                    const last = lastExchange(contact.id);
                    const mails = [contact.email, contact.email2].filter((m): m is string => !!m?.trim());
                    const phones = phonesOf(contact);
                    const prefTitle = (channel: Channel) => (pref?.channel === channel ? `À privilégier : ${pref.why}` : undefined);
                    return (
                      <li key={contact.id} className={`border rounded-lg px-4 py-3 text-sm ${contact.isDecisionMaker ? "border-amber-300 bg-amber-50/40" : contact.isPrimary ? "border-blue-300 bg-blue-50/50" : "border-slate-200"}`}>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-950 text-xs font-bold text-white">{contact.name.trim().charAt(0).toUpperCase() || "?"}</span>
                          <span className="text-base font-semibold">{contact.name}</span>
                          {contact.isDecisionMaker && <span className="inline-flex h-6 items-center rounded-full bg-amber-100 px-2.5 text-xs font-semibold text-amber-800">Décideur</span>}
                          {contact.isPrimary && <span className="inline-flex h-6 items-center rounded-full bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-200">Principal</span>}
                          {contact.role && <span className="text-slate-500">{contact.role}</span>}
                          <span className="ml-auto flex items-center gap-3">
                            {!contact.isPrimary && (
                              <form action={setPrimaryContact.bind(null, contact.id)}>
                                <button className={btn("ghost", "sm")}>Définir comme principal</button>
                              </form>
                            )}
                            <ConfirmButton
                              action={deleteContact.bind(null, contact.id)}
                              message={`Supprimer le contact ${contact.name} ?`}
                              className={btn("danger", "sm")}
                            >
                              <Trash2 aria-hidden className="h-4 w-4" />
                              Supprimer
                            </ConfirmButton>
                          </span>
                        </div>
                        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                          {phones.map((p) => (
                            <Coord key={p} icon={<PhoneIcon className="h-4 w-4" />} href={`tel:${p.replace(/\s/g, "")}`} value={formatPhone(p)} copy={p} badge={isMobileNumber(p) ? "Mobile" : null} preferred={prefTitle("CALL")} />
                          ))}
                          {mails.map((m) => (
                            <Coord key={m} icon={<MailIcon className="h-4 w-4" />} href={`mailto:${m}`} value={m} copy={m} preferred={prefTitle("EMAIL")} />
                          ))}
                          {contact.linkedin && (
                            <Coord icon={<LinkedinIcon className="h-4 w-4" />} href={cleanHref(contact.linkedin)} value={shortUrl(contact.linkedin)} external preferred={prefTitle("LINKEDIN")} />
                          )}
                        </div>
                        {(!phones.length || !mails.length || !contact.linkedin) && (
                          <p className="mt-1.5 text-xs text-slate-500">
                            {[!phones.length && "Aucun numéro", !mails.length && "aucun email", !contact.linkedin && "pas de profil LinkedIn"].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        <p className="mt-2 text-xs text-slate-500">
                          {last ? (
                            <>
                              Dernier échange :{" "}
                              <a href="#historique" className="font-medium text-slate-700 hover:underline">
                                {last.label}
                              </a>{" "}
                              · {formatDistanceToNowStrict(last.at, { locale: fr, addSuffix: true })} ({format(last.at, "dd/MM/yyyy")})
                            </>
                          ) : (
                            "Aucun échange pour le moment"
                          )}
                          {pref && <span> · À privilégier : <span className="font-medium text-slate-700">{channelLabels[pref.channel]}</span> ({pref.why})</span>}
                        </p>
                        {contact.stoppedChannels.length > 0 && (
                          <span className="mt-1 flex items-center gap-1.5 text-xs text-slate-500" title="Canaux de prospection arrêtés pour ce contact">
                            arrêté : {contact.stoppedChannels.map((c) => ({ CALL: "appel", EMAIL: "mail", LINKEDIN: "LinkedIn" })[c] ?? c).join(", ")}
                            <form action={resumeContact.bind(null, contact.id)}>
                              <button className="text-blue-800 hover:underline">reprendre</button>
                            </form>
                          </span>
                        )}
                                <details className="mt-2">
                                  <summary className="mt-1 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900">
                                    <Pencil aria-hidden className="h-3.5 w-3.5" />
                                    Modifier
                                  </summary>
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
                    );
                  })}
                  {company.contacts.length === 0 && <p className="text-sm text-slate-500">Aucun contact pour le moment.</p>}
                </ul>

            <form action={createContact.bind(null, company.id)} className="flex flex-wrap gap-2 mt-4">
              <input name="name" required placeholder="Nom" className={`${input} flex-1 min-w-[140px]`} />
              <input name="role" placeholder="Fonction" className={`${input} flex-1 min-w-[140px]`} />
              <input name="email" type="email" defaultValue={sortedContacts[0]?.email ?? ""} placeholder="Email" className={`${input} flex-1 min-w-[160px]`} />
              <input name="phone" defaultValue={sortedContacts[0]?.phone ?? ""} placeholder="Téléphone" className={`${input} flex-1 min-w-[140px]`} />
              <input name="phone2" placeholder="2e téléphone" className={`${input} flex-1 min-w-[140px]`} />
              <input name="linkedin" placeholder="Profil LinkedIn (https://…)" className={`${input} flex-1 min-w-[220px]`} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isDecisionMaker" />
                Décideur
              </label>
              <button type="submit" className={primaryBtn}>Ajouter</button>
            </form>

              </Section>
            </div>
          ),
          taches: (
            <div className="flex flex-col gap-6">
              <Section title={`Tâches planifiées (${planned.length})`} id="taches">
                <ul className="flex flex-col gap-2">
                  {planned.map((e) => (
                    <li key={e.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <Link href={agendaHref(e)} className="text-slate-500 w-28 shrink-0 hover:text-slate-900 hover:underline" title="Voir dans l'agenda">
                        {format(e.date, hasTime(e.type) ? "dd/MM HH:mm" : "dd/MM/yyyy")}
                      </Link>
                      <span className="inline-flex h-6 items-center rounded-full bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-200">{calendarEntryTypeLabels[e.type]}</span>
                      <FollowUpBadge n={e.followUpNumber} />
                      {e.contact && <span className="text-slate-500">{e.contact.name}</span>}
                      {e.notes && <LinkedText text={e.notes} className="text-slate-500" />}
                      <span className="ml-auto flex items-center gap-2 text-xs">
                        {hasTime(e.type) && (
                          <a className="text-blue-800 hover:underline" target="_blank" rel="noopener noreferrer" href={googleCalendarUrl({ ...e, company: { name: company.name } })}>
                            + Google Agenda
                          </a>
                        )}
                        {treatHref({ ...e, company }) ? (
                          <Link href={treatHref({ ...e, company })!} className={btn("primary", "sm")} title="Ouvrir cette tâche dans le cockpit : résultat, suite et relances automatiques">
                            Traiter →
                          </Link>
                        ) : (
                          <DoneButton action={updateCalendarEntryStatus.bind(null, e.id, "DONE")} />
                        )}
                        <form action={updateCalendarEntryStatus.bind(null, e.id, "CANCELLED")}>
                          <button className={iconBtn("danger")} title="Supprimer la tâche (elle sort des listes)" aria-label="Supprimer la tâche">
                            <Trash2 aria-hidden className="h-4 w-4" />
                          </button>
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
                  <DateField name="date" required className={input} />
                  <TimeField name="time" title="Heure (call de démo, visite)" className={input} />
                  <input name="notes" placeholder="Notes" className={`${input} flex-1 min-w-[140px]`} />
                  <button className={primaryBtn}>Planifier</button>
                </form>

                {done.length > 0 && (
                  <div className="mt-4 pt-3 border-t border-slate-200 text-xs text-slate-500">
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
            </div>
          ),
          historique: (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 flex flex-col gap-6">
                <Section title="Notes & historique">
                  <form action={createNote.bind(null, company.id)} className="flex flex-col gap-2">
                    <textarea name="content" required rows={2} placeholder="Ajouter une note…" className={textarea} />
                    <div className="flex items-center gap-2">
                      {company.contacts.length > 0 && (
                        <select name="contactId" className={field}>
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
                          {interaction.contact && (
                            <a href="#contacts" className="hover:text-slate-900 hover:underline">
                              · {interaction.contact.name}
                            </a>
                          )}
                          {interaction.authorName && <span>· par {interaction.authorName}</span>}
                          {interaction.calendarEntry && (
                            <Link href={agendaHref(interaction.calendarEntry)} className="hover:text-slate-900 hover:underline" title="Tâche dont cette entrée est le résultat">
                              · tâche {calendarEntryTypeLabels[interaction.calendarEntry.type]} du {format(interaction.calendarEntry.date, "dd/MM")}
                            </Link>
                          )}
                          <ConfirmButton
                            action={deleteInteraction.bind(null, interaction.id)}
                            message="Supprimer cette entrée de l'historique ?"
                            className="inline-flex items-center gap-1 text-red-600 hover:underline"
                          >
                            <Trash2 aria-hidden className="h-3.5 w-3.5" />
                            Supprimer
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
                <Section title="Historique des statuts">
                  <ol className="flex flex-col gap-2 text-sm">
                    {company.statusChanges.map((c) => (
                      <li key={c.id} className="flex items-center gap-2">
                        <span className="text-slate-500 text-xs w-24 shrink-0">{format(c.createdAt, "dd/MM/yyyy HH:mm")}</span>
                        {isFilterStatus(c.status) ? (
                          <Link href={listHref("status", c.status)} className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold hover:underline ${pipelineStatusTone[c.status]}`} title="Toutes les entreprises à ce statut">
                            {pipelineStatusLabels[c.status]}
                          </Link>
                        ) : (
                          <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-xs font-semibold ${pipelineStatusTone[c.status]}`}>
                            {pipelineStatusLabels[c.status]}
                          </span>
                        )}
                        {c.user && <span className="text-xs text-slate-500">par {c.user.displayName}</span>}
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
          ),
        }}
      />
    </div>
  );
}

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className={`${card} p-5 scroll-mt-32`}>
      <h2 className={`${sectionTitle} mb-3`}>{title}</h2>
      {children}
    </section>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  if (!value) return null;
  return (
    <div className="flex flex-col">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="text-slate-800">{value}</dd>
    </div>
  );
}

function LinkChip({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex h-7 items-center rounded-full border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:border-slate-400 hover:bg-slate-50">
      {children}
    </Link>
  );
}

function LinkList({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-slate-500">{title}</p>
      <ul className="flex flex-col gap-1">{children}</ul>
    </div>
  );
}

/** Une coordonnée (numéro, email, profil) en gros caractères, cliquable et copiable ; encadrée en vert sur le canal à privilégier. */
function Coord({ icon, href, value, copy, badge, preferred, external }: { icon: React.ReactNode; href: string; value: string; copy?: string; badge?: string | null; preferred?: string; external?: boolean }) {
  return (
    <div title={preferred} className={`flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border px-3 py-2 ${preferred ? "border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500" : "border-slate-200 bg-white"}`}>
      <span className="shrink-0 text-slate-500">{icon}</span>
      <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="min-w-0 grow basis-48 text-base font-semibold tabular-nums text-slate-900 wrap-anywhere hover:text-blue-800 hover:underline">
        {value}
      </a>
      {badge && <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{badge}</span>}
      {preferred && <span className="shrink-0 text-xs font-bold text-emerald-700">à privilégier</span>}
      {copy && <CopyButton value={copy} />}
    </div>
  );
}

function StatCell({ label, value, className = "" }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={`px-4 py-3 ${className}`}>
      <div className="text-lg font-semibold tabular-nums text-slate-900">{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}

import { notFound } from "next/navigation";
import { CalendarClock, ChevronLeft, ExternalLink, Pencil, Trash2, X } from "lucide-react";
import { btn, card, field, iconBtn, pageTitle, sectionTitle, textarea } from "@/lib/ui";
import type { CalendarEntryType } from "@/generated/prisma";
import { format, formatDistanceToNowStrict } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { activityFeed } from "@/lib/activityFeed";
import { getFavoriteTemplate } from "@/lib/mailAssets";
import { CompanyHistory } from "@/components/CompanyHistory";
import {
  createCalendarEntry,
  createContact,
  createNote,
  detachFromGroup,
  deleteCompany,
  deleteContact,
  setPrimaryContact,
  updateCalendarEntryStatus,
  updateCompany,
  updateContact,
  addCompanyTag,
  removeCompanyTag,
  resumeContact,
  openWhatsappReply,
} from "@/app/actions";
import { DoneButton } from "@/components/StatusButtons";
import { treatHref } from "@/lib/treat";
import { FollowUpBadge } from "@/components/FollowUpBadge";
import { StatusSelect } from "@/components/StatusSelect";
import { RelevanceSelect } from "@/components/RelevanceSelect";
import { TierSelect } from "@/components/TierSelect";
import { TopTargetToggle } from "@/components/TopTargetToggle";
import { TIER_COLORS, TIER_LABELS, hasNamedDecider, tierFor, tierOf, tierReason } from "@/lib/tierRules";
import { isCycleStage, stageDef, stageLabel, stageOfEntry } from "@/lib/salesCycle";
import { conversationStages, sentMailCounts } from "@/lib/cycleEngine";
import { FindDeciderButton } from "@/components/FindDeciderButton";
import { pitchOf } from "@/lib/pitchTypes";
import { AUTO_STEPS } from "@/lib/autoSequence";
import { CmsSelect, SourceSelect } from "@/components/CmsSelect";
import { AssigneeSelect } from "@/components/AssigneeSelect";
import { CompanyInfoSection } from "@/components/CompanyInfoSection";
import { ConfirmButton } from "@/components/ConfirmButton";
import { QuickLaunch } from "@/components/QuickLaunch";
import { MoreMenu } from "@/components/MoreMenu";
import { QuickNote } from "@/components/QuickNote";
import { preferredChannel } from "@/lib/contactPref";
import Link from "next/link";
import { ShareButton } from "@/components/ShareButton";
import { AiMailButton } from "@/components/AiMailButton";
import { hasRealName, isMobileNumber, phonesOf, pickForChannel, sortContacts, whatsappUrl } from "@/lib/contactPlan";
import { CHANNEL_ENTRY_TYPES, type Channel } from "@/lib/outcomes";
import { channelPipeline } from "@/lib/channelPipeline";
import { ChannelPipelineCard, CycleStrip } from "@/components/ChannelPipelineCard";
import { awaitsAddress } from "@/lib/deadContacts";
import { WHATSAPP_TEMPLATE, withBuiltinTemplates } from "@/lib/stageTemplates";
import { bestTemplate } from "@/lib/templateTarget";
import { roleFamilyOf } from "@/lib/rolePitch";
import { LinkedText } from "@/components/LinkedText";
import { CopyButton } from "@/components/CopyButton";
import { LinkedinIcon, MailIcon, PhoneIcon, WhatsappIcon } from "@/components/ChannelIcons";
import { cleanHref, formatPhone, revenueOrNet, shortUrl } from "@/lib/format";
import { LastCompaniesLink } from "@/components/CompaniesListMemory";
import { RememberRecentCompany } from "@/components/CommandPalette";
import { StatusPill } from "@/components/StatusPill";
import { PainPoints } from "@/components/PainPoints";
import { getPainGrid } from "@/lib/painGrid";
import { parsePains } from "@/lib/painPoints";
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
  companyRelevanceLabels,
  calendarEntryTypeLabels,
  hasTime,
  interactionTypeLabels,
  pipelineStatusLabels,
  reachOf,
  statusKey,
  statusName,
} from "@/lib/labels";
import { GroupPicker } from "@/components/GroupPicker";

// Envoi de mails depuis cette page (pièces jointes lourdes comprises) : jusqu'à 60 secondes.
export const maxDuration = 60;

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
  WHATSAPP: "border-green-200 bg-green-50 text-green-800",
};

const input = field;
const primaryBtn = btn("primary");
const link = "text-blue-800 hover:underline wrap-anywhere";

/** Réponse de l'invité à l'invitation (lue dans Gmail). */
const answerText = (a: string | null) => (a === "accepted" ? " · ✓ acceptée" : a === "declined" ? " · ✗ refusée" : a === "tentative" ? " · acceptée provisoirement" : "");

export default async function CompanyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [company, templates, linkedinTemplates, callTemplates, users, user, whatsappTemplates] = await Promise.all([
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
        // Groupe de la marque (et ses contacts : les décideurs du groupe), ou marques du groupe.
        group: { select: { id: true, name: true, contacts: { orderBy: [{ isDecisionMaker: "desc" }, { isPrimary: "desc" }, { createdAt: "asc" }], take: 6, select: { id: true, name: true, role: true, isDecisionMaker: true } } } },
        members: {
          orderBy: { name: "asc" },
          select: {
            id: true,
            name: true,
            status: true,
            tier: true,
            city: true,
            monthlyVisits: true,
            productCount: true,
            assignedTo: { select: { displayName: true } },
            calendarEntries: { where: { status: "PLANNED" }, orderBy: { date: "asc" }, take: 1, select: { date: true, type: true } },
            // Le groupe voit tout de ses marques, en direct (rien n'est copié) : contacts et derniers échanges.
            contacts: {
              orderBy: [{ isDecisionMaker: "desc" }, { isPrimary: "desc" }, { createdAt: "asc" }],
              select: { id: true, name: true, role: true, isDecisionMaker: true, email: true, email2: true, phone: true, phone2: true },
            },
            interactions: { orderBy: { date: "desc" }, take: 3, select: { id: true, date: true, type: true, content: true, authorName: true } },
          },
        },
      },
    }),
    // Le plus récent d'abord (comme dans le cockpit) : un nouveau modèle de premier contact est proposé par défaut.
    prisma.emailTemplate.findMany({ where: { channel: "EMAIL" }, orderBy: { createdAt: "desc" } }),
    prisma.emailTemplate.findMany({ where: { channel: "LINKEDIN" }, orderBy: { name: "asc" } }),
    prisma.emailTemplate.findMany({ where: { channel: "CALL" }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    currentUser(),
    prisma.emailTemplate.findMany({ where: { channel: "WHATSAPP", stage: "WHATSAPP_1" }, orderBy: { createdAt: "desc" } }),
  ]);

  if (!company) notFound();
  // Message WhatsApp de prospection : le tien écrit pour la fonction du contact (et le CMS), sinon celui par défaut.
  const waContact = sortContacts(company.contacts).find((c) => isMobileNumber(c.phone) || isMobileNumber(c.phone2));
  const whatsappTemplate = (bestTemplate(whatsappTemplates, roleFamilyOf(waContact?.role), company.cms, !!company.demoUrl, company.sector) ?? WHATSAPP_TEMPLATE).body;
  const reach = reachOf(company.contacts);

  // Passerelles vers le reste du CRM : mêmes contacts ailleurs, clients du même secteur, messages de l'équipe sur la fiche.
  const emails = company.contacts.flatMap((c) => [c.email, c.email2]).filter((m): m is string => !!m?.trim());
  const linkedins = company.contacts.map((c) => c.linkedin).filter((l): l is string => !!l?.trim());
  // Historique complet de la fiche : échanges, notes, statuts, tâches et modifications, toute l'équipe confondue.
  const history = await activityFeed({ companyId: company.id, limit: 150 });
  const [mailAccount, calendarAccount, elsewhere, sectorClients, discussions, painGrid, mailsSent] = await Promise.all([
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
          where: { id: { not: company.id }, sector: { equals: company.sector, mode: "insensitive" }, status: { in: ["PILOT_1", "PILOT_2", "DEPLOYMENT"] } },
          select: { id: true, name: true, city: true, status: true },
          orderBy: { updatedAt: "desc" },
          take: 5,
        })
      : [],
    user ? messagesAbout(company.id, user.uid) : [],
    getPainGrid(),
    sentMailCounts(company.id),
  ]);
  const assignee = users.find((u) => u.id === company.assignedToId);
  const competitorTags = company.tags.filter(isCompetitorTag);
  const listHref = (key: string, value: string) => `/companies?${new URLSearchParams({ [key]: value })}`;
  const agendaHref = (e: { id: string; date: Date }) => `/calendar?view=day&date=${format(e.date, "yyyy-MM-dd")}&focus=${e.id}`;

  const planned = company.calendarEntries.filter((e) => e.status === "PLANNED");
  const next = planned[0];

  const pipeline = channelPipeline({
    status: company.status,
    relevance: company.relevance,
    contacts: company.contacts,
    entries: company.calendarEntries,
    interactions: company.interactions,
    snoozedUntil: company.snoozedUntil,
    awaitsAddress: await awaitsAddress(company.id),
    whatsapp: {
      hasNumber: company.contacts.some((c) => phonesOf(c).some((p) => whatsappUrl(p))),
      sent: company.interactions.filter((i) => i.subject === "WhatsApp" && /^Message (WhatsApp )?envoyé/.test(i.content)).map((i) => i.date),
    },
    tierA: tierFor(company) === "A",
  });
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
  // Chiffre d'affaires en ordre de grandeur (« 2,1 M€ (2025) »), sinon le résultat net de l'annuaire : le détail est dans Informations.
  const money = revenueOrNet(company);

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
  const channelLabels: Record<Channel, string> = { CALL: "Appel", EMAIL: "Mail", LINKEDIN: "LinkedIn", WHATSAPP: "WhatsApp" };

  // Prochaine étape : la prochaine tâche prévue, sinon l'étape du cycle à démarrer ; son canal devient le bouton principal.
  const qualified = !!company.relevance && company.relevance !== "LOW";
  const tier = tierFor(company);
  const why = tierReason(company);
  // Mail et LinkedIn : l'étape réelle d'après ce qui a été envoyé au contact (Mail 1 tant que rien n'est parti), comme dans le cockpit.
  const nextConv =
    next && (isCycleStage(next.cycleStage) || !next.notes)
      ? (await conversationStages([{ id: next.id, companyId: company.id, contactId: next.contactId, stage: stageOfEntry(next) }])).get(next.id)
      : undefined;
  const nextStage = next ? stageLabel(nextConv ?? stageOfEntry(next)) : null;
  const nextChannel: Channel | null = next
    ? next.type === "CALL" ? "CALL" : next.type === "EMAIL" || next.type === "FOLLOW_UP" ? "EMAIL" : next.type === "LINKEDIN" ? "LINKEDIN" : null
    : pipeline.cycle?.stage && !pipeline.cycle.snoozedUntil ? stageDef(pipeline.cycle.stage).channel : null;
  const nextWho = next?.contact ?? (nextChannel ? pickForChannel(company.contacts, nextChannel) : null);
  // Le nom est dans le titre : ici, sa fonction et la coordonnée du canal.
  const nextWhoLine = nextWho
    ? [nextWho.role, nextChannel === "CALL" ? phonesOf(nextWho).map(formatPhone)[0] : nextChannel === "EMAIL" ? (nextWho.email ?? nextWho.email2) : null].filter(Boolean).join(" · ") || null
    : null;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const nextWhen = next
    ? next.date < todayStart
      ? `en retard (${format(next.date, "d MMM", { locale: fr })})`
      : format(next.date, hasTime(next.type) ? "EEEE d MMMM 'à' HH:mm" : "EEEE d MMMM", { locale: fr })
    : null;
  const nextTitle = next
    ? `${nextStage ?? (next.title || calendarEntryTypeLabels[next.type])}${nextWho ? ` · ${nextWho.name}` : ""}${answerText(next.answer)}`
    : pipeline.cycle?.snoozedUntil
      ? "En pause"
      : pipeline.cycle?.stage
        ? `${stageLabel(pipeline.cycle.stage)} à démarrer`
        : "Aucune action prévue";
  const nextTreat = next ? treatHref({ ...next, company }) : null;

  return (
    <div className="flex flex-col gap-4">
      <RememberRecentCompany id={company.id} name={company.name} />
      {/* En-tête « carte d'identité » : niveau, nom, site, où elle est, et ses chiffres clés. */}
      <header className={`${card} flex flex-col gap-4 p-5`}>
        <LastCompaniesLink className="hidden items-center gap-1 self-start text-sm font-medium text-slate-500 hover:text-slate-900 sm:inline-flex">
          <ChevronLeft aria-hidden className="h-4 w-4" />
          Pipeline
        </LastCompaniesLink>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {qualified && (
                <span title={`Niveau ${tier} · ${TIER_LABELS[tier]} : ${why}`} className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-base font-bold ${TIER_COLORS[tier]}`} data-testid="fiche-tier">
                  {tier}
                </span>
              )}
              <h1 className={pageTitle}>{company.name}</h1>
              {/* Pertinence toujours à droite du titre ; dessous l'état, le secteur et la plateforme ; puis le site. */}
              <RelevanceSelect companyId={company.id} relevance={company.relevance} />
            </div>
            <p className="flex flex-wrap items-center gap-x-1 text-sm text-slate-500">
              <StatusPill k={statusKey(company, reach)} compact />{" "}
              {company.sector ? (
                <Link href={listHref("sector", company.sector)} className="hover:text-slate-900 hover:underline" title="Toutes les entreprises de ce secteur">
                  {company.sector}
                </Link>
              ) : (
                "Secteur non renseigné"
              )}
              {company.city && (
                <>
                  {" · "}
                  <Link href={listHref("city", company.city)} className="hover:text-slate-900 hover:underline" title="Toutes les entreprises de cette ville">
                    {company.city}
                  </Link>
                </>
              )}
              {company.cms && ` · ${companyCmsLabels[company.cms]}`}
              {" · "}
              {assignee ? (
                <Link href={listHref("assignedTo", assignee.id)} className="hover:text-slate-900 hover:underline">
                  suivie par {assignee.displayName}
                </Link>
              ) : (
                <span className="font-medium text-amber-700">sans responsable</span>
              )}
            </p>
            {(company.website || company.linkedin) && (
              <div className="flex items-center gap-3">
                {company.website && (
                  <a href={cleanHref(company.website)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-blue-800 hover:underline" data-testid="fiche-website">
                    {shortUrl(company.website)}
                    <ExternalLink aria-hidden className="h-3.5 w-3.5" />
                  </a>
                )}
                {company.linkedin && (
                  <a href={cleanHref(company.linkedin)} target="_blank" rel="noopener noreferrer" title="Page LinkedIn de l'entreprise" aria-label="Page LinkedIn de l'entreprise" className="text-slate-500 hover:text-blue-800">
                    <LinkedinIcon className="h-4 w-4" />
                  </a>
                )}
              </div>
            )}
            {company.legalFound === false && (
              <p className="text-sm text-amber-800" data-testid="legal-none">
                <span className="font-semibold">Mentions légales : aucun email ni téléphone trouvé</span> — à chercher à la main
                {company.website && (
                  <>
                    {" "}
                    sur{" "}
                    <a href={cleanHref(company.website)} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                      le site ↗
                    </a>
                  </>
                )}
                .
              </p>
            )}
            {company.registryCheckedAt && !company.siren && (
              <p className="text-sm text-amber-800" data-testid="registry-none">
                <span className="font-semibold">Pappers : rien trouvé</span> — à compléter à la main (SIREN, dirigeant).{" "}
                <a href={`https://www.pappers.fr/recherche?q=${encodeURIComponent(company.name)}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
                  Chercher sur Pappers ↗
                </a>
              </p>
            )}
            {(company.group || company.members.length > 0) && (
              <p className="text-sm text-slate-600" data-testid="group-line">
                🏢{" "}
                {company.group ? (
                  <>
                    Groupe{" "}
                    <Link href={`/companies/${company.group.id}`} className="font-semibold text-blue-800 hover:underline">
                      {company.group.name}
                    </Link>
                  </>
                ) : (
                  <a href="#groupe" className="font-semibold text-blue-800 hover:underline">
                    Groupe · {company.members.length} marque{company.members.length > 1 ? "s" : ""}
                  </a>
                )}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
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
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <TopTargetToggle companyId={company.id} on={company.topTarget} />
            <AiMailButton companyId={company.id} label="Mail IA" />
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
        {/* Chiffres clés : ce qu'un commercial regarde en premier. */}
        {/* Téléphone : une seule ligne qui défile, pour que la prochaine étape reste près du haut. */}
        <dl className="-mx-5 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 lg:grid-cols-5" data-testid="key-figures">
          <Figure label="Produits" value={company.productCount != null ? company.productCount.toLocaleString("fr-FR") : null} />
          <Figure label="Prix moyen" value={company.avgPrice != null ? `${Math.round(company.avgPrice).toLocaleString("fr-FR")} €` : null} />
          <Figure label="Visites / mois" value={company.monthlyVisits != null ? `~${company.monthlyVisits.toLocaleString("fr-FR")}` : null} />
          <Figure label={money?.label ?? "Chiffre d'affaires"} value={money?.value ?? null} />
          <Figure label="Pertinence" value={company.relevance ? companyRelevanceLabels[company.relevance] : null} />
        </dl>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Colonne principale (en premier sur téléphone) : la prochaine étape, puis ce qui s'est passé. */}
        <main className="flex min-w-0 flex-col gap-4">
          <section className={`${card} flex scroll-mt-32 flex-col gap-4 p-5 ring-1 ring-blue-200`} id="prochaine-action">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${next ? NEXT_TONE[next.type] : "bg-slate-100 text-slate-500"}`}>
                  <CalendarClock aria-hidden className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Prochaine étape</p>
                  <p className="text-lg font-semibold text-slate-900" data-testid="next-step">
                    {nextTitle}
                    {nextWhen && (
                      <Link href={agendaHref(next!)} className={`ml-2 text-sm font-medium hover:underline ${next!.date < todayStart ? "text-amber-700" : "text-slate-500"}`} title="Voir dans l'agenda">
                        {nextWhen}
                      </Link>
                    )}
                  </p>
                  {nextWhoLine && <p className="text-sm text-slate-600">{nextWhoLine}</p>}
                  {next?.notes && <LinkedText text={next.notes} className="text-sm text-slate-500" />}
                </div>
              </div>
              {next && (
                <span className="flex items-center gap-1.5">
                  {nextTreat ? (
                    <Link href={nextTreat} className={btn("primary")} title="Ouvrir cette tâche dans le cockpit : script, résultat, suite et relances automatiques">
                      Traiter →
                    </Link>
                  ) : (
                    <DoneButton action={updateCalendarEntryStatus.bind(null, next.id, "DONE")} />
                  )}
                  <form action={updateCalendarEntryStatus.bind(null, next.id, "CANCELLED")}>
                    <button className={iconBtn("danger")} title="Supprimer cette tâche (elle sort des listes)" aria-label="Supprimer la prochaine tâche">
                      <Trash2 aria-hidden className="h-4 w-4" />
                    </button>
                  </form>
                </span>
              )}
            </div>
            {pipeline.cycle && <CycleStrip cycle={pipeline.cycle} companyId={company.id} />}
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
                companyRevenueYear: company.revenueYear,
                companyNetIncome: company.netIncome,
                companyNetIncomeYear: company.netIncomeYear,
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
                EMAIL: withBuiltinTemplates("EMAIL", templates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body, roles: t.roles, cms: t.cms, sectors: t.sectors }))),
                LINKEDIN: withBuiltinTemplates("LINKEDIN", linkedinTemplates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body, roles: t.roles, cms: t.cms, sectors: t.sectors }))),
                CALL: withBuiltinTemplates("CALL", callTemplates.map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body, roles: t.roles, cms: t.cms, sectors: t.sectors }))),
              }}
              status={company.status}
              canEditTemplates={user?.role !== "RESTRICTED"}
              favoriteTemplateId={user ? await getFavoriteTemplate(user.uid) : null}
              contacted={{ CALL: contactedOn("CALL"), EMAIL: contactedOn("EMAIL"), LINKEDIN: contactedOn("LINKEDIN") }}
              gmailAccountEmail={mailAccount?.email ?? null}
              googleReady={Boolean(calendarAccount)}
              meName={user?.displayName ?? null}
              extraVars={{ productCount: company.productCount, cms: company.cms ? companyCmsLabels[company.cms] : null }}
              companyCms={company.cms}
              demoUrl={company.demoUrl}
              pitch={pitchOf(company.pitch)}
              mailDrafts={hasGmailAccess(mailAccount)}
              myVars={await getMyVars(user?.uid)}
              pains={{ grid: painGrid, segmentId: company.painSegmentId, points: parsePains(company.painPoints), sent: Object.fromEntries([...mailsSent].filter(([k]) => k)) }}
              primary={nextChannel}
              whatsappTemplate={whatsappTemplate}
            />

            <div id="taches" className="flex scroll-mt-32 flex-col gap-2 border-t border-slate-100 pt-3">
              {planned.length > 1 && (
                <>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ensuite ({planned.length - 1})</p>
                  <ul className="flex flex-col gap-1.5">
                    {planned.slice(1).map((e) => (
                      <li key={e.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm">
                        <Link href={agendaHref(e)} className="w-24 shrink-0 tabular-nums text-slate-500 hover:text-slate-900 hover:underline" title="Voir dans l'agenda">
                          {format(e.date, hasTime(e.type) ? "dd/MM HH:mm" : "dd/MM/yyyy")}
                        </Link>
                        <span className="inline-flex h-6 items-center rounded-full bg-blue-50 px-2.5 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-200">{e.title || calendarEntryTypeLabels[e.type]}</span>
                        {e.answer && <span className={`text-xs font-semibold ${e.answer === "declined" ? "text-red-700" : "text-emerald-700"}`}>{answerText(e.answer).slice(3)}</span>}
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
                            <Link href={treatHref({ ...e, company })!} className={btn("secondary", "sm")} title="Ouvrir cette tâche dans le cockpit : résultat, suite et relances automatiques">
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
                  </ul>
                </>
              )}
              <details className="rounded-lg border border-dashed border-slate-300 px-3 py-2">
                <summary className="cursor-pointer text-sm font-semibold text-blue-900">+ Planifier une action</summary>
                <form action={createCalendarEntry} className="mt-3 flex flex-wrap items-end gap-2">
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
              </details>
            </div>
          </section>

          <Section title="Pain points" id="pain-points">
            <PainPoints
              companyId={company.id}
              sector={company.sector}
              grid={painGrid}
              segmentId={company.painSegmentId}
              points={parsePains(company.painPoints)}
              canEditGrid={user?.role !== "RESTRICTED"}
            />
          </Section>

          <Section title="Historique" id="historique">
            <div className="flex flex-col gap-2">
              <QuickNote companyId={company.id} />
              <details>
                <summary className="cursor-pointer text-xs font-semibold text-slate-500 hover:text-slate-900">Note détaillée, liée à un contact</summary>
                <form action={createNote.bind(null, company.id)} className="mt-2 flex flex-col gap-2">
                  <textarea name="content" required rows={3} placeholder="Ajouter une note…" className={textarea} />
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
              </details>
            </div>
            <div className="mt-4">
              <CompanyHistory items={history.items} companyId={company.id} more={!!history.next} />
            </div>
          </Section>
        </main>

        {/* Colonne de droite : les personnes à joindre, la qualification et la carte d'identité complète. */}
        <aside className="flex min-w-0 flex-col gap-4">
          <Section title={company.members.length ? `Marques du groupe (${company.members.length})` : "Groupe"} id="groupe">
            {company.members.length > 0 ? (
              <div className="flex flex-col gap-3" data-testid="group-members">
                <ul className="flex flex-col divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {company.members.map((m) => (
                    <li key={m.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0 flex-1">
                        <Link href={`/companies/${m.id}`} className="block truncate font-semibold text-slate-900 hover:underline">
                          {m.name}
                        </Link>
                        <p className="truncate text-xs text-slate-500">
                          {[
                            statusName(m.status),
                            m.tier ? `niveau ${m.tier}` : null,
                            m.city,
                            m.assignedTo?.displayName,
                            m.calendarEntries[0] ? `${calendarEntryTypeLabels[m.calendarEntries[0].type]} le ${format(m.calendarEntries[0].date, "d MMM", { locale: fr })}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <form action={detachFromGroup.bind(null, m.id)}>
                        <button className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600" title={`Retirer ${m.name} du groupe`} aria-label={`Retirer ${m.name} du groupe`}>
                          <X aria-hidden className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
                {(() => {
                  const visits = company.members.reduce((n, m) => n + (m.monthlyVisits ?? 0), 0);
                  const products = company.members.reduce((n, m) => n + (m.productCount ?? 0), 0);
                  return visits || products ? (
                    <p className="text-xs text-slate-500" data-testid="group-totals">
                      Ensemble des marques : {[visits ? `${visits.toLocaleString("fr-FR")} visites / mois` : null, products ? `${products.toLocaleString("fr-FR")} produits` : null].filter(Boolean).join(" · ")}
                    </p>
                  ) : null;
                })()}
                <GroupPicker companyId={company.id} mode="member" />
              </div>
            ) : company.group ? (
              <div className="flex flex-col gap-2 text-sm" data-testid="group-of">
                <p>
                  Fait partie du groupe{" "}
                  <Link href={`/companies/${company.group.id}`} className="font-semibold text-blue-800 hover:underline">
                    {company.group.name}
                  </Link>
                </p>
                {company.group.contacts.length > 0 && (
                  <ul className="flex flex-col gap-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <li className="font-semibold uppercase tracking-wide text-slate-400">Contacts du groupe</li>
                    {company.group.contacts.map((c) => (
                      <li key={c.id}>
                        <span className="font-medium text-slate-800">{c.name}</span>
                        {c.role ? ` · ${c.role}` : ""}
                        {c.isDecisionMaker ? " · décideur" : ""}
                      </li>
                    ))}
                  </ul>
                )}
                <form action={detachFromGroup.bind(null, company.id)}>
                  <button className="text-xs text-slate-500 hover:text-red-600 hover:underline">Retirer du groupe</button>
                </form>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-slate-500">Cette marque appartient à un groupe ? Rattache-la : la fiche du groupe réunit ses marques et ses contacts.</p>
                <GroupPicker companyId={company.id} mode="group" />
                <details className="text-xs text-slate-500">
                  <summary className="cursor-pointer hover:text-slate-800">C&apos;est un groupe ? Ajouter ses marques</summary>
                  <div className="mt-2">
                    <GroupPicker companyId={company.id} mode="member" />
                  </div>
                </details>
              </div>
            )}
          </Section>

          {company.members.length > 0 && (
            <Section title={`Contacts des marques (${company.members.reduce((n, m) => n + m.contacts.length, 0)})`} id="contacts-marques">
              <div className="flex flex-col gap-3" data-testid="group-contacts">
                {company.members
                  .filter((m) => m.contacts.length > 0)
                  .map((m) => (
                    <div key={m.id} className="flex flex-col gap-1">
                      <Link href={`/companies/${m.id}#contacts`} className="text-xs font-semibold uppercase tracking-wide text-slate-500 hover:text-blue-800 hover:underline">
                        {m.name}
                      </Link>
                      <ul className="flex flex-col gap-1.5">
                        {m.contacts.map((c) => {
                          const email = c.email ?? c.email2;
                          const phone = c.phone ?? c.phone2;
                          return (
                            <li key={c.id} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
                              <p className="font-medium text-slate-900">
                                {c.name}
                                {c.isDecisionMaker && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">Décideur</span>}
                              </p>
                              {c.role && <p className="text-xs text-slate-500">{c.role}</p>}
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                {phone && (
                                  <span className="inline-flex items-center gap-1">
                                    <a href={`tel:${phone.replace(/\s+/g, "")}`} className="text-slate-700 hover:underline">
                                      {phone}
                                    </a>
                                    <CopyButton value={phone} compact />
                                  </span>
                                )}
                                {email && (
                                  <span className="inline-flex min-w-0 items-center gap-1">
                                    <a href={`mailto:${email}`} className="truncate text-slate-700 hover:underline">
                                      {email}
                                    </a>
                                    <CopyButton value={email} compact />
                                  </span>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                {company.members.every((m) => m.contacts.length === 0) && <p className="text-sm text-slate-500">Aucun contact dans les marques pour l&apos;instant.</p>}
              </div>
            </Section>
          )}

          {company.members.length > 0 && (
            <Section title="Derniers échanges des marques" id="echanges-marques">
              {(() => {
                const recent = company.members
                  .flatMap((m) => m.interactions.map((i) => ({ ...i, brand: m })))
                  .sort((a, b) => b.date.getTime() - a.date.getTime())
                  .slice(0, 6);
                return recent.length ? (
                  <ul className="flex flex-col gap-2 text-sm" data-testid="group-history">
                    {recent.map((i) => (
                      <li key={i.id} className="flex flex-col">
                        <span className="text-xs text-slate-500">
                          <Link href={`/companies/${i.brand.id}`} className="font-semibold text-slate-700 hover:underline">
                            {i.brand.name}
                          </Link>{" "}
                          · {interactionTypeLabels[i.type]} · {format(i.date, "d MMM", { locale: fr })}
                          {i.authorName ? ` · ${i.authorName}` : ""}
                        </span>
                        <span className="line-clamp-2 text-slate-700">{i.content}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-500">Aucun échange avec les marques pour l&apos;instant.</p>
                );
              })()}
            </Section>
          )}

          <Section title={`Contacts (${company.contacts.length})`} id="contacts">
            {qualified && tier === "A" && !hasNamedDecider(company.contacts) && <FindDeciderButton companyId={company.id} />}
            <ul className="flex flex-col gap-2">
              {sortedContacts.map((contact) => {
                const pref = preferredChannel(contact, company.name);
                const last = lastExchange(contact.id);
                const mails = [contact.email, contact.email2].filter((m): m is string => !!m?.trim());
                const phones = phonesOf(contact);
                const prefTitle = (channel: Channel) => (pref?.channel === channel ? `À privilégier : ${pref.why}` : undefined);
                return (
                  <li key={contact.id} className="rounded-lg border border-slate-200 px-3 py-2.5 text-sm">
                    <div className="flex items-start gap-2.5">
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${contact.isDecisionMaker ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}`}>
                        {contact.name.trim().charAt(0).toUpperCase() || "?"}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">{contact.name}</span>
                          {contact.isDecisionMaker && <span className="inline-flex h-5 items-center rounded-full bg-amber-100 px-2 text-xs font-semibold text-amber-800">Décideur</span>}
                          {contact.isPrimary && <span className="inline-flex h-5 items-center rounded-full bg-blue-50 px-2 text-xs font-semibold text-blue-800">Principal</span>}
                        </p>
                        {contact.role && <p className="text-xs text-slate-500">{contact.role}</p>}
                      </div>
                      <MoreMenu>
                        {!contact.isPrimary && (
                          <form action={setPrimaryContact.bind(null, contact.id)}>
                            <button className="w-full rounded-md px-3 py-2 text-left text-slate-700 hover:bg-slate-50">Définir comme principal</button>
                          </form>
                        )}
                        <ConfirmButton
                          action={deleteContact.bind(null, contact.id)}
                          message={`Supprimer le contact ${contact.name} ?`}
                          className="w-full rounded-md px-3 py-2 text-left font-medium text-red-600 hover:bg-red-50"
                        >
                          Supprimer le contact…
                        </ConfirmButton>
                      </MoreMenu>
                    </div>
                    <div className="mt-1.5 flex flex-col">
                      {phones.map((p) => (
                        <Coord
                          key={p}
                          icon={<PhoneIcon className="h-4 w-4" />}
                          href={`tel:${p.replace(/\s/g, "")}`}
                          value={formatPhone(p)}
                          copy={p}
                          badge={isMobileNumber(p) ? "Mobile" : null}
                          preferred={prefTitle("CALL")}
                          extra={
                            whatsappUrl(p) ? (
                              <a href={whatsappUrl(p)!} target="_blank" rel="noopener noreferrer" title="Écrire sur WhatsApp" aria-label={`Écrire sur WhatsApp à ${formatPhone(p)}`} className="flex h-7 w-7 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50">
                                <WhatsappIcon className="h-4 w-4" />
                              </a>
                            ) : null
                          }
                        />
                      ))}
                      {mails.map((m) => (
                        <Coord key={m} icon={<MailIcon className="h-4 w-4" />} href={`mailto:${m}`} value={m} copy={m} preferred={prefTitle("EMAIL")} />
                      ))}
                      {contact.linkedin ? (
                        <Coord icon={<LinkedinIcon className="h-4 w-4" />} href={cleanHref(contact.linkedin)} value={shortUrl(contact.linkedin)} external preferred={prefTitle("LINKEDIN")} />
                      ) : (
                        hasRealName(contact.name) && (
                          <a
                            href={`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${contact.name} ${company.name}`)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-2 rounded-md px-1.5 py-1 text-xs font-medium text-blue-800 hover:bg-slate-50 hover:underline"
                          >
                            <LinkedinIcon className="h-4 w-4 text-slate-400" />
                            Chercher sur LinkedIn
                          </a>
                        )
                      )}
                    </div>
                    {(!phones.length || !mails.length) && (
                      <p className="mt-1 px-1.5 text-xs text-slate-500">{[!phones.length && "Aucun numéro", !mails.length && "aucun email"].filter(Boolean).join(" · ")}</p>
                    )}
                    <p className="mt-1.5 px-1.5 text-xs text-slate-500">
                      {last ? (
                        <>
                          Dernier échange :{" "}
                          <a href="#historique" className="font-medium text-slate-700 hover:underline">
                            {last.label}
                          </a>{" "}
                          · {formatDistanceToNowStrict(last.at, { locale: fr, addSuffix: true })}
                        </>
                      ) : (
                        "Aucun échange pour le moment"
                      )}
                      {pref && (
                        <span title={pref.why}>
                          {" "}
                          · à privilégier : <span className="font-medium text-slate-700">{channelLabels[pref.channel]}</span>
                        </span>
                      )}
                    </p>
                    {contact.stoppedChannels.length > 0 && (
                      <span className="mt-1 flex items-center gap-1.5 px-1.5 text-xs text-slate-500" title="Canaux de prospection arrêtés pour ce contact">
                        arrêté : {contact.stoppedChannels.map((c) => ({ CALL: "appel", EMAIL: "mail", LINKEDIN: "LinkedIn" })[c] ?? c).join(", ")}
                        <form action={resumeContact.bind(null, contact.id)}>
                          <button className="text-blue-800 hover:underline">reprendre</button>
                        </form>
                      </span>
                    )}
                    <details className="mt-1.5 px-1.5">
                      <summary className="inline-flex cursor-pointer items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900">
                        <Pencil aria-hidden className="h-3.5 w-3.5" />
                        Modifier
                      </summary>
                      <form action={updateContact.bind(null, contact.id)} className="mt-2 flex flex-wrap gap-2">
                        <input name="name" required defaultValue={contact.name} placeholder="Nom" className={`${input} flex-1 min-w-[140px]`} />
                        <input name="role" defaultValue={contact.role ?? ""} placeholder="Fonction" className={`${input} flex-1 min-w-[140px]`} />
                        <input name="email" type="email" defaultValue={contact.email ?? ""} placeholder="Email" className={`${input} flex-1 min-w-[160px]`} />
                        <input name="phone" defaultValue={contact.phone ?? ""} placeholder="Téléphone" className={`${input} flex-1 min-w-[140px]`} />
                        <input name="email2" type="email" defaultValue={contact.email2 ?? ""} placeholder="2e email" className={`${input} flex-1 min-w-[160px]`} />
                        <input name="phone2" defaultValue={contact.phone2 ?? ""} placeholder="2e téléphone" className={`${input} flex-1 min-w-[140px]`} />
                        <input name="linkedin" defaultValue={contact.linkedin ?? ""} placeholder="Profil LinkedIn (https://…)" className={`${input} flex-1 min-w-[220px]`} />
                        <label className="flex w-full items-center gap-2 text-sm">
                          <input type="hidden" name="decisionField" value="1" />
                          <input type="checkbox" name="isDecisionMaker" defaultChecked={contact.isDecisionMaker} />
                          Décideur
                        </label>
                        <button className={primaryBtn}>Enregistrer</button>
                      </form>
                    </details>
                  </li>
                );
              })}
              {company.contacts.length === 0 && <p className="text-sm text-slate-500">Aucun contact pour le moment.</p>}
            </ul>

            <details className="mt-3 rounded-lg border border-dashed border-slate-300 px-3 py-2" open={company.contacts.length === 0}>
              <summary className="cursor-pointer text-sm font-semibold text-blue-900">{hasNamedDecider(company.contacts) ? "+ Ajouter un contact" : "+ Ajouter le décideur"}</summary>
              <form action={createContact.bind(null, company.id)} className="mt-3 flex flex-wrap gap-2">
                <input name="name" required placeholder="Nom" className={`${input} flex-1 min-w-[140px]`} />
                <input name="role" placeholder="Fonction" className={`${input} flex-1 min-w-[140px]`} />
                <input name="email" type="email" defaultValue={sortedContacts[0]?.email ?? ""} placeholder="Email" className={`${input} flex-1 min-w-[160px]`} />
                <input name="phone" defaultValue={sortedContacts[0]?.phone ?? ""} placeholder="Téléphone" className={`${input} flex-1 min-w-[140px]`} />
                <input name="phone2" placeholder="2e téléphone" className={`${input} flex-1 min-w-[140px]`} />
                <input name="linkedin" placeholder="Profil LinkedIn (https://…)" className={`${input} flex-1 min-w-[220px]`} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="isDecisionMaker" defaultChecked={!hasNamedDecider(company.contacts)} />
                  Décideur
                </label>
                <button type="submit" className={primaryBtn}>Ajouter</button>
              </form>
            </details>
          </Section>

          {/* Qualification : réglages de la fiche, au même endroit et au même style ; le niveau dit pourquoi. */}
          <Section title="Qualification" id="qualification">
            <div className="flex flex-col items-start gap-2">
              {users.length > 0 && (
                <AssigneeSelect companyId={company.id} assignedToId={company.assignedToId} users={users.map((u) => ({ id: u.id, displayName: u.displayName }))} />
              )}
              <StatusSelect companyId={company.id} status={company.status} companyName={company.name} archived={company.relevance === "LOW"} contact={reach.contact} call={reach.call} />
              {qualified && (
                <div className="flex flex-col gap-1">
                  <TierSelect companyId={company.id} tier={company.tier} locked={company.tierLocked} auto={tierOf(company).tier} />
                  <p className="pl-1 text-xs text-slate-500" data-testid="tier-reason">
                    Pourquoi : {why}
                  </p>
                </div>
              )}
              {company.autoStep > 0 && (
                <span className="inline-flex h-9 items-center rounded-full bg-slate-100 px-3 text-sm font-semibold text-slate-700" data-testid="auto-sequence-state">
                  Séquence auto : mail {company.autoStep}/{AUTO_STEPS}
                  {company.autoNextAt ? `, suivant le ${format(company.autoNextAt, "d MMM", { locale: fr })}` : company.autoStep >= AUTO_STEPS ? ", terminée" : ", arrêtée"}
                </span>
              )}
              <CmsSelect companyId={company.id} cms={company.cms} />
              <SourceSelect companyId={company.id} source={company.source} />
            </div>
          </Section>

          <Section title="Informations" id="infos">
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
                demoUrl: company.demoUrl ?? "",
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
                  <dl className="grid grid-cols-1 gap-y-2 text-sm">
                    <Info label="Raison sociale" value={company.legalName} />
                    <Info label="SIREN" value={company.siren && (sirenUrl ? <a className={link} href={sirenUrl} target="_blank" rel="noopener noreferrer">{company.siren}</a> : company.siren)} />
                    <Info label="NAF" value={company.naf} />
                    <Info label="Effectif" value={company.size} />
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
                    <Info label="Lien démo" value={company.demoUrl && <a className={link} href={company.demoUrl} target="_blank" rel="noopener noreferrer">{company.demoUrl.replace(/^https?:\/\/(www\.)?/, "")}</a>} />
                  </dl>
                  {company.notes && <p className="text-sm text-slate-700 whitespace-pre-wrap pt-4 border-t border-slate-200">{company.notes}</p>}
                </>
              }
            />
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

          <ChannelPipelineCard pipeline={pipeline} />
          {/* WhatsApp : un seul message, sans relance. Sa réponse se note ici : elle agit sur le statut et sur les autres canaux. */}
          {pipeline.prospect && (pipeline.channels.find((c) => c.channel === "WHATSAPP")?.attempts ?? 0) > 0 && (
            <form action={openWhatsappReply.bind(null, company.id)}>
              <button className={`${btn("secondary", "sm")} w-full`} data-testid="whatsapp-reply">
                <WhatsappIcon className="h-4 w-4 text-emerald-600" /> Réponse WhatsApp reçue
              </button>
            </form>
          )}
        </aside>
      </div>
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

/** Une coordonnée (numéro, email, profil) sur une ligne, cliquable et copiable d'un clic ; le canal à privilégier porte une pastille (raison en infobulle). */
function Coord({ icon, href, value, copy, badge, preferred, external, extra }: { icon: React.ReactNode; href: string; value: string; copy?: string; badge?: string | null; preferred?: string; external?: boolean; extra?: React.ReactNode }) {
  return (
    <div title={preferred} className="flex min-w-0 items-center gap-2 rounded-md px-1.5 py-0.5 hover:bg-slate-50" data-preferred={preferred ? "1" : undefined}>
      <span className="shrink-0 text-slate-400">{icon}</span>
      <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="min-w-0 truncate font-medium tabular-nums text-slate-900 hover:text-blue-800 hover:underline">
        {value}
      </a>
      {badge && <span className="shrink-0 rounded-full bg-slate-100 px-1.5 text-xs font-semibold text-slate-600">{badge}</span>}
      {preferred && <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 text-xs font-semibold text-emerald-800">À privilégier</span>}
      <span className="ml-auto flex shrink-0 items-center">
        {extra}
        {copy && <CopyButton value={copy} compact />}
      </span>
    </div>
  );
}

/** Chiffre clé de l'en-tête ; une donnée absente renvoie vers les informations à compléter. */
function Figure({ label, value, hint }: { label: string; value: string | null; hint?: string }) {
  return (
    <div className="min-w-[8.5rem] shrink-0 rounded-lg bg-slate-50 px-3 py-2 sm:min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-base font-semibold tabular-nums text-slate-900">
        {value ?? (
          <a href="#infos" className="text-sm font-medium text-slate-400 hover:text-blue-800 hover:underline" title="Compléter dans Informations">
            à compléter
          </a>
        )}
      </dd>
      {hint && <dd className="text-xs text-slate-400">{hint}</dd>}
    </div>
  );
}

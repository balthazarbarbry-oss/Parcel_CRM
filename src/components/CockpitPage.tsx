import Link from "next/link";
import { endOfDay, format, startOfDay } from "date-fns";
import { prisma } from "@/lib/prisma";
import { getFavoriteTemplate } from "@/lib/mailAssets";
import { currentUser } from "@/lib/currentUser";
import { getGoogleAccount, hasGmailAccess, isGoogleConfigured } from "@/lib/google";
import { getMyVars } from "@/lib/myVars";
import { withCompany } from "@/lib/entries";
import { loadProspectSession } from "@/lib/prospectSession";
import { CHANNEL_ENTRY_TYPES, REPLY_NOTE_PREFIX, isChannel, isReplyTask, type Channel } from "@/lib/outcomes";
import { Cockpit, type CockpitItem } from "@/components/Cockpit";
import { getPainGrid } from "@/lib/painGrid";
import { parsePains } from "@/lib/painPoints";
import { companyRelevanceOrder, reachOf, statusKey } from "@/lib/labels";
import { eligibleFor, pickForChannel, sortContacts } from "@/lib/contactPlan";
import type { Prisma } from "@/generated/prisma";
import { ENTRY_IN_PIPELINE, ENTRY_RATED, EXCHANGE_INTERACTION } from "@/lib/companyFilters";
import { ENTRY_FOLLOW, ENTRY_PROSPECTING } from "@/lib/followUp";
import { competitorsOf } from "@/lib/competitors";
import { MAIL_UNKNOWN, mailRank } from "@/lib/mailKind";
import { DOCS_TEMPLATE, WHATSAPP_TEMPLATE, withBuiltinTemplates } from "@/lib/stageTemplates";
import { ensureDayPlan } from "@/lib/dayPlan";
import { priorityRank, skippedRecently, stageRank } from "@/lib/priority";
import { dayShuffle } from "@/lib/dayShuffle";
import { MAIL_STEPS, MAIL_STEP_LABELS, isCycleStage, mailFollowUp, stageDef, stageLabel, stageOfEntry } from "@/lib/salesCycle";
import { categoryOf } from "@/lib/shopCategory";
import { sectorNames } from "@/lib/sectors";
import { getSectorExtras } from "@/lib/sectorSettings";
import { conversationStages } from "@/lib/cycleEngine";
import { isProspectStatus } from "@/lib/labels";
import { contactedChannels } from "@/lib/contactHistory";
import { COCKPIT_CMS, cockpitEntryWhere, parseCockpitFilters, type CockpitCms } from "@/lib/cockpitFilters";
import { refreshTiers } from "@/lib/tier";
import { rerouteDueFor } from "@/lib/reroute";
import { TIERS, isTier, tierRank, type Tier } from "@/lib/tierRules";
import { TierChooser, type TierStats } from "@/components/TierChooser";
import { pitchOf } from "@/lib/pitchTypes";
import { hasRealName, isMobileNumber, phonesOf } from "@/lib/contactPlan";

const CHANNELS = ["CALL", "EMAIL", "LINKEDIN", "WHATSAPP"] as const;

/** File LinkedIn : jamais un contact arrêté sur LinkedIn (profil introuvable, pas intéressé, demande non acceptée en 2 semaines). */
const notStopped = (channel: Channel): Prisma.CalendarEntryWhereInput =>
  channel === "LINKEDIN" ? { NOT: { contact: { is: { stoppedChannels: { has: "LINKEDIN" } } } } } : {};

const relevanceRank = (r: string | null) => {
  const i = companyRelevanceOrder.indexOf(r as (typeof companyRelevanceOrder)[number]);
  return i === -1 ? companyRelevanceOrder.length : i;
};

type TemplateRow = { id: string; name: string; subject: string; body: string; channel: string; roles: string[]; cms: string[]; sectors: string[]; tiers: string[]; stage: string | null };
const pick = (rows: TemplateRow[], channel: Channel) =>
  rows.filter((t) => t.channel === channel).map((t) => ({ id: t.id, name: t.name, subject: t.subject, body: t.body, roles: t.roles, cms: t.cms, sectors: t.sectors, tiers: t.tiers, stage: t.stage }));

/**
 * File de travail du cockpit : « Prospecter » (mode prospect : entreprises pas encore en démo) ou « Suivre » (mode follow :
 * clients de « Call de démo planifié » jusqu'au déploiement). Un client change de page dès que son statut change.
 */
export async function CockpitPage({
  mode,
  searchParams,
}: {
  mode: "prospect" | "follow";
  searchParams: Promise<{ canal?: string; who?: string; focus?: string; session?: string; jour?: string; owner?: string; cms?: string; rel?: string; etape?: string; secteur?: string; tier?: string }>;
}) {
  const sp = await searchParams;
  const channel: Channel = isChannel(sp.canal) ? sp.canal : "CALL";
  // Plateforme et pertinence choisies pour cette session : seules ces entreprises sont dans la file (et dans les compteurs).
  const filters = parseCockpitFilters(sp);
  const user = await currentUser();
  const restricted = user?.role === "RESTRICTED";
  // Session lancée depuis la liste des entreprises : la file se limite à ce lot.
  const session = mode === "prospect" ? await loadProspectSession(sp.session, user?.uid) : null;
  // Suivre : toute l'équipe par défaut (pas de choix « ma file / équipe » sur cette page).
  const who = restricted || session ? "me" : mode === "follow" || sp.who === "all" || sp.owner ? "all" : "me";

  // Un profil restreint ne voit que ses propres tâches (pas celles sans responsable).
  // `owner` : la file d'un collègue précis (lancée depuis « Aujourd'hui » avec ce filtre).
  const ownerFilter: Prisma.CalendarEntryWhereInput = restricted
    ? { ownerId: user?.uid ?? "" }
    : sp.owner
      ? { OR: [{ ownerId: sp.owner }, { ownerId: null }] }
      : who === "all"
        ? {}
        : { OR: [{ ownerId: user?.uid ?? "" }, { ownerId: null }] };
  // `jour` : les tâches jusqu'à ce jour (session lancée depuis « Aujourd'hui » sur un jour passé) ; jamais au-delà d'aujourd'hui :
  // une étape du cycle (J+2, J+5…) ne s'avance jamais, elle s'ouvre le jour venu.
  const parsedDay = sp.jour && /^\d{4}-\d{2}-\d{2}$/.test(sp.jour) ? new Date(`${sp.jour}T00:00`) : null;
  const upTo = parsedDay && !Number.isNaN(parsedDay.getTime()) && parsedDay < startOfDay(new Date()) ? parsedDay : new Date();
  const futureDay = parsedDay && !Number.isNaN(parsedDay.getTime()) && parsedDay > endOfDay(new Date()) ? format(parsedDay, "yyyy-MM-dd") : null;
  const customDay = parsedDay && !Number.isNaN(parsedDay.getTime()) && format(upTo, "yyyy-MM-dd") !== format(new Date(), "yyyy-MM-dd") ? format(upTo, "yyyy-MM-dd") : null;
  // Les entreprises de pertinence « Peu » sont hors pipeline : jamais dans la file de prospection.
  // File de prospection : jamais d'entreprise « non classifiée » (à classer dans Tri) ; la tâche ouverte exprès (?focus=) reste accessible.
  const queueAnd: Prisma.CalendarEntryWhereInput[] = [
    ENTRY_IN_PIPELINE,
    mode === "follow" ? ENTRY_FOLLOW : ENTRY_PROSPECTING,
    ...(mode === "prospect" ? [{ OR: [ENTRY_RATED, ...(sp.focus ? [{ id: sp.focus }] : [])] }] : []),
  ];
  // Tiers à jour (fiches modifiées depuis le dernier calcul), puis journée préparée toute seule au premier passage (une fois par jour).
  if (mode === "prospect") await refreshTiers();
  // Jamais une fiche dans « Appels » sans numéro, ni dans « Mails » sans adresse : la tâche change de canal, ou sort de la file.
  if (mode === "prospect") await rerouteDueFor(ownerFilter, upTo);
  if (mode === "prospect" && !session && !customDay && who === "me" && !restricted) await ensureDayPlan(user);
  const due = {
    status: "PLANNED" as const,
    date: { lte: endOfDay(upTo) },
    AND: [...queueAnd, ...cockpitEntryWhere(filters)],
    ...ownerFilter,
    ...(session ? { companyId: { in: session.companyIds } } : {}),
  };

  // Prospecter ouvert sans rien de précis : on choisit d'abord son Tier (un lien vers un canal, une session ou une tâche y va directement).
  if (mode === "prospect" && !sp.canal && !filters.tier && !sp.focus && !session && !sp.owner && !sp.jour) {
    const rows = await prisma.calendarEntry.findMany({
      where: { AND: [due, { OR: CHANNELS.map((c) => ({ type: { in: [...CHANNEL_ENTRY_TYPES[c]] }, ...notStopped(c) })) }] },
      select: { id: true, type: true, cycleStage: true, followUpNumber: true, notes: true, companyId: true, contactId: true, company: { select: { tier: true } } },
    });
    const steps = await conversationStages(rows.filter((e) => e.companyId && (isCycleStage(e.cycleStage) || !e.notes)).map((e) => ({ id: e.id, companyId: e.companyId!, contactId: e.contactId, stage: stageOfEntry(e) })));
    const stats = Object.fromEntries(TIERS.map((t) => [t, { CALL: 0, EMAIL: 0, LINKEDIN: 0, WHATSAPP: 0, mails: Object.fromEntries(MAIL_STEPS.map((m) => [m, 0])) }])) as Record<Tier, TierStats>;
    let noTier = 0;
    for (const e of rows) {
      if (!isTier(e.company?.tier)) {
        noTier++;
        continue;
      }
      const s = stats[e.company.tier];
      const c = CHANNELS.find((x) => (CHANNEL_ENTRY_TYPES[x] as readonly string[]).includes(e.type))!;
      s[c]++;
      const step = steps.get(e.id) ?? stageOfEntry(e);
      if (c === "EMAIL" && step && step in s.mails) s.mails[step as keyof TierStats["mails"]]++;
    }
    return <TierChooser stats={stats} noTier={noTier} />;
  }

  // Mails : toutes les plateformes sont chargées, la plateforme choisie se filtre ensuite (la colonne de gauche compte chacune).
  const mailSide = channel === "EMAIL" && mode === "prospect";
  const dueAnyCms = { ...due, AND: [...queueAnd, ...cockpitEntryWhere(filters, { cms: false })] };
  const [rawEntries, counts, unratedHidden, templates, mailAccount, calendarAccount] = await Promise.all([
    prisma.calendarEntry.findMany({
      // La tâche ouverte exprès (« Traiter » depuis Aujourd'hui, la fiche ou le calendrier) est toujours là, même prévue plus tard ou chez un collègue.
      where: {
        OR: [
          { ...(mailSide ? dueAnyCms : due), type: { in: [...CHANNEL_ENTRY_TYPES[channel]] }, ...notStopped(channel) },
          // Seul le responsable est levé, et la date pour une tâche hors cycle (rappel promis, suite choisie) : une étape du cycle ne s'ouvre
          // jamais avant son jour. Les règles de la file (« Peu », contact arrêté, page Prospecter / Clients) restent.
          ...(sp.focus
            ? [
                {
                  id: sp.focus,
                  status: "PLANNED" as const,
                  OR: [{ cycleStage: null }, { date: { lte: endOfDay(new Date()) } }],
                  type: { in: [...CHANNEL_ENTRY_TYPES[channel]] },
                  ...notStopped(channel),
                  AND: [ENTRY_IN_PIPELINE, mode === "follow" ? ENTRY_FOLLOW : ENTRY_PROSPECTING],
                  ...(restricted ? { ownerId: user?.uid ?? "" } : {}),
                },
              ]
            : []),
        ],
      },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      take: 300,
      include: {
        contact: true,
        company: {
          include: {
            // Tout l'historique récent de la fiche, toute l'équipe confondue (le reste : lien vers la fiche).
            // Historique du cockpit : les échanges seulement (envoyés, réponses, appels), pas les notes « Mail ouvert » ni les imports.
            interactions: { where: EXCHANGE_INTERACTION, orderBy: { date: "desc" }, take: 30 },
            contacts: true,
          },
        },
      },
    }),
    Promise.all(
      CHANNELS.map((c) =>
        prisma.calendarEntry.count({ where: { ...due, type: { in: [...CHANNEL_ENTRY_TYPES[c]] }, ...notStopped(c) } })
      )
    ),
    // Tâches du jour d'entreprises « non classifiées » : hors file, on le dit pour qu'on aille les classer.
    mode === "prospect"
      ? prisma.calendarEntry.count({
          where: { ...due, type: { in: [...CHANNEL_ENTRY_TYPES[channel]] }, AND: [ENTRY_IN_PIPELINE, ENTRY_PROSPECTING, { company: { is: { relevance: null } } }, { NOT: { notes: { startsWith: REPLY_NOTE_PREFIX } } }, ...cockpitEntryWhere(filters, { rel: false })] },
        })
      : Promise.resolve(0),
    prisma.emailTemplate.findMany({ orderBy: { createdAt: "desc" } }),
    user ? getGoogleAccount(user.uid, "MAIL") : null,
    user && isGoogleConfigured() ? getGoogleAccount(user.uid, "CALENDAR") : null,
  ]);

  const entries = withCompany(rawEntries);
  // Tâche qui vise une personne injoignable sur ce canal (appel à un contact sans numéro, mail sans adresse…) : elle bascule pour de bon sur
  // un contact joignable de l'entreprise, pour que l'écran et les actions (résultat, relances) visent la même personne.
  await Promise.all(
    entries.map(async (e) => {
      if (e.contact && eligibleFor(e.contact, channel)) return;
      const reachable = pickForChannel(e.company.contacts, channel);
      if (!reachable || reachable.id === e.contactId) return;
      await prisma.calendarEntry.update({ where: { id: e.id }, data: { contactId: reachable.id } });
      e.contact = reachable;
      e.contactId = reachable.id;
    })
  );
  const [contacted, convo] = await Promise.all([
    contactedChannels(entries.map((e) => e.company.id)),
    // Mail 1, relance 1… et LinkedIn 1, 2… : d'après ce qui a vraiment été envoyé au contact visé (historique), pas d'après la tâche.
    mode === "prospect"
      ? conversationStages(
          entries
            .filter((e) => isProspectStatus(e.company.status) && (isCycleStage(e.cycleStage) || !e.notes))
            .map((e) => {
              const all = sortContacts(e.company.contacts);
              return { id: e.id, companyId: e.company.id, contactId: (e.contact ?? pickForChannel(all, channel) ?? all[0])?.id ?? null, stage: stageOfEntry(e) };
            })
        )
      : new Map<string, never>(),
  ]);
  const todayStart = startOfDay(new Date()).getTime();
  const nowMs = new Date().getTime();
  const today = format(new Date(), "yyyy-MM-dd");
  // Tâches passées il y a peu : derrière les autres de leur catégorie.
  const skippedIds = new Set(entries.filter((e) => skippedRecently(e.skippedAt, nowMs)).map((e) => e.id));
  // Rang de l'adresse mail visée par chaque tâche (seulement pour la file de mails ; les autres canaux restent à égalité).
  const mailRanks = new Map<string, number>();
  // File d'appels : mobile d'abord, puis la ligne d'une personne nommée, puis le standard.
  const phoneRanks = new Map<string, number>();
  // Étape de chaque mail du schéma (0 : Mail 1, 1 : Relance 1…) et secteur de l'entreprise : la file de mails s'envoie par étape et par secteur.
  const mailStep = new Map<string, number>();
  if (channel === "EMAIL") for (const e of entries) {
    const st = convo.get(e.id);
    if (st && (MAIL_STEPS as string[]).includes(st)) mailStep.set(e.id, MAIL_STEPS.indexOf(st as (typeof MAIL_STEPS)[number]));
  }
  const sectorNamesList = channel === "EMAIL" ? sectorNames(await getSectorExtras()) : [];
  const sectorOf = new Map(
    channel === "EMAIL"
      ? entries.map((e) => [e.id, categoryOf({ name: e.company.name, website: e.company.website, tags: e.company.tags, sector: e.company.sector, shopCategory: e.company.shopCategory }, sectorNamesList).category])
      : []
  );
  const allItems: CockpitItem[] = entries
    .map((e) => {
      const all = sortContacts(e.company.contacts);
      const contact = e.contact ?? pickForChannel(all, channel) ?? all[0] ?? null;
      if (channel === "EMAIL") mailRanks.set(e.id, mailRank(contact?.email ?? contact?.email2, { contactName: contact?.name, companyName: e.company.name }));
      if (channel === "CALL" && contact) phoneRanks.set(e.id, phonesOf(contact).some(isMobileNumber) ? 0 : hasRealName(contact.name) ? 1 : 2);
      const summarize = (c: (typeof all)[number]) => ({
        id: c.id,
        name: c.name,
        role: c.role,
        email: c.email,
        email2: c.email2,
        phone: c.phone,
        phone2: c.phone2,
        linkedin: c.linkedin,
        isDecisionMaker: c.isDecisionMaker,
      });
      const conv = convo.get(e.id);
      return {
        id: e.id,
        type: e.type,
        followUpNumber: conv && stageDef(conv).channel === "EMAIL" ? mailFollowUp(conv) : e.followUpNumber,
        stage: mode === "prospect" && isProspectStatus(e.company.status) ? stageLabel(conv ?? stageOfEntry(e)) : null,
        overdue: e.date.getTime() < todayStart,
        date: e.date.toISOString(),
        notes: e.notes,
        contacted: contacted.get(e.company.id) ?? [],
        companyStatus: e.company.status,
        company: {
          id: e.company.id,
          name: e.company.name,
          legalName: e.company.legalName,
          website: e.company.website,
          sector: e.company.sector,
          city: e.company.city,
          size: e.company.size,
          score: e.company.score,
          siren: e.company.siren,
          revenue: e.company.revenue,
          netIncome: e.company.netIncome,
          productCount: e.company.productCount,
          avgPrice: e.company.avgPrice,
          monthlyVisits: e.company.monthlyVisits,
          linkedin: e.company.linkedin,
          instagram: e.company.instagram,
          status: e.company.status,
          statusKey: statusKey(e.company, reachOf(all)),
          relevance: e.company.relevance,
          tier: e.company.tier,
          cms: e.company.cms,
          demoUrl: e.company.demoUrl,
          pitch: pitchOf(e.company.pitch),
          competitors: competitorsOf(e.company.tags),
          notes: e.company.notes,
          painSegmentId: e.company.painSegmentId,
          painPoints: parsePains(e.company.painPoints),
        },
        contact: contact ? summarize(contact) : null,
        others: all.filter((c) => c.id !== contact?.id).map((c) => ({ ...summarize(c), stopped: c.stoppedChannels.length > 0, stoppedHere: c.stoppedChannels.includes(channel) })),
        history: e.company.interactions.map((i) => ({
          id: i.id,
          date: i.date.toISOString(),
          contactId: i.contactId,
          type: i.type,
          subject: i.subject,
          content: i.content,
          authorName: i.authorName,
        })),
      };
    })
    .sort(
      (a, b) =>
        Number(b.id === sp.focus) - Number(a.id === sp.focus) ||
        // Un rendez-vous ou un rappel promis dont l'heure approche passe avant tout.
        Number(priorityRank(b, nowMs) === 0) - Number(priorityRank(a, nowMs) === 0) ||
        // Puis l'étape de l'entreprise : Pilote 2, Pilote 1, test, avant test, démo, déployés, prospection.
        stageRank(a.company.status) - stageRank(b.company.status) ||
        // Ordre de la journée : réponses, échanges en cours, appels à retenter, relances, nouveaux.
        priorityRank(a, nowMs) - priorityRank(b, nowMs) ||
        // File de mails : tous les Mail 1, puis les Relance 1, 2, 3 (d'après ce que chaque contact a déjà reçu).
        (mailStep.get(a.id) ?? 9) - (mailStep.get(b.id) ?? 9) ||
        Number(skippedIds.has(a.id)) - Number(skippedIds.has(b.id)) ||
        // Niveau A (gros potentiel) avant B ; appels : mobiles et lignes directes avant les standards.
        tierRank(a.company.tier) - tierRank(b.company.tier) ||
        (phoneRanks.get(a.id) ?? 2) - (phoneRanks.get(b.id) ?? 2) ||
        Number(isReplyTask(b.notes)) - Number(isReplyTask(a.notes)) ||
        // File de mails : les adresses de personnes (prenom.nom@…) avant les boîtes génériques (contact@, info@…).
        (mailRanks.get(b.id) ?? MAIL_UNKNOWN) - (mailRanks.get(a.id) ?? MAIL_UNKNOWN) ||
        // Puis la pertinence de l'entreprise, avant l'ancienneté de la tâche.
        relevanceRank(a.company.relevance) - relevanceRank(b.company.relevance) ||
        Number(b.overdue) - Number(a.overdue) ||
        // À égalité : mélange du jour (stable pendant la journée, différent le lendemain) pour ne pas retrouver toujours les mêmes en tête.
        dayShuffle(a.id, today) - dayShuffle(b.id, today)
    );
  // Mails : étape (Mail 1, Relance 1…) en grand au-dessus de la file, secteur et plateforme à gauche (comme les Listes), chacun avec son compte.
  const etape = mailSide && MAIL_STEPS.includes(sp.etape as (typeof MAIL_STEPS)[number]) ? (sp.etape as (typeof MAIL_STEPS)[number]) : null;
  const secteur = mailSide && sp.secteur && [...sectorOf.values()].includes(sp.secteur) ? sp.secteur : null;
  const cmsOf = (i: CockpitItem): CockpitCms =>
    i.company.cms === "SHOPIFY" || i.company.cms === "PRESTASHOP" || i.company.cms === "WOOCOMMERCE" ? i.company.cms : "OTHER";
  const keep = (i: CockpitItem, by: { step?: boolean; sector?: boolean; cms?: boolean }) =>
    i.id === sp.focus ||
    ((!by.step || !etape || mailStep.get(i.id) === MAIL_STEPS.indexOf(etape)) &&
      (!by.sector || !secteur || sectorOf.get(i.id) === secteur) &&
      (!by.cms || !mailSide || !filters.cms || cmsOf(i) === filters.cms));
  const items = allItems.filter((i) => keep(i, { step: true, sector: true, cms: true }));
  const mailNavHref = (p: { etape?: string | null; secteur?: string | null; cms?: string | null }) => {
    const q = new URLSearchParams({ canal: "EMAIL" });
    // Le Tier choisi reste : changer d'étape, de secteur ou de plateforme ne mélange jamais les Tiers.
    for (const k of ["who", "owner", "session", "rel", "jour", "tier"] as const) if (sp[k]) q.set(k, sp[k]!);
    const e = p.etape === undefined ? etape : p.etape;
    const sc = p.secteur === undefined ? secteur : p.secteur;
    const cm = p.cms === undefined ? filters.cms : p.cms;
    if (e) q.set("etape", e);
    if (sc) q.set("secteur", sc);
    if (cm) q.set("cms", cm);
    return `/prospecter?${q}`;
  };
  const stepCounts = MAIL_STEPS.map((k, i) => ({ k, n: allItems.filter((it) => keep(it, { sector: true, cms: true }) && mailStep.get(it.id) === i).length }));
  const bySector = allItems.filter((it) => keep(it, { step: true, cms: true }));
  const sectorCounts = [...new Set(bySector.map((it) => sectorOf.get(it.id)!))]
    .map((name) => ({ name, n: bySector.filter((it) => sectorOf.get(it.id) === name).length }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "fr"));
  const byCms = allItems.filter((it) => keep(it, { step: true, sector: true }));
  const sideLink = (on: boolean) =>
    `flex shrink-0 items-center justify-between gap-2 rounded-lg px-3 py-1.5 ${on ? "bg-brand font-semibold text-on-brand" : "text-slate-700 hover:bg-slate-100"}`;
  const count = (on: boolean, n: number) => <span className={on ? "opacity-60" : "text-slate-400"}>{n}</span>;
  const mailSteps = mailSide ? (
    <nav aria-label="Étape des mails" className="grid grid-cols-2 gap-2 sm:grid-cols-5" data-testid="mail-steps">
      {[{ k: null, label: "Toutes", n: allItems.filter((it) => keep(it, { sector: true, cms: true })).length }, ...stepCounts.map(({ k, n }) => ({ k, label: MAIL_STEP_LABELS[k], n }))].map(
        ({ k, label, n }) => (
          <Link
            key={k ?? "all"}
            href={mailNavHref({ etape: k })}
            aria-current={etape === k ? "page" : undefined}
            data-step={k ?? "all"}
            className={`flex items-center justify-between gap-2 rounded-xl border-2 px-4 py-3 text-base font-bold whitespace-nowrap transition-colors xl:text-lg ${
              etape === k ? "border-brand bg-slate-100 text-slate-900" : "border-slate-200 bg-white text-slate-800 hover:border-slate-400"
            }`}
          >
            {label}
            <span className="ink-mono text-2xl tabular-nums">{n}</span>
          </Link>
        )
      )}
    </nav>
  ) : null;
  const mailAside = mailSide ? (
    <nav
      aria-label="Secteurs et plateformes"
      className="flex gap-1 self-start rounded-xl border border-slate-200 bg-white p-2 text-sm max-xl:w-full max-xl:overflow-x-auto xl:sticky xl:top-[calc(var(--header-h,7rem)+1rem)] xl:max-h-[calc(100dvh-var(--header-h,7rem)-2rem)] xl:flex-col xl:overflow-y-auto"
      data-testid="mail-side"
    >
      <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 max-xl:hidden">Secteur</p>
      <Link href={mailNavHref({ secteur: null })} aria-current={!secteur ? "page" : undefined} className={sideLink(!secteur)}>
        <span className="truncate">Tous les secteurs</span>
        {count(!secteur, bySector.length)}
      </Link>
      {sectorCounts.map(({ name, n }) => (
        <Link key={name} href={mailNavHref({ secteur: name })} aria-current={secteur === name ? "page" : undefined} className={sideLink(secteur === name)} data-sector={name}>
          <span className="truncate">{name}</span>
          {count(secteur === name, n)}
        </Link>
      ))}
      <p className="mt-3 px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500 max-xl:hidden">Plateforme</p>
      <span className="mx-1 w-px shrink-0 bg-slate-200 xl:hidden" aria-hidden />
      <Link href={mailNavHref({ cms: null })} aria-current={!filters.cms ? "page" : undefined} className={sideLink(!filters.cms)}>
        <span className="truncate">Toutes les plateformes</span>
        {count(!filters.cms, byCms.length)}
      </Link>
      {COCKPIT_CMS.map(([v, label]) => (
        <Link key={v} href={mailNavHref({ cms: v })} aria-current={filters.cms === v ? "page" : undefined} className={sideLink(filters.cms === v)} data-cms={v}>
          <span className="truncate">{label}</span>
          {count(filters.cms === v, byCms.filter((it) => cmsOf(it) === v).length)}
        </Link>
      ))}
    </nav>
  ) : null;

  const cockpit = (
    <Cockpit
      key={`${mode}-${channel}-${who}-${sp.session ?? ""}-${filters.tier ?? ""}-${filters.cms ?? ""}-${filters.rel.join(",")}-${etape ?? ""}-${secteur ?? ""}`}
      subNav={mailSteps}
      embedded={mailSide}
      hideCmsFilter={mailSide}
      filters={filters}
      mode={mode}
      day={customDay}
      laterDay={futureDay}
      owner={sp.owner ?? null}
      basePath={mode === "follow" ? "/suivre" : "/prospecter"}
      channel={channel}
      who={who}
      canSeeAll={!restricted}
      counts={{ CALL: counts[0], EMAIL: counts[1], LINKEDIN: counts[2], WHATSAPP: counts[3] }}
      unratedHidden={unratedHidden}
      items={items}
      templates={
        // Clients en suivi : leurs modèles, complétés des modèles par défaut de chaque étape (relance de proposition, bienvenue…).
        mode === "follow"
          ? {
              CALL: withBuiltinTemplates("CALL", pick(templates, "CALL")),
              EMAIL: [...withBuiltinTemplates("EMAIL", pick(templates, "EMAIL")), DOCS_TEMPLATE],
              LINKEDIN: withBuiltinTemplates("LINKEDIN", pick(templates, "LINKEDIN")),
              WHATSAPP: withBuiltinTemplates("WHATSAPP", pick(templates, "WHATSAPP")),
            }
          : {
              CALL: pick(templates, "CALL"),
              EMAIL: [...pick(templates, "EMAIL"), DOCS_TEMPLATE],
              LINKEDIN: pick(templates, "LINKEDIN"),
              // WhatsApp : le message par défaut tant que tu n'as pas rangé le tien, pour tous les Tiers, à l'étape « WhatsApp ».
              WHATSAPP: pick(templates, "WHATSAPP").some((t) => t.stage === "WHATSAPP_1" && !t.tiers.length) ? pick(templates, "WHATSAPP") : [...pick(templates, "WHATSAPP"), WHATSAPP_TEMPLATE],
            }
      }
      googleReady={Boolean(calendarAccount)}
      meName={user?.displayName ?? ""}
      gmailAccountEmail={mailAccount?.email ?? null}
      mailDrafts={hasGmailAccess(mailAccount)}
      myVars={await getMyVars(user?.uid)}
      painGrid={await getPainGrid()}
      favoriteTemplateId={user ? await getFavoriteTemplate(user.uid) : null}
      session={session ? { id: sp.session!, total: session.companyIds.length, skipped: session.skipped, fromLists: !!session.fromLists } : null}
    />
  );
  if (!mailAside) return cockpit;
  // Mails : secteurs et plateformes dans une colonne à gauche, la file à droite.
  return (
    <div>
      <div className="mx-auto grid max-w-[1680px] gap-4 xl:grid-cols-[15rem_minmax(0,1fr)]">
        {mailAside}
        {cockpit}
      </div>
    </div>
  );
}

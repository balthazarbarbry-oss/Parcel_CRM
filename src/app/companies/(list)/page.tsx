import Link from "next/link";
import { Bookmark, Eraser, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, Plus, Tags, Trash2, X } from "lucide-react";
import { redirect } from "next/navigation";
import { TRASH_DAYS } from "@/lib/trash";
import { btn, card, field, textarea, toolPageInner, toolPageOuter } from "@/lib/ui";
import { endOfDay, format, formatDistanceToNowStrict, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { prisma } from "@/lib/prisma";
import { rollOverdueDaily } from "@/lib/rollover";
import { pendingCount } from "@/lib/enrich";
import { EnrichProgress } from "@/components/EnrichProgress";
import { currentUser } from "@/lib/currentUser";
import { deleteView, importCompaniesCsv, importContactsFile, quickAddFromLinkedin, restoreDeletedCompany, saveView, splitToContact } from "@/app/actions";
import { CompaniesTable, type Column } from "@/components/CompaniesTable";
import { isMobileNumber, phonesOf } from "@/lib/contactPlan";
import { callTone, recentCalls } from "@/lib/callMarks";
import { isTier, skippedStage } from "@/lib/tierRules";
import { ConfirmButton } from "@/components/ConfirmButton";
import { ImportCompaniesForm } from "@/components/ImportCompaniesForm";
import { ImportContactsForm } from "@/components/ImportContactsForm";
import { KanbanBoard } from "@/components/KanbanBoard";
import { CompanyFilterPanel } from "@/components/CompanyFilterPanel";
import { CompanySearchBar } from "@/components/CompanySearchBar";
import { FilterToggle } from "@/components/FilterToggle";
import { AutoFilterForm } from "@/components/AutoFilterForm";
import { RememberCompaniesUrl } from "@/components/CompaniesListMemory";
import { PIPELINE_HREF, SpaceNav } from "@/components/SpaceNav";
import { ARCHIVED, STAGE_STATUSES, isFilterStatus, calendarEntryTypeLabels, companyCmsLabels, companyRelevanceLabels, leadSourceLabels, hasTime, reachOf, statusLabel, type FilterStatus } from "@/lib/labels";
import type { PipelineStatus, Prisma } from "@/generated/prisma";
import {
  ARCHIVED_WHERE,
  FILTER_KEYS,
  IN_PIPELINE,
  POOLS,
  PAGE_SIZES,
  SORTS,
  buildWhere,
  filtersToQuery,
  statusWhere,
  pickFilters,
  type SortKey,
} from "@/lib/companyFilters";

export const metadata = { title: "Entreprises" };

export const dynamic = "force-dynamic";

const input = field;
const DEFAULT_SORT: SortKey = "relevance";
const DEFAULT_DIR: Record<SortKey, "asc" | "desc"> = {
  relevance: "asc",
  name: "asc", sector: "asc", city: "asc", dept: "asc", score: "desc", revenue: "desc", status: "asc", updated: "desc",
};
const PER_COLUMN = 30;
const toolLink = "flex items-center gap-2 rounded-md px-3 py-2 font-medium text-slate-700 hover:bg-slate-50";

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  // Tâches en retard ramenées à aujourd'hui (une fois par jour) : la prochaine action affiche la date du jour.
  await rollOverdueDaily();
  const restricted = (await currentUser())?.role === "RESTRICTED";
  // Fiches importées pas encore complétées (SIREN, annuaire, site) : le bandeau les traite tant que la page est ouverte.
  const pendingEnrich = restricted ? 0 : await pendingCount();
  const trashed = sp.supprime && !restricted ? await prisma.deletedCompany.findUnique({ where: { id: sp.supprime }, select: { id: true, name: true } }) : null;
  const view: "liste" | "pipeline" = sp.view === "pipeline" ? "pipeline" : "liste";
  const filters = pickFilters(sp);
  const sortKey: SortKey = sp.sort && sp.sort in SORTS ? (sp.sort as SortKey) : DEFAULT_SORT;
  const dir: "asc" | "desc" = sp.dir === "asc" || sp.dir === "desc" ? sp.dir : DEFAULT_DIR[sortKey];
  const size = PAGE_SIZES.includes(Number(sp.size)) ? Number(sp.size) : 50;
  const where = buildWhere(filters);
  const filterQuery = filtersToQuery(filters);

  // Effectifs affichés sur les pastilles : chaque groupe est compté avec les autres filtres appliqués (sauf le sien).
  // Un prospect est à contacter (email) et/ou à appeler (numéro) : il peut donc figurer sous deux pastilles. Les entreprises de pertinence « Peu » sont « Archivées ».
  const withoutStatus = buildWhere({ ...filters, status: undefined });
  const [total, sectors, views, users, toContactStats, tagRows, stageGroups, everyone, prospectCounts, archivedTotal, relevanceGroups, cmsGroups, groups] = await Promise.all([
    prisma.company.count({ where }),
    prisma.company.groupBy({ by: ["sector"], _count: true, where: { sector: { not: null } }, orderBy: { sector: "asc" } }),
    prisma.savedView.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.user.findMany({ where: { prospects: true }, orderBy: { createdAt: "asc" } }),
    prisma.company.groupBy({ by: ["assignedToId"], where: POOLS.TO_CONTACT, _count: true }),
    // Liste des tags existants : la base les dédoublonne (au lieu de rapatrier les tags de toutes les entreprises à chaque chargement).
    prisma.$queryRawUnsafe<{ tag: string }[]>(`SELECT DISTINCT unnest("tags") AS tag FROM "Company"`),
    prisma.company.groupBy({ by: ["status"], _count: true, where: { AND: [withoutStatus, IN_PIPELINE] } }),
    prisma.company.count({ where: withoutStatus }),
    Promise.all((["NONE", "TO_CONTACT", "TO_CALL"] as const).map(async (k) => [k, await prisma.company.count({ where: { AND: [withoutStatus, statusWhere(k)] } })] as const)),
    prisma.company.count({ where: { AND: [withoutStatus, ARCHIVED_WHERE] } }),
    prisma.company.groupBy({ by: ["relevance"], _count: true, where: buildWhere({ ...filters, relevance: undefined }) }),
    prisma.company.groupBy({ by: ["cms"], _count: true, where: buildWhere({ ...filters, cms: undefined }) }),
    // Groupes (fiches qui ont des marques), pour le filtre.
    prisma.company.findMany({ where: { members: { some: {} } }, select: { id: true, name: true, _count: { select: { members: true } } }, orderBy: { name: "asc" } }),
  ]);
  const statusCounts: Record<string, number> = {
    ...Object.fromEntries(stageGroups.map((g) => [g.status, g._count])),
    ...Object.fromEntries(prospectCounts),
    [ARCHIVED]: archivedTotal,
  };
  const relevanceCounts = Object.fromEntries(relevanceGroups.map((g) => [g.relevance ?? "none", g._count]));
  const cmsCounts = Object.fromEntries(cmsGroups.map((g) => [g.cms ?? "none", g._count]));
  const allStatusTotal = everyone;
  const allTags = tagRows.map((r) => r.tag).sort((a, b) => a.localeCompare(b));

  const pageCount = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pageCount, Math.max(1, Math.floor(Number(sp.page)) || 1));

  // Les entreprises « Perdu » passent toujours après les autres, quel que soit le tri choisi.
  const orderBy: Prisma.CompanyOrderByWithRelationInput[] =
    sortKey === "relevance"
      ? [{ relevance: { sort: dir, nulls: "last" } }, { status: "asc" }, { score: { sort: "desc", nulls: "last" } }, { name: "asc" }]
      : [{ [SORTS[sortKey]]: dir }, { name: "asc" }];
  const rowInclude = {
    // Tous les contacts : leur email / numéro donnent le statut d'un prospect (à contacter, à appeler, les deux ou aucun).
    contacts: { orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }] },
    _count: { select: { contacts: true } },
    assignedTo: { select: { displayName: true } },
    // Dernier contact (appel, mail, rendez-vous, message LinkedIn : pas les simples notes) et prochaine action prévue.
    interactions: {
      where: { OR: [{ type: { not: "NOTE" as const } }, { subject: { in: ["LinkedIn", "WhatsApp"] } }] },
      orderBy: { date: "desc" as const },
      take: 1,
      select: { type: true, subject: true, date: true },
    },
    calendarEntries: { where: { status: "PLANNED" as const }, orderBy: { date: "asc" as const }, take: 1, select: { type: true, date: true, notes: true } },
  };
  const activeWhere: Prisma.CompanyWhereInput = { AND: [where, { status: { not: "LOST" } }] };
  const lostWhere: Prisma.CompanyWhereInput = { AND: [where, { status: "LOST" }] };
  const pageRows = [];
  if (view === "liste") {
    const skip = (page - 1) * size;
    const activeCount = await prisma.company.count({ where: activeWhere });
    if (skip < activeCount) {
      pageRows.push(...(await prisma.company.findMany({ where: activeWhere, orderBy, skip, take: size, include: rowInclude })));
    }
    if (pageRows.length < size) {
      pageRows.push(
        ...(await prisma.company.findMany({
          where: lostWhere,
          orderBy,
          skip: Math.max(0, skip - activeCount),
          take: size - pageRows.length,
          include: rowInclude,
        }))
      );
    }
  }

  const cardSelect = {
    id: true,
    name: true,
    sector: true,
    city: true,
    score: true,
    status: true,
    tier: true,
    calendarEntries: { where: { status: "PLANNED" as const }, orderBy: { date: "asc" as const }, take: 1, select: { date: true, type: true } },
  };
  const toCard = (c: { id: string; name: string; sector: string | null; city: string | null; score: number | null; tier: string | null; calendarEntries: { date: Date; type: import("@/generated/prisma").CalendarEntryType }[] }) => ({
    id: c.id,
    tier: c.tier,
    name: c.name,
    sector: c.sector,
    city: c.city,
    score: c.score,
    nextTask: c.calendarEntries[0]
      ? {
          label: calendarEntryTypeLabels[c.calendarEntries[0].type],
          dateLabel: format(c.calendarEntries[0].date, hasTime(c.calendarEntries[0].type) ? "dd/MM HH:mm" : "dd/MM"),
        }
      : null,
  });
  // Colonnes du pipeline : les prospects (à trier, à prospecter : chaque entreprise une seule fois), puis les étapes.
  // La colonne « Archivée » (pertinence « Peu ») est à part, en lecture seule.
  const tierFilter = isTier(filters.tier) ? filters.tier : null;
  const kanbanKeys: FilterStatus[] = ["NONE", "PROSPECT", ...STAGE_STATUSES];
  const kanbanColumns = view === "pipeline"
    ? await Promise.all(
        kanbanKeys.map(async (key) => {
          const columnWhere: Prisma.CompanyWhereInput = { AND: [where, statusWhere(key)] };
          const cards = await prisma.company.findMany({
            where: columnWhere,
            orderBy: [{ relevance: { sort: "asc", nulls: "last" } }, { score: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
            take: PER_COLUMN,
            select: cardSelect,
          });
          const columnTotal = cards.length < PER_COLUMN ? cards.length : await prisma.company.count({ where: columnWhere });
          return { key, total: columnTotal, cards: cards.map(toCard) };
        })
      ).then((columns) => columns.filter((c) => c.total > 0 || !skippedStage(tierFilter, c.key as PipelineStatus)))
    : [];
  const archivedColumn = view === "pipeline"
    ? await prisma.company.findMany({
        where: { AND: [where, ARCHIVED_WHERE] },
        orderBy: [{ score: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
        take: PER_COLUMN,
        select: cardSelect,
      })
    : [];
  const archivedCards = archivedColumn.map(toCard);
  const archivedInView = view === "pipeline" ? (archivedCards.length < PER_COLUMN ? archivedCards.length : await prisma.company.count({ where: { AND: [where, ARCHIVED_WHERE] } })) : 0;

  const link = (extra: Record<string, string | undefined>) => {
    const q = filtersToQuery(filters, {
      sort: sortKey === DEFAULT_SORT && dir === DEFAULT_DIR[DEFAULT_SORT] ? undefined : sortKey,
      dir: dir === DEFAULT_DIR[sortKey] ? undefined : dir,
      size: size === 50 ? undefined : String(size),
      ...extra,
    });
    return `/companies${q ? `?${q}` : ""}`;
  };

  const sortLink = (key: SortKey) => {
    const active = key === sortKey;
    const nextDir = active ? (dir === "asc" ? "desc" : "asc") : DEFAULT_DIR[key];
    const q = filtersToQuery(filters, {
      sort: key,
      dir: nextDir === DEFAULT_DIR[key] ? undefined : nextDir,
      size: size === 50 ? undefined : String(size),
    });
    return `/companies?${q}`;
  };

  const columns: Column[] = (
    [
      ["name", "Entreprise"],
      ["sector", "Secteur"],
      ["city", "Ville"],
      ["revenue", "CA"],
      ["status", "Statut"],
    ] as [SortKey, string][]
  ).map(([key, label]) => ({
    key,
    label,
    href: sortLink(key),
    arrow: key === sortKey ? (dir === "asc" ? "▲" : "▼") : "",
  }));

  const hasFilters = Object.keys(filters).length > 0;
  const viewQuery = filtersToQuery(filters, {
    sort: sortKey === DEFAULT_SORT && dir === DEFAULT_DIR[DEFAULT_SORT] ? undefined : sortKey,
    dir: dir === DEFAULT_DIR[sortKey] ? undefined : dir,
  });

  // Ligne verte : un 06/07 sur la fiche, pas appelée aujourd'hui, et pas eue au téléphone les 3 jours d'avant (hors « Perdu »).
  const calls = await recentCalls(pageRows.map((c) => c.id));

  const rows = pageRows.map((c) => ({
    tier: c.tier,
    toCall: c.status !== "LOST" && c.contacts.some((k) => phonesOf(k).some(isMobileNumber)) && callTone(calls, c.id) !== "red",
    id: c.id,
    name: c.name,
    sector: c.sector,
    city: c.city,
    department: c.department,
    score: c.score,
    revenue: c.revenue,
    status: c.status,
    tags: c.tags,
    contactName: c.contacts[0]?.name ?? null,
    contactRole: c.contacts[0]?.role ?? null,
    contactCount: c._count.contacts,
    contactPhone: c.contacts.flatMap(phonesOf)[0] ?? null,
    contactEmail: c.contacts.map((x) => x.email || x.email2).find(Boolean) ?? null,
    assignedToName: c.assignedTo?.displayName ?? null,
    assignedToId: c.assignedToId,
    website: c.website,
    linkedin: c.linkedin,
    cms: c.cms,
    relevance: c.relevance,
    ...(() => {
      const reach = reachOf(c.contacts);
      return { reachContact: reach.contact, reachCall: reach.call };
    })(),
    lastContact: c.interactions[0]
      ? {
          label: c.interactions[0].subject === "LinkedIn" ? "LinkedIn" : c.interactions[0].type === "CALL" ? "Appel" : c.interactions[0].type === "EMAIL" ? "Mail" : "Rendez-vous",
          ago: formatDistanceToNowStrict(c.interactions[0].date, { locale: fr, addSuffix: true }),
          day: format(c.interactions[0].date, "dd/MM/yyyy"),
        }
      : null,
    nextAction: c.calendarEntries[0]
      ? {
          label: calendarEntryTypeLabels[c.calendarEntries[0].type],
          day: format(c.calendarEntries[0].date, hasTime(c.calendarEntries[0].type) ? "dd/MM HH:mm" : "dd/MM"),
          overdue: c.calendarEntries[0].date < startOfDay(new Date()),
          today: c.calendarEntries[0].date >= startOfDay(new Date()) && c.calendarEntries[0].date <= endOfDay(new Date()),
        }
      : null,
  }));

  const toContactByUser = new Map(toContactStats.map((s) => [s.assignedToId, s._count]));
  const toContactUnassigned = toContactByUser.get(null) ?? 0;
  const toContactTotal = toContactStats.reduce((sum, s) => sum + s._count, 0);

  /** Adresse de la liste avec un filtre changé (« undefined » = retiré) ; garde les autres filtres, le tri, la vue et la taille de page. */
  const hrefFor = (patch: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    for (const k of FILTER_KEYS) {
      const v = k in patch ? patch[k] : filters[k];
      if (v) params.set(k, v);
    }
    if (sortKey !== DEFAULT_SORT) params.set("sort", sortKey);
    if (dir !== DEFAULT_DIR[sortKey]) params.set("dir", dir);
    if (view === "pipeline") params.set("view", "pipeline");
    if (sp.size && PAGE_SIZES.includes(Number(sp.size))) params.set("size", sp.size);
    return `/companies${params.toString() ? `?${params.toString()}` : ""}`;
  };
  const resetHref = view === "pipeline" ? "/companies?view=pipeline" : "/companies";
  const activeCount = FILTER_KEYS.filter((k) => k !== "q" && filters[k]).length;
  const filterLabels: Record<string, (v: string) => string> = {
    q: (v) => `Recherche : « ${v} »`,
    status: (v) => `Statut : ${isFilterStatus(v) ? statusLabel(v) : v}`,
    relevance: (v) => `Pertinence : ${v === "none" ? "non classifiée" : (companyRelevanceLabels[v as keyof typeof companyRelevanceLabels] ?? v)}`,
    cms: (v) => `Plateforme : ${v === "none" ? "non renseignée" : (companyCmsLabels[v as keyof typeof companyCmsLabels] ?? v)}`,
    source: (v) => `Source : ${v === "none" ? "non renseignée" : (leadSourceLabels[v as keyof typeof leadSourceLabels] ?? v)}`,
    pipeline: () => "Dans la pipeline (hors « Peu »)",
    sector: (v) => `Secteur : ${v}`,
    tag: (v) => `Tag : ${v}`,
    phonePrefix: (v) => `Numéro : ${v === "06" || v === "07" || v === "06-07" ? "06 / 07" : v}`,
    email: (v) => `Email : ${v === "yes" ? "renseigné" : "absent"}`,
    dirigeant: (v) => `Dirigeant : ${v === "yes" ? "renseigné" : "absent"}`,
    assignedTo: (v) => `Assigné : ${v === "unassigned" ? "personne" : (users.find((u) => u.id === v)?.displayName ?? v)}`,
    group: (v) => (v === "any" ? "Dans un groupe" : v === "none" ? "Hors groupe" : `Groupe : ${groups.find((g) => g.id === v)?.name ?? "introuvable"}`),
  };
  const activeFilters = FILTER_KEYS.filter((k) => filters[k]).map((k) => ({ key: k, label: (filterLabels[k] ?? ((v: string) => `${k} : ${v}`))(filters[k]!) }));

  const currentQuery = new URLSearchParams(
    Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "" && !["imported", "skipped", "small", "importError", "linkedinAdded", "supprime"].includes(e[0]))
  ).toString();

  return (
    <div className={toolPageOuter}>
    <div className={`${toolPageInner} flex flex-col gap-3`}>
      {view === "liste" && <RememberCompaniesUrl href={`/companies${currentQuery ? `?${currentQuery}` : ""}`} />}
      {trashed && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm">
          <span>
            « {trashed.name} » est dans la corbeille (récupérable {TRASH_DAYS} jours).
          </span>
          <form
            action={async () => {
              "use server";
              redirect(`/companies/${await restoreDeletedCompany(trashed.id)}`);
            }}
          >
            <button className="font-semibold text-blue-800 hover:underline">Annuler</button>
          </form>
          <Link href="/companies/corbeille" className="text-slate-600 hover:underline">Voir la corbeille</Link>
        </div>
      )}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-3">
          <SpaceNav space="listes" current={view === "pipeline" ? PIPELINE_HREF : "/companies"} />
          <h1 className="sr-only">{view === "pipeline" ? "Pipeline" : "Entreprises"}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!restricted && view === "liste" && (
            <details className="relative max-md:hidden">
              <summary className={`${btn("ghost")} cursor-pointer list-none`}>
                Outils
                <ChevronDown aria-hidden className="h-4 w-4 text-slate-400" />
              </summary>
              <div className="absolute right-0 z-20 mt-1 flex min-w-[13rem] flex-col rounded-lg border border-slate-200 bg-white p-1.5 text-sm shadow-lg">
                <Link href="/companies/duplicates" className={toolLink}>
                  <Copy aria-hidden className="h-4 w-4" />
                  Doublons
                </Link>
                <Link href="/companies/secteurs" className={toolLink}>
                  <Tags aria-hidden className="h-4 w-4" />
                  Secteurs
                </Link>
                <Link href="/companies/nettoyage" className={toolLink}>
                  <Eraser aria-hidden className="h-4 w-4" />
                  Nettoyage
                </Link>
                <Link href="/companies/corbeille" className={toolLink}>
                  <Trash2 aria-hidden className="h-4 w-4" />
                  Corbeille
                </Link>
                <a href="#importer" className={toolLink}>
                  <Download aria-hidden className="h-4 w-4 rotate-180" />
                  Importer un fichier
                </a>
              </div>
            </details>
          )}
          <details className="relative max-md:hidden">
            <summary className={`${btn("secondary")} cursor-pointer list-none`}>
              <Download aria-hidden className="h-4 w-4" />
              Exporter
              <ChevronDown aria-hidden className="h-4 w-4 text-slate-400" />
            </summary>
            <div className="absolute z-20 mt-1 flex min-w-[14rem] flex-col rounded-lg border border-slate-200 bg-white p-1.5 text-sm shadow-lg max-sm:left-0 sm:right-0">
              <a href="/api/export" className="rounded-md px-3 py-2 text-slate-700 hover:bg-slate-50">Fichier CSV</a>
              <a href="/api/export/xlsx" className="rounded-md px-3 py-2 text-slate-700 hover:bg-slate-50">Fichier Excel</a>
              <a
                href="/api/export/a-completer"
                title="Excel des fiches avec moins de 3 mails et moins de 3 numéros (sans les fiches archivées ni perdues)"
                className="rounded-md px-3 py-2 text-slate-700 hover:bg-slate-50"
              >
                Fiches à compléter (Excel)
              </a>
            </div>
          </details>
          <Link href="/companies/new" aria-label="Nouvelle entreprise" className={btn("primary")}>
            <Plus aria-hidden className="h-4 w-4" />
            <span className="max-sm:hidden">Nouvelle entreprise</span>
          </Link>
        </div>
      </div>

      {pendingEnrich > 0 && !restricted && <EnrichProgress initialRemaining={pendingEnrich} />}
      {sp.imported !== undefined && (
        <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2">
          {sp.imported} entreprise(s) importée(s){Number(sp.skipped) > 0 ? `, ${sp.skipped} doublon(s) ignoré(s) (SIREN, site web ou nom déjà présents)` : ""}
          {Number(sp.small) > 0 ? `, ${sp.small} petite(s) boutique(s) écartée(s) (niveau C)` : ""}.
        </p>
      )}
      {sp.importError && (
        <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg px-4 py-2">Import impossible : {sp.importError}</p>
      )}
      {sp.linkedinAdded !== undefined && (
        <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-4 py-2">
          {sp.linkedinAdded} fiche(s) créée(s) depuis LinkedIn — complète-les manuellement.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <FilterToggle count={activeCount} />
        <CompanySearchBar
          defaultValue={filters.q}
          hiddenFields={[
            ...FILTER_KEYS.filter((k) => k !== "q").map((k) => ({ name: k, value: filters[k] })),
            { name: "sort", value: sortKey !== DEFAULT_SORT ? sortKey : undefined },
            { name: "dir", value: dir !== DEFAULT_DIR[sortKey] ? dir : undefined },
            { name: "view", value: view === "pipeline" ? "pipeline" : undefined },
          ]}
          inputClassName={`${input} h-9 w-full ${filters.q ? "border-emerald-800 ring-1 ring-emerald-800" : ""}`}
        />
        {(views.length > 0 || hasFilters) && (
          <details className="relative" data-testid="saved-views">
            <summary className={`${btn("secondary")} cursor-pointer list-none`}>
              <Bookmark aria-hidden className="h-4 w-4" />
              <span className="max-sm:sr-only">Vues</span>
              {views.length > 0 && <span className="text-slate-500">{views.length}</span>}
              <ChevronDown aria-hidden className="h-4 w-4 text-slate-400 max-sm:hidden" />
            </summary>
            <div className="absolute right-0 z-20 mt-1 flex w-72 flex-col gap-1 rounded-lg border border-slate-200 bg-white p-1.5 text-sm shadow-lg">
              {views.map((v) => (
                <span key={v.id} className="flex items-center rounded-md hover:bg-slate-50">
                  <Link href={`/companies${v.query ? `?${v.query}` : ""}`} className="min-w-0 flex-1 truncate px-3 py-2 font-medium text-slate-700">
                    {v.name}
                  </Link>
                  <ConfirmButton
                    action={deleteView.bind(null, v.id)}
                    message={`Supprimer la vue « ${v.name} » ?`}
                    className="flex h-8 w-8 items-center justify-center text-slate-400 hover:text-red-600"
                  >
                    <X aria-hidden className="h-3.5 w-3.5" />
                    <span className="sr-only">Supprimer la vue</span>
                  </ConfirmButton>
                </span>
              ))}
              {hasFilters ? (
                <form action={saveView} className="flex items-center gap-2 border-t border-slate-100 p-1.5 pt-2">
                  <input type="hidden" name="query" value={viewQuery} />
                  <input name="name" required aria-label="Nom de la vue" placeholder="Nom de la vue" className={`${input} h-8 min-w-0 flex-1`} />
                  <button className={btn("secondary", "sm")}>Enregistrer</button>
                </form>
              ) : (
                <p className="px-3 py-1.5 text-xs text-slate-500">Filtre la liste pour enregistrer une nouvelle vue.</p>
              )}
            </div>
          </details>
        )}
      </div>

      {activeFilters.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="sr-only">Filtres actifs :</span>
          {activeFilters.map((f) => (
            <Link
              key={f.key}
              href={hrefFor({ [f.key]: undefined })}
              title="Retirer ce filtre"
              className="group inline-flex h-7 items-center gap-1.5 rounded-full bg-brand pl-3 pr-2 text-xs font-semibold text-on-brand transition-colors hover:bg-brand-strong"
            >
              {f.label}
              <X aria-hidden className="h-3.5 w-3.5 opacity-70 group-hover:opacity-100" />
            </Link>
          ))}
          <Link href={resetHref} className="text-xs font-medium text-slate-500 hover:text-red-600 transition-colors">
            Tout effacer
          </Link>
        </div>
      )}

      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        <CompanyFilterPanel
          filters={filters}
          hrefFor={hrefFor}
          resetHref={resetHref}
          activeCount={activeCount}
          statusCounts={statusCounts}
          relevanceCounts={relevanceCounts}
          cmsCounts={cmsCounts}
          total={allStatusTotal}
          sectors={sectors}
          tags={allTags}
          users={users.map((u) => ({ id: u.id, displayName: u.displayName }))}
          groups={groups.map((g) => ({ id: g.id, name: g.name, count: g._count.members }))}
        />

        <div className="flex-1 min-w-0 flex flex-col gap-5">
          {view === "pipeline" ? (
            <KanbanBoard columns={kanbanColumns} archived={archivedCards} archivedTotal={archivedInView} perColumn={PER_COLUMN} tier={tierFilter} />
          ) : (
            <>
              <CompaniesTable rows={rows} columns={columns} total={total} filterQuery={filterQuery} users={users.map((u) => ({ id: u.id, displayName: u.displayName }))} canLaunch={!restricted} />

              <div className="flex items-center justify-between flex-wrap gap-3 text-sm">
                <AutoFilterForm className="flex items-center gap-2">
                  {FILTER_KEYS.map((k) => filters[k] && <input key={k} type="hidden" name={k} value={filters[k]} />)}
                  {sortKey !== DEFAULT_SORT && <input type="hidden" name="sort" value={sortKey} />}
                  {dir !== DEFAULT_DIR[sortKey] && <input type="hidden" name="dir" value={dir} />}
                  <label htmlFor="page-size" className="text-slate-500">Par page</label>
                  <select id="page-size" name="size" defaultValue={String(size)} className={`${input} h-8`}>
                    {PAGE_SIZES.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </AutoFilterForm>

                <form action="/companies" className="flex items-center gap-2">
                  {FILTER_KEYS.map((k) => filters[k] && <input key={k} type="hidden" name={k} value={filters[k]} />)}
                  {sortKey !== DEFAULT_SORT && <input type="hidden" name="sort" value={sortKey} />}
                  {dir !== DEFAULT_DIR[sortKey] && <input type="hidden" name="dir" value={dir} />}
                  {size !== 50 && <input type="hidden" name="size" value={size} />}
                  {page > 1 && (
                    <Link href={link({ page: String(page - 1) })} rel="prev" aria-label="Page précédente" className={btn("secondary", "sm")}>
                      <ChevronLeft aria-hidden className="h-4 w-4" />
                    </Link>
                  )}
                  <label className="flex items-center gap-1.5 tabular-nums text-slate-600">
                    Page
                    <input name="page" type="number" min={1} max={pageCount} defaultValue={page} aria-label="Aller à la page" className={`${input} h-8 w-16 px-2 text-center`} />
                    / {pageCount}
                  </label>
                  {page < pageCount && (
                    <Link href={link({ page: String(page + 1) })} rel="next" aria-label="Page suivante" className={btn("secondary", "sm")}>
                      <ChevronRight aria-hidden className="h-4 w-4" />
                    </Link>
                  )}
                </form>
              </div>
            </>
          )}
        </div>
      </div>

      {view === "liste" && users.length >= 2 && (
        <details className={`${card} p-5`}>
          <summary className="cursor-pointer font-semibold text-slate-900">Répartir les prospects « À contacter »</summary>
          <p className="text-sm text-slate-500 mt-3">
            Les autres statuts restent communs à tout le monde : cette répartition ne concerne que les prospects « À contacter » (ceux qui
            ont au moins un email). {toContactTotal.toLocaleString("fr-FR")} fiche(s), dont{" "}
            <strong>{toContactUnassigned.toLocaleString("fr-FR")} non assignée(s)</strong>.
          </p>
          <ul className="text-sm text-slate-600 mt-2 flex flex-wrap gap-x-6 gap-y-1">
            {users.map((u) => (
              <li key={u.id}>
                <strong className="text-slate-800">{u.displayName}</strong> : {(toContactByUser.get(u.id) ?? 0).toLocaleString("fr-FR")}
              </li>
            ))}
          </ul>
          <form action={splitToContact} className="flex items-center gap-3 mt-3 flex-wrap">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="resetAll" />
              Réinitialiser et tout redistribuer (y compris les fiches déjà assignées)
            </label>
            <button className={btn("primary")}>
              Répartir maintenant à parts égales
            </button>
          </form>
        </details>
      )}

      {view === "liste" && (
        <details id="importer" className={`${card} scroll-mt-24 p-5`}>
          <summary className="cursor-pointer font-semibold text-slate-900">Importer un fichier Excel ou CSV</summary>
          <p className="text-sm text-slate-500 mt-3">
            Fichier Excel (.xlsx) ou CSV, la première ligne contenant les en-têtes. Il faut le nom de l&apos;entreprise (« Entreprise » ou « Nom ») ou
            son site (« Site », « URL ») : une simple liste de sites, même sans en-tête, suffit. Chaque fiche est ensuite complétée toute seule :
            SIREN retrouvé (mentions légales du site, Pappers ou annuaire officiel), raison sociale, adresse, CA, effectif, dirigeant, CMS et
            catalogue. Les autres colonnes reconnues : raison sociale, secteur, site web, effectif, ville, score, SIREN, NAF,
            CA, année CA, adresse, code postal, LinkedIn, Instagram, Facebook, statut, notes, et pour le contact : contact, email, téléphone,
            fonction. Les noms en anglais (<code>name</code>, <code>website</code>…) marchent aussi, de même qu&apos;un fichier exporté du CRM.
            Les entreprises déjà présentes (même SIREN, site web ou nom) sont ignorées. 4 Mo maximum par fichier.
          </p>
          <ImportCompaniesForm action={importCompaniesCsv} buttonClass={btn("primary")} />
        </details>
      )}

      {view === "liste" && (
        <details id="importer-contacts" className={`${card} scroll-mt-24 p-5`}>
          <summary className="cursor-pointer font-semibold text-slate-900">Ajouter des contacts aux fiches (Excel ou CSV)</summary>
          <p className="text-sm text-slate-500 mt-3">
            Une ligne par entreprise : « Entreprise », puis pour chaque personne « Nom prénom 1 », « Poste 1 », « Mail 1 », « Numéro 1 », « Nom
            prénom 2 »… (le fichier « Fiches à compléter » une fois rempli), ou une personne par ligne (« Contact », « Fonction », « Email »,
            « Téléphone »). L&apos;entreprise est retrouvée par son nom exact. Une personne déjà sur la fiche (même nom, mail ou numéro) est
            seulement complétée : rien n&apos;est remplacé. Tu vois d&apos;abord ce qui sera fait, puis tu confirmes.
          </p>
          <ImportContactsForm action={importContactsFile} buttonClass={btn("primary")} secondaryClass={btn("secondary")} />
        </details>
      )}

      {view === "liste" && (
        <details className={`${card} p-5`}>
          <summary className="cursor-pointer font-semibold text-slate-900">Ajout rapide depuis LinkedIn</summary>
          <p className="text-sm text-slate-500 mt-3">
            Colle une ou plusieurs URLs de profils LinkedIn (une par ligne). Une fiche est créée pour chacune (nom déduit de
            l&apos;URL, à corriger) — LinkedIn ne permet pas de récupérer automatiquement les infos, tout le reste est à
            compléter à la main.
          </p>
          <form action={quickAddFromLinkedin} className="flex flex-col gap-2 mt-3">
            <textarea
              name="urls"
              rows={4}
              required
              placeholder={"https://www.linkedin.com/in/jean-dupont\nhttps://www.linkedin.com/in/marie-martin"}
              className={`${textarea} font-mono text-xs`}
            />
            <button className={`${btn("primary")} self-start`}>Ajouter</button>
          </form>
        </details>
      )}
    </div>
    </div>
  );
}

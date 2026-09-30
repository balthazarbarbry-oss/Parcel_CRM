import Link from "next/link";
import { format } from "date-fns";
import { prisma } from "@/lib/prisma";
import { syncProspectingStatuses } from "@/lib/statusSync";
import { currentUser } from "@/lib/currentUser";
import { deleteView, importCompaniesCsv, quickAddFromLinkedin, saveView, splitToContact } from "@/app/actions";
import { CompaniesTable, type Column } from "@/components/CompaniesTable";
import { ConfirmButton } from "@/components/ConfirmButton";
import { KanbanBoard } from "@/components/KanbanBoard";
import { RelevanceFilterSelect } from "@/components/RelevanceFilterSelect";
import { CompanySearchBar } from "@/components/CompanySearchBar";
import { RememberCompaniesUrl } from "@/components/CompaniesListMemory";
import { calendarEntryTypeLabels, companyRelevanceOrder, hasTime, FILTER_ACTIVE, pipelineStatusChip, pipelineStatusLabels, pipelineStatusOrder } from "@/lib/labels";
import type { CompanyRelevance, Prisma } from "@/generated/prisma";
import {
  FILTER_KEYS,
  PAGE_SIZES,
  PHONE_MOBILE,
  SORTS,
  buildWhere,
  filtersToQuery,
  phonePrefixes,
  pickFilters,
  type SortKey,
} from "@/lib/companyFilters";

export const dynamic = "force-dynamic";

const input = "border border-black/15 rounded-md px-3 py-2 text-sm bg-white";
/** Liste déroulante de filtre : vert foncé quand le filtre est activé. */
const filterInput = (active: boolean) =>
  active ? `border rounded-md px-3 py-2 text-sm font-medium ${FILTER_ACTIVE}` : input;
const OPTION = "bg-white text-slate-900 font-normal";
const DEFAULT_SORT: SortKey = "relevance";
const DEFAULT_DIR: Record<SortKey, "asc" | "desc"> = {
  relevance: "asc",
  name: "asc", sector: "asc", city: "asc", dept: "asc", score: "desc", revenue: "desc", status: "asc", updated: "desc",
};
const PER_COLUMN = 30;

export default async function CompaniesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  // Mise à jour automatique des statuts (écriture) : inutile, et source de contention, pour un profil qui ne fait que consulter.
  const restricted = (await currentUser())?.role === "RESTRICTED";
  if (!restricted) await syncProspectingStatuses();
  const view: "liste" | "pipeline" = sp.view === "pipeline" ? "pipeline" : "liste";
  const filters = pickFilters(sp);
  const sortKey: SortKey = sp.sort && sp.sort in SORTS ? (sp.sort as SortKey) : DEFAULT_SORT;
  const dir: "asc" | "desc" = sp.dir === "asc" || sp.dir === "desc" ? sp.dir : DEFAULT_DIR[sortKey];
  const size = PAGE_SIZES.includes(Number(sp.size)) ? Number(sp.size) : 50;
  const where = buildWhere(filters);
  const filterQuery = filtersToQuery(filters);
  const viewHref = (v: "liste" | "pipeline") => {
    const q = filtersToQuery(filters, { view: v === "liste" ? undefined : v });
    return `/companies${q ? `?${q}` : ""}`;
  };

  const [total, sectors, views, users, toContactStats, tagRows] = await Promise.all([
    prisma.company.count({ where }),
    prisma.company.groupBy({ by: ["sector"], _count: true, where: { sector: { not: null } }, orderBy: { sector: "asc" } }),
    prisma.savedView.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.user.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.company.groupBy({ by: ["assignedToId"], where: { status: "TO_CONTACT" }, _count: true }),
    // Liste des tags existants : la base les dédoublonne (au lieu de rapatrier les tags de toutes les entreprises à chaque chargement).
    prisma.$queryRawUnsafe<{ tag: string }[]>(`SELECT DISTINCT unnest("tags") AS tag FROM "Company"`),
  ]);
  const allTags = tagRows.map((r) => r.tag).sort((a, b) => a.localeCompare(b));

  const pageCount = Math.max(1, Math.ceil(total / size));
  const page = Math.min(pageCount, Math.max(1, Math.floor(Number(sp.page)) || 1));

  // Les entreprises « Perdu » passent toujours après les autres, quel que soit le tri choisi.
  const orderBy: Prisma.CompanyOrderByWithRelationInput[] =
    sortKey === "relevance"
      ? [{ relevance: { sort: dir, nulls: "last" } }, { status: "asc" }, { score: { sort: "desc", nulls: "last" } }, { name: "asc" }]
      : [{ [SORTS[sortKey]]: dir }, { name: "asc" }];
  const rowInclude = {
    contacts: { orderBy: [{ isPrimary: "desc" as const }, { createdAt: "asc" as const }], take: 1 },
    _count: { select: { contacts: true } },
    assignedTo: { select: { displayName: true } },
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

  const pipelineColumns = view === "pipeline"
    ? await Promise.all(
        pipelineStatusOrder.map((status) =>
          prisma.company.findMany({
            where: { ...where, status },
            orderBy: [{ relevance: { sort: "asc", nulls: "last" } }, { score: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
            take: PER_COLUMN,
            select: {
              id: true,
              name: true,
              sector: true,
              city: true,
              score: true,
              status: true,
              calendarEntries: {
                where: { status: "PLANNED" },
                orderBy: { date: "asc" },
                take: 1,
                select: { date: true, type: true },
              },
            },
          })
        )
      )
    : [];
  const pipelineTotals = view === "pipeline" ? await prisma.company.groupBy({ by: ["status"], _count: true, where }) : [];
  const pipelineTotalByStatus = Object.fromEntries(pipelineTotals.map((t) => [t.status, t._count]));
  const pipelineCards = pipelineColumns.flat().map((c) => ({
    id: c.id,
    name: c.name,
    sector: c.sector,
    city: c.city,
    score: c.score,
    status: c.status,
    nextTask: c.calendarEntries[0]
      ? {
          label: calendarEntryTypeLabels[c.calendarEntries[0].type],
          dateLabel: format(c.calendarEntries[0].date, hasTime(c.calendarEntries[0].type) ? "dd/MM HH:mm" : "dd/MM"),
        }
      : null,
  }));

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

  const rows = pageRows.map((c) => ({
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
    assignedToName: c.assignedTo?.displayName ?? null,
    cms: c.cms,
    relevance: c.relevance,
  }));

  const toContactByUser = new Map(toContactStats.map((s) => [s.assignedToId, s._count]));
  const toContactUnassigned = toContactByUser.get(null) ?? 0;
  const toContactTotal = toContactStats.reduce((sum, s) => sum + s._count, 0);

  const statusHref = (status?: string) => {
    const params = new URLSearchParams();
    for (const k of FILTER_KEYS) {
      if (k === "status") continue;
      if (filters[k]) params.set(k, filters[k]!);
    }
    if (status) params.set("status", status);
    if (view === "pipeline") params.set("view", "pipeline");
    return `/companies${params.toString() ? `?${params.toString()}` : ""}`;
  };

  const relevanceHref = (relevance?: string) => {
    const params = new URLSearchParams();
    for (const k of FILTER_KEYS) {
      if (k === "relevance") continue;
      if (filters[k]) params.set(k, filters[k]!);
    }
    if (relevance) params.set("relevance", relevance);
    if (view === "pipeline") params.set("view", "pipeline");
    return `/companies${params.toString() ? `?${params.toString()}` : ""}`;
  };
  const relevanceHrefs: Record<string, string> = {
    "": relevanceHref(undefined),
    ...Object.fromEntries(companyRelevanceOrder.map((r) => [r, relevanceHref(r)])),
  };

  const currentQuery = new URLSearchParams(
    Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== "" && !["imported", "skipped", "linkedinAdded"].includes(e[0]))
  ).toString();

  return (
    <div className="mx-[calc(50%-50vw)] px-6 flex flex-col gap-5">
      <RememberCompaniesUrl href={`/companies${currentQuery ? `?${currentQuery}` : ""}`} />
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl font-semibold tracking-tight">Entreprises</h1>
          <div className="flex items-center gap-1 rounded-md border border-black/15 bg-white p-1">
            <Link
              href={viewHref("liste")}
              className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${view === "liste" ? "bg-blue-950 text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              Liste
            </Link>
            <Link
              href={viewHref("pipeline")}
              className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${view === "pipeline" ? "bg-blue-950 text-white" : "text-slate-600 hover:bg-slate-100"}`}
            >
              Pipeline
            </Link>
          </div>
          <RelevanceFilterSelect hrefs={relevanceHrefs} current={(filters.relevance as CompanyRelevance) ?? ""} />
        </div>
        <div className="flex items-center gap-2 text-sm">
          <Link href="/companies/duplicates" className="rounded-md border border-black/15 px-4 py-2 hover:bg-slate-50">
            Doublons
          </Link>
          <a href="/api/export" className="rounded-md border border-black/15 px-4 py-2 hover:bg-slate-50">
            Exporter CSV
          </a>
          <a href="/api/export/xlsx" className="rounded-md border border-black/15 px-4 py-2 hover:bg-slate-50">
            Exporter Excel
          </a>
          <Link href="/companies/new" className="rounded-md bg-blue-950 text-white px-4 py-2 hover:bg-blue-900 transition-colors">
            + Nouvelle entreprise
          </Link>
        </div>
      </div>

      {sp.imported !== undefined && (
        <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-4 py-2">
          {sp.imported} entreprise(s) importée(s){Number(sp.skipped) > 0 ? `, ${sp.skipped} doublon(s) ignoré(s) (SIREN, site web ou nom déjà présents)` : ""}.
        </p>
      )}
      {sp.linkedinAdded !== undefined && (
        <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-4 py-2">
          {sp.linkedinAdded} fiche(s) créée(s) depuis LinkedIn — complète-les manuellement.
        </p>
      )}

      {(views.length > 0 || hasFilters) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">Vues :</span>
          {views.map((v) => (
            <span key={v.id} className="inline-flex items-center rounded-full border border-black/15 bg-white overflow-hidden">
              <Link href={`/companies${v.query ? `?${v.query}` : ""}`} className="px-3 py-1 hover:bg-slate-50">
                {v.name}
              </Link>
              <ConfirmButton
                action={deleteView.bind(null, v.id)}
                message={`Supprimer la vue « ${v.name} » ?`}
                className="px-2 py-1 text-slate-400 hover:text-red-600 border-l border-black/10"
              >
                ×
              </ConfirmButton>
            </span>
          ))}
          {hasFilters && (
            <form action={saveView} className="inline-flex items-center gap-2">
              <input type="hidden" name="query" value={viewQuery} />
              <input name="name" required placeholder="Nom de la vue" className={`${input} py-1`} />
              <button className="rounded-md border border-black/15 px-3 py-1 hover:bg-slate-50">Enregistrer cette vue</button>
            </form>
          )}
        </div>
      )}

      <CompanySearchBar
        defaultValue={filters.q}
        hiddenFields={[
          ...FILTER_KEYS.filter((k) => k !== "q").map((k) => ({ name: k, value: filters[k] })),
          { name: "sort", value: sortKey !== DEFAULT_SORT ? sortKey : undefined },
          { name: "dir", value: dir !== DEFAULT_DIR[sortKey] ? dir : undefined },
          { name: "view", value: view === "pipeline" ? "pipeline" : undefined },
        ]}
        inputClassName={`${input} w-full ${filters.q ? "border-emerald-800 ring-1 ring-emerald-800" : ""}`}
      />

      <div className="flex gap-4 items-start">
        <aside className="w-64 shrink-0 rounded-lg border border-black/10 bg-white p-4 flex flex-col gap-3 sticky top-4">
          <h2 className="font-medium text-sm text-slate-700">Filtrer les entreprises</h2>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-slate-500">Statut</span>
            <div className="flex flex-wrap gap-1.5">
              <Link
                href={statusHref(undefined)}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold border transition-colors ${
                  !filters.status ? "bg-slate-800 text-white border-slate-800" : "border-black/15 text-slate-600 hover:bg-slate-50"
                }`}
              >
                Tous
              </Link>
              {pipelineStatusOrder.map((s) => {
                const active = filters.status === s;
                return (
                  <Link
                    key={s}
                    href={statusHref(s)}
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold border transition-colors ${
                      active ? `${FILTER_ACTIVE} shadow-sm` : pipelineStatusChip[s]
                    }`}
                  >
                    {pipelineStatusLabels[s]}
                  </Link>
                );
              })}
            </div>
          </div>

          <form action="/companies" className="flex flex-col gap-3">
            {filters.status && <input type="hidden" name="status" value={filters.status} />}
            {filters.q && <input type="hidden" name="q" value={filters.q} />}
            {filters.relevance && <input type="hidden" name="relevance" value={filters.relevance} />}
            {sortKey !== DEFAULT_SORT && <input type="hidden" name="sort" value={sortKey} />}
            {dir !== DEFAULT_DIR[sortKey] && <input type="hidden" name="dir" value={dir} />}
            {view === "pipeline" && <input type="hidden" name="view" value="pipeline" />}
            <select name="sector" defaultValue={filters.sector ?? ""} className={filterInput(!!filters.sector)}>
              <option className={OPTION} value="">Tous les secteurs</option>
              {sectors.map((s) => (
                <option key={s.sector} value={s.sector ?? ""} className={OPTION}>{s.sector} ({s._count})</option>
              ))}
            </select>
            {allTags.length > 0 && (
              <select name="tag" defaultValue={filters.tag ?? ""} className={filterInput(!!filters.tag)}>
                <option className={OPTION} value="">Tous les tags</option>
                {allTags.map((t) => (
                  <option key={t} value={t} className={OPTION}>{t}</option>
                ))}
              </select>
            )}
            <select name="phonePrefix" defaultValue={filters.phonePrefix ? (phonePrefixes(filters.phonePrefix).includes("06") ? PHONE_MOBILE : filters.phonePrefix) : ""} className={filterInput(!!filters.phonePrefix)}>
              <option className={OPTION} value="">Premier numéro : tous</option>
              <option className={OPTION} value="01">01 — Île-de-France</option>
              <option className={OPTION} value="02">02 — Nord-Ouest</option>
              <option className={OPTION} value="03">03 — Nord-Est</option>
              <option className={OPTION} value="04">04 — Sud-Est</option>
              <option className={OPTION} value="05">05 — Sud-Ouest</option>
              <option className={OPTION} value="06-07">06 / 07 — Mobiles</option>
              <option className={OPTION} value="08">08 — Numéros spéciaux</option>
              <option className={OPTION} value="09">09 — Fixe VoIP</option>
            </select>
            <Tri name="email" label="Email" value={filters.email} />
            <Tri name="dirigeant" label="Dirigeant" value={filters.dirigeant} />
            {users.length > 0 && (
              <select name="assignedTo" defaultValue={filters.assignedTo ?? ""} className={filterInput(!!filters.assignedTo)}>
                <option className={OPTION} value="">Assigné : tous</option>
                <option className={OPTION} value="unassigned">Non assigné</option>
                {users.map((u) => (
                  <option className={OPTION} key={u.id} value={u.id}>{u.displayName}</option>
                ))}
              </select>
            )}
            <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">Filtrer</button>
            {hasFilters && (
              <Link href="/companies" className="text-sm text-slate-600 underline text-center">Réinitialiser</Link>
            )}
          </form>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col gap-5">
          {view === "pipeline" ? (
            <KanbanBoard companies={pipelineCards} totals={pipelineTotalByStatus} perColumn={PER_COLUMN} />
          ) : (
            <>
              <p className="text-sm text-slate-500">{total.toLocaleString("fr-FR")} résultat(s)</p>

              <CompaniesTable rows={rows} columns={columns} total={total} filterQuery={filterQuery} users={users.map((u) => ({ id: u.id, displayName: u.displayName }))} canLaunch={!restricted} />

              <div className="flex items-center justify-between flex-wrap gap-3 text-sm">
                <form action="/companies" className="flex items-center gap-2">
                  {FILTER_KEYS.map((k) => filters[k] && <input key={k} type="hidden" name={k} value={filters[k]} />)}
                  {sortKey !== DEFAULT_SORT && <input type="hidden" name="sort" value={sortKey} />}
                  {dir !== DEFAULT_DIR[sortKey] && <input type="hidden" name="dir" value={dir} />}
                  <label className="text-slate-500">Par page</label>
                  <select name="size" defaultValue={String(size)} className={`${input} py-1`}>
                    {PAGE_SIZES.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                  <button className="rounded-md border border-black/15 px-3 py-1 hover:bg-slate-50">OK</button>
                </form>

                <div className="flex items-center gap-3">
                  {page > 1 && (
                    <Link href={link({ page: String(page - 1) })} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">
                      ← Précédent
                    </Link>
                  )}
                  <span className="text-slate-600">Page {page} / {pageCount}</span>
                  {page < pageCount && (
                    <Link href={link({ page: String(page + 1) })} className="rounded-md border border-black/15 px-3 py-1.5 hover:bg-slate-50">
                      Suivant →
                    </Link>
                  )}
                </div>

                <form action="/companies" className="flex items-center gap-2">
                  {FILTER_KEYS.map((k) => filters[k] && <input key={k} type="hidden" name={k} value={filters[k]} />)}
                  {sortKey !== DEFAULT_SORT && <input type="hidden" name="sort" value={sortKey} />}
                  {dir !== DEFAULT_DIR[sortKey] && <input type="hidden" name="dir" value={dir} />}
                  {size !== 50 && <input type="hidden" name="size" value={size} />}
                  <label className="text-slate-500">Aller à la page</label>
                  <input name="page" type="number" min={1} max={pageCount} defaultValue={page} className={`${input} w-20 py-1`} />
                  <button className="rounded-md border border-black/15 px-3 py-1 hover:bg-slate-50">Aller</button>
                </form>
              </div>
            </>
          )}
        </div>
      </div>

      {view === "liste" && users.length >= 2 && (
        <details className="rounded-lg border border-black/10 bg-white p-5">
          <summary className="font-medium cursor-pointer">Répartir les prospects « À contacter »</summary>
          <p className="text-sm text-slate-500 mt-3">
            Les autres statuts restent communs à tout le monde : cette répartition ne concerne que l&apos;étape «
            {pipelineStatusLabels.TO_CONTACT} ». {toContactTotal.toLocaleString("fr-FR")} fiche(s) à ce statut, dont{" "}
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
            <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">
              Répartir maintenant à parts égales
            </button>
          </form>
        </details>
      )}

      {view === "liste" && (
        <details className="rounded-lg border border-black/10 bg-white p-5">
          <summary className="font-medium cursor-pointer">Importer un fichier CSV</summary>
          <p className="text-sm text-slate-500 mt-3">
            Colonnes reconnues (première ligne = en-têtes) : <code>name</code> (obligatoire), <code>legal_name</code>,{" "}
            <code>sector</code>, <code>website</code>, <code>size</code>, <code>city</code>, <code>score</code>,{" "}
            <code>siren</code>, <code>naf</code>, <code>revenue</code>, <code>revenue_year</code>, <code>address</code>,{" "}
            <code>postal_code</code>, <code>linkedin</code>, <code>instagram</code>, <code>facebook</code>, <code>status</code>,{" "}
            <code>notes</code>, <code>contact_name</code>, <code>contact_email</code>, <code>contact_phone</code>,{" "}
            <code>contact_role</code>. Le plus simple : exporte d&apos;abord un CSV pour obtenir le modèle.
          </p>
          <form action={importCompaniesCsv} className="flex gap-2 mt-3 items-center">
            <input type="file" name="file" accept=".csv,text/csv" required className="text-sm" />
            <button className="rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">Importer</button>
          </form>
        </details>
      )}

      {view === "liste" && (
        <details className="rounded-lg border border-black/10 bg-white p-5">
          <summary className="font-medium cursor-pointer">Ajout rapide depuis LinkedIn</summary>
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
              className={`${input} font-mono text-xs`}
            />
            <button className="self-start rounded-md bg-blue-950 text-white text-sm px-4 py-2 hover:bg-blue-900">Ajouter</button>
          </form>
        </details>
      )}
    </div>
  );
}

function Tri({ name, label, value }: { name: string; label: string; value?: string }) {
  return (
    <select name={name} defaultValue={value ?? ""} className={filterInput(!!value)} aria-label={label}>
      <option className={OPTION} value="">{label} : tous</option>
      <option value="yes" className={OPTION}>Avec {label.toLowerCase()}</option>
      <option value="no" className={OPTION}>Sans {label.toLowerCase()}</option>
    </select>
  );
}

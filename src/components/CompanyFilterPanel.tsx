import { MobileFold } from "@/components/MobileFold";
import Link from "next/link";
import { FilterSelect } from "@/components/FilterSelect";
import { FilterSection } from "@/components/FilterSection";
import { SectorFilter } from "@/components/SectorFilter";
import { PHONE_MOBILE, type Filters } from "@/lib/companyFilters";
import { NO_TIER_LABEL, TIERS, TIER_COLORS, TIER_NAMES, isTier } from "@/lib/tierRules";
import {
  FILTER_ACTIVE,
  RELEVANCE_UNSET,
  companyRelevanceColors,
  companyRelevanceLabels,
  companyRelevanceOrder,
  ARCHIVED,
  ARCHIVED_HINT,
  FILTER_STATUS_ORDER,
  filterStatusChip,
  filterStatusLabel,
  type FilterStatus,
  companyCmsLabels,
  leadSourceLabels,
  leadSourceOrder,
} from "@/lib/labels";

type Href = (patch: Record<string, string | undefined>) => string;

const STATUS_HINTS: Partial<Record<FilterStatus, string>> = {
  NONE: "Prospects d'avant le call de démo sans email ni numéro utilisable",
  TO_CONTACT: "Prospects d'avant le call de démo qui ont au moins un email (ils peuvent aussi être à appeler)",
  TO_CALL: "Prospects d'avant le call de démo qui ont au moins un numéro (ils peuvent aussi être à contacter)",
  [ARCHIVED]: ARCHIVED_HINT,
};

const sectionTitle = "text-xs font-semibold uppercase tracking-wide text-slate-500";
const chipBase = "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors";

function Check() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 -ml-0.5" aria-hidden>
      <path fillRule="evenodd" d="M16.7 5.3a1 1 0 010 1.4l-7.5 7.5a1 1 0 01-1.4 0L3.3 9.7a1 1 0 011.4-1.4l3.8 3.8 6.8-6.8a1 1 0 011.4 0z" clipRule="evenodd" />
    </svg>
  );
}

function Chip({ href, active, className, children, title }: { href: string; active: boolean; className: string; children: React.ReactNode; title?: string }) {
  return (
    <Link href={href} title={title} className={`${chipBase} ${active ? `${FILTER_ACTIVE} shadow-sm` : className}`}>
      {active && <Check />}
      {children}
    </Link>
  );
}

const Count = ({ n }: { n: number | undefined }) => (n == null ? null : <span className="font-medium opacity-60 tabular-nums">{n.toLocaleString("fr-FR")}</span>);

/** Segmenté « Tous / Avec / Sans » pour un filtre à trois états. */
function Segmented({ name, label, filters, hrefFor }: { name: "email" | "dirigeant"; label: string; filters: Filters; hrefFor: Href }) {
  const current = filters[name] ?? "";
  const items: [string, string][] = [["", "Tous"], ["yes", "Avec"], ["no", "Sans"]];
  return (
    <div className="flex flex-col gap-1.5">
      <span className={sectionTitle}>{label}</span>
      <div className="grid grid-cols-3 rounded-xl bg-slate-100 p-1 gap-1">
        {items.map(([value, text]) => {
          const active = current === value;
          return (
            <Link
              key={value}
              href={hrefFor({ [name]: value || undefined })}
              className={`rounded-lg py-1.5 text-center text-xs font-semibold transition-all ${
                active ? (value ? `${FILTER_ACTIVE} shadow-sm` : "bg-white text-slate-800 shadow-sm") : "text-slate-500 hover:text-slate-800"
              }`}
            >
              {text}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

const PHONE_PREFIXES: [string, string, string][] = [
  ["01", "01", "Île-de-France"],
  ["02", "02", "Nord-Ouest"],
  ["03", "03", "Nord-Est"],
  ["04", "04", "Sud-Est"],
  ["05", "05", "Sud-Ouest"],
  [PHONE_MOBILE, "06 / 07", "Mobiles"],
  ["08", "08", "Numéros spéciaux"],
  ["09", "09", "Fixe VoIP"],
];

/** Panneau de filtres de la liste et du pipeline des entreprises : chaque choix s'applique tout de suite, un filtre actif est en vert foncé. */
export function CompanyFilterPanel({
  filters,
  hrefFor,
  resetHref,
  activeCount,
  statusCounts,
  relevanceCounts,
  cmsCounts,
  total,
  sectors,
  tags,
  users,
  groups,
}: {
  filters: Filters;
  hrefFor: Href;
  resetHref: string;
  activeCount: number;
  statusCounts: Record<string, number>;
  relevanceCounts: Record<string, number>;
  cmsCounts: Record<string, number>;
  total: number;
  sectors: { sector: string | null; _count: number }[];
  tags: string[];
  users: { id: string; displayName: string }[];
  /** Groupes et leur nombre de marques. */
  groups: { id: string; name: string; count: number }[];
}) {
  const phone = filters.phonePrefix === "06" || filters.phonePrefix === "07" ? PHONE_MOBILE : filters.phonePrefix;
  const hrefs = (key: string, values: string[]) => Object.fromEntries([["", hrefFor({ [key]: undefined })], ...values.map((v) => [v, hrefFor({ [key]: v })])]);

  return (
    <MobileFold id="company-filters" label="Filtres" badge={activeCount}>
    <aside className="filter-panel mt-2 flex flex-col gap-6 rounded-xl border border-slate-200 bg-white p-5 md:sticky md:top-24 md:mt-0 md:max-h-[calc(100dvh-7rem)] md:w-64 md:shrink-0 md:overflow-y-auto">
      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
          <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden>
            <path d="M3 4a1 1 0 011-1h12a1 1 0 01.8 1.6L12 11v4.4a1 1 0 01-.55.9l-2 1A1 1 0 018 16.4V11L3.2 4.6A1 1 0 013 4z" />
          </svg>
        </span>
        <h2 className="font-semibold text-slate-800">Filtres</h2>
        {activeCount > 0 && <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-on-brand">{activeCount}</span>}
        {activeCount > 0 && (
          <Link href={resetHref} className="ml-auto text-xs font-medium text-slate-500 hover:text-red-600 transition-colors">
            Tout effacer
          </Link>
        )}
      </div>

      <FilterSection id="statut" title="Statut" forceOpen={!!filters.status}>
        <div className="flex flex-wrap gap-1.5">
          <Chip href={hrefFor({ status: undefined })} active={false} className={!filters.status ? "bg-slate-800 text-white border-slate-800" : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100"}>
            Tous <Count n={total} />
          </Chip>
          {FILTER_STATUS_ORDER.map((s) => (
            <Chip
              key={s}
              href={filters.status === s ? hrefFor({ status: undefined }) : hrefFor({ status: s })}
              active={filters.status === s}
              className={filterStatusChip(s)}
              title={STATUS_HINTS[s]}
            >
              {filterStatusLabel(s)} <Count n={statusCounts[s] ?? 0} />
            </Chip>
          ))}
        </div>
      </FilterSection>

      <FilterSection id="cms" title="Plateforme (CMS)" forceOpen={!!filters.cms}>
        <div className="flex flex-wrap gap-1.5">
          {([...(Object.keys(companyCmsLabels) as (keyof typeof companyCmsLabels)[]), "none"] as const).map((c) => (
            <Chip
              key={c}
              href={filters.cms === c ? hrefFor({ cms: undefined }) : hrefFor({ cms: c })}
              active={filters.cms === c}
              className="border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              {c === "none" ? "Non renseignée" : companyCmsLabels[c]} <Count n={cmsCounts[c] ?? 0} />
            </Chip>
          ))}
        </div>
      </FilterSection>

      <FilterSection id="source" title="Source" defaultOpen={false} forceOpen={!!filters.source}>
        <div className="flex flex-wrap gap-1.5">
          {[...leadSourceOrder, "none" as const].map((src) => (
            <Chip
              key={src}
              href={filters.source === src ? hrefFor({ source: undefined }) : hrefFor({ source: src })}
              active={filters.source === src}
              className="border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              {src === "none" ? "Non renseignée" : leadSourceLabels[src]}
            </Chip>
          ))}
        </div>
      </FilterSection>

      <FilterSection id="tier" title="Tier" forceOpen={!!filters.tier}>
        <div className="flex flex-wrap gap-1.5">
          {[...TIERS, "none"].map((t) => (
            <Chip key={t} href={filters.tier === t ? hrefFor({ tier: undefined }) : hrefFor({ tier: t })} active={filters.tier === t} className={isTier(t) ? `border-transparent ${TIER_COLORS[t]}` : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}>
              {isTier(t) ? TIER_NAMES[t] : NO_TIER_LABEL}
            </Chip>
          ))}
        </div>
      </FilterSection>

      <FilterSection id="pertinence" title="Pertinence Parcel" forceOpen={!!filters.relevance || !!filters.pipeline}>
        <div className="flex flex-wrap gap-1.5">
          {companyRelevanceOrder.map((r) => (
            <Chip
              key={r}
              href={filters.relevance === r ? hrefFor({ relevance: undefined }) : hrefFor({ relevance: r })}
              active={filters.relevance === r}
              className={
                r === "LOW"
                  ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              }
              title={r === "LOW" ? "Hors pipeline : ni file de prospection, ni chiffres du tableau de bord" : undefined}
            >
              <span className={`h-2 w-2 rounded-full ${filters.relevance === r ? "bg-white" : companyRelevanceColors[r].dot}`} />
              {companyRelevanceLabels[r]} <Count n={relevanceCounts[r] ?? 0} />
            </Chip>
          ))}
          <Chip
            href={filters.relevance === "none" ? hrefFor({ relevance: undefined }) : hrefFor({ relevance: "none" })}
            active={filters.relevance === "none"}
            className="border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200"
            title="Pas encore de critère de pertinence défini"
          >
            <span className={`h-2 w-2 rounded-full ${filters.relevance === "none" ? "bg-white" : RELEVANCE_UNSET.dot}`} />
            {RELEVANCE_UNSET.label} <Count n={relevanceCounts["none"] ?? 0} />
          </Chip>
        </div>
        <Chip
          href={filters.pipeline === "1" ? hrefFor({ pipeline: undefined }) : hrefFor({ pipeline: "1" })}
          active={filters.pipeline === "1"}
          className="self-start border-dashed border-black/20 bg-white text-slate-600 hover:bg-slate-50"
          title="Masque les entreprises de pertinence « Peu », considérées hors pipeline"
        >
          Dans la pipeline uniquement
        </Chip>
      </FilterSection>

      <FilterSection id="assigne" title="Assigné à" forceOpen={!!filters.assignedTo}>
        <div className="flex flex-wrap gap-1.5">
          {[...users.map((u) => ({ id: u.id, name: u.displayName })), { id: "unassigned", name: "Non assigné" }].map((u) => (
            <Chip
              key={u.id}
              href={filters.assignedTo === u.id ? hrefFor({ assignedTo: undefined }) : hrefFor({ assignedTo: u.id })}
              active={filters.assignedTo === u.id}
              className="border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              {u.id !== "unassigned" && (
                <span className={`flex h-4 w-4 items-center justify-center rounded-full text-xs font-bold ${filters.assignedTo === u.id ? "bg-white/25 text-white" : "bg-slate-200 text-slate-600"}`}>
                  {u.name.charAt(0).toUpperCase()}
                </span>
              )}
              {u.name}
            </Chip>
          ))}
        </div>
      </FilterSection>

      <FilterSection id="secteur" title="Secteur" forceOpen={!!filters.sector}>
        <SectorFilter
          current={filters.sector ?? ""}
          hrefs={hrefs("sector", sectors.map((s) => s.sector ?? ""))}
          options={sectors.filter((s) => s.sector).map((s) => ({ value: s.sector!, count: s._count }))}
        />
      </FilterSection>

      <FilterSection id="numero" title="Premier numéro de téléphone" defaultOpen={false} forceOpen={!!filters.phonePrefix}>
        <div className="flex flex-wrap gap-1.5">
          {PHONE_PREFIXES.map(([value, text, hint]) => (
            <Chip
              key={value}
              href={phone === value ? hrefFor({ phonePrefix: undefined }) : hrefFor({ phonePrefix: value })}
              active={phone === value}
              title={hint}
              className="border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 tabular-nums"
            >
              {text}
            </Chip>
          ))}
        </div>
      </FilterSection>

      <FilterSection id="coordonnees" title="Coordonnées" defaultOpen={false} forceOpen={!!filters.email || !!filters.dirigeant}>
        <div className="grid grid-cols-1 gap-4">
          <Segmented name="email" label="Adresse email" filters={filters} hrefFor={hrefFor} />
          <Segmented name="dirigeant" label="Dirigeant renseigné" filters={filters} hrefFor={hrefFor} />
        </div>
      </FilterSection>

      {(groups.length > 0 || filters.group) && (
        <FilterSection id="groupe" title="Groupe" defaultOpen={false} forceOpen={!!filters.group}>
          <FilterSelect
            label="Groupe"
            current={filters.group ?? ""}
            allLabel="Toutes les fiches"
            hrefs={hrefs("group", ["any", "none", ...groups.map((g) => g.id)])}
            options={[
              { value: "any", label: "Dans un groupe (groupes et marques)" },
              { value: "none", label: "Hors groupe" },
              ...groups.map((g) => ({ value: g.id, label: `${g.name} (${g.count} marque${g.count > 1 ? "s" : ""})` })),
            ]}
          />
        </FilterSection>
      )}

      {tags.length > 0 && (
        <FilterSection id="tag" title="Tag" defaultOpen={false} forceOpen={!!filters.tag}>
          <FilterSelect label="Tag" current={filters.tag ?? ""} allLabel="Tous les tags" hrefs={hrefs("tag", tags)} options={tags.map((t) => ({ value: t, label: t }))} />
        </FilterSection>
      )}
    </aside>
    </MobileFold>
  );
}

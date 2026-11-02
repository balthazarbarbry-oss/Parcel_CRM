import { MobileFold } from "@/components/MobileFold";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { phonesOf, sortContacts } from "@/lib/contactPlan";
import { currentUser } from "@/lib/currentUser";
import { triCandidates, triTotals } from "@/lib/triQueue";
import { TRI_EMAILS, TRI_MOBILES, TRI_VIEWS, isTriView, type TriGap, type TriOrder, type TriView } from "@/lib/triQueueShared";
import { TriSession, type TriItem } from "@/components/TriSession";
import { EnrichProgress } from "@/components/EnrichProgress";
import { pendingCount } from "@/lib/enrich";
import { competitorsOf } from "@/lib/competitors";
import { suggestionFor } from "@/lib/relevanceScoreRow";
import { categoryOf } from "@/lib/shopCategory";
import { getSectorExtras, getSectorOptions } from "@/lib/sectorSettings";
import { sectorNames } from "@/lib/sectors";
import { getCompetitorOptions } from "@/lib/competitorSettings";
import { ARCHIVED, FILTER_ACTIVE, FILTER_STATUS_ORDER, companyCmsLabels, companyRelevanceLabels, filterStatusChip, filterStatusLabel, isFilterStatus } from "@/lib/labels";

export const metadata = { title: "Tri" };

export const dynamic = "force-dynamic";

const chipBase = "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-all duration-150";
const sectionTitle = "text-[11px] font-bold uppercase tracking-wider text-slate-400";

/**
 * « Tri » : parcourir les fiches une par une, au geste, pour renseigner la pertinence (onglets Shopify, PrestaShop, Autres), le Tier des fiches sans CA (onglet Tier ;
 * onglet Résultat quand seul le résultat net est publié) ou compléter les contacts (onglet À contacter).
 * Ouvert à tous les profils ; les filtres (statut, plateforme, secteur) sont à gauche.
 */
export default async function TriPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const gap: TriGap = sp.gap === "phone" || sp.gap === "email" ? sp.gap : "any";
  const sector = sp.sector?.trim() || undefined;
  // Onglets classés par score : croissant par défaut (les moins bien notés d'abord), « desc » pour les mieux notés d'abord.
  const order: TriOrder = sp.order === "desc" ? "desc" : "asc";
  const status = isFilterStatus(sp.status) && sp.status !== ARCHIVED ? sp.status : undefined;
  // Onglet « À contacter » : remplir les fiches par pertinence (et par secteur, plus bas).
  const relevance = sp.relevance === "EXTREMELY" || sp.relevance === "VERY" || sp.relevance === "MEDIUM" ? sp.relevance : undefined;

  // Fiches importées pas encore complétées (site analysé, CMS détecté) : complétées pendant qu'on trie, bandeau au-dessus de la carte.
  const [pendingEnrich, totals] = await Promise.all([pendingCount(), triTotals()]);
  // Sans onglet choisi (ou ancien lien), on ouvre le premier onglet qui a des fiches.
  const mode: TriView = isTriView(sp.mode) ? sp.mode : (TRI_VIEWS.find((m) => totals[m] > 0) ?? "shopify");
  // La plateforme est fixée par les onglets Shopify et PrestaShop : le filtre ne sert que pour « Autres » et « À contacter ».
  // Onglets Tier et Résultat : même carte (choix du Tier), la seconde montre le résultat net publié.
  const tierLike = mode === "tier" || mode === "resultat";
  const cmsFilterable = mode === "autres" || mode === "contacts" || tierLike;
  const cms = cmsFilterable && (sp.cms === "none" || (sp.cms && Object.hasOwn(companyCmsLabels, sp.cms))) ? sp.cms : undefined;
  const rel = mode === "contacts" ? relevance : undefined;
  const [{ ids, total, sectors, statuses, all, platforms, relevances }, competitorOptions, user, sectorOptions] = await Promise.all([
    triCandidates({ mode, sector, status, cms, relevance: rel, gap, order }),
    getCompetitorOptions(),
    currentUser(),
    getSectorOptions(),
  ]);
  const categoryNames = mode === "presta" ? sectorNames(await getSectorExtras()) : [];
  const rows = ids.length
    ? await prisma.company.findMany({ where: { id: { in: ids } }, include: { contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] } } })
    : [];
  const byId = new Map(rows.map((c) => [c.id, c]));
  const items: TriItem[] = ids
    .map((id) => byId.get(id))
    .filter((c): c is NonNullable<typeof c> => !!c)
    .map((c) => ({
      id: c.id,
      name: c.name,
      status: c.status,
      relevance: c.relevance,
      linkedin: c.linkedin,
      competitors: competitorsOf(c.tags),
      sector: c.sector,
      // Recherche Pappers / annuaire (onglet « À contacter ») : pas encore faite, faite avec SIREN, ou faite sans rien trouver (à compléter à la main).
      registry: c.registryCheckedAt ? (c.siren ? "found" : "none") : null,
      // Mentions légales du site : pas encore lues, email ou téléphone trouvé, ou rien (à chercher à la main).
      legal: c.legalFound === null ? null : c.legalFound ? "found" : "none",
      siren: c.siren,
      // Fiche sans pertinence : ce que le score Parcel propose (onglet « À contacter » : déjà classée, rien à proposer).
      suggestion: mode === "contacts" || tierLike ? undefined : suggestionFor(c),
      facts: {
        companyWebsite: c.website,
        // Onglet PrestaShop : sans secteur, la catégorie lue sur la page d'accueil du site (ou déduite du nom) est proposée, « Généraliste & divers » à défaut (à confirmer sur le site).
        companySector: mode === "presta" ? (() => { const k = categoryOf(c, categoryNames); return k.suggested ? `${k.category} (suggéré)` : k.category; })() : c.sector,
        companyCity: c.city,
        companyScore: c.score,
        companySize: c.size,
        companyRevenue: c.revenue,
        companyRevenueYear: c.revenueYear,
        companyNetIncome: c.netIncome,
        companyNetIncomeYear: c.netIncomeYear,
        companyNotes: c.notes,
        companyProductCount: c.productCount,
        companyAvgPrice: c.avgPrice,
        companyMonthlyVisits: c.monthlyVisits,
        companyCms: c.cms ? companyCmsLabels[c.cms] : null,
      },
      contacts: sortContacts(c.contacts).map((k) => ({
        id: k.id,
        name: k.name,
        role: k.role,
        isDecisionMaker: k.isDecisionMaker,
        phones: phonesOf(k),
        emails: [k.email, k.email2].filter((m): m is string => !!m?.trim()),
        linkedin: k.linkedin,
        stopped: k.stoppedChannels,
      })),
    }));

  const href = (patch: Record<string, string | undefined>) => {
    const next: Record<string, string | undefined> = { mode, gap: gap !== "any" ? gap : undefined, sector, status, cms, relevance: rel, order: order === "desc" ? "desc" : undefined, ...patch };
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) params.set(k, v);
    return `/tri${params.toString() ? `?${params.toString()}` : ""}`;
  };
  const statusCount = Object.fromEntries(statuses.map((s) => [s.status, s.n]));
  const statusTotal = all;
  const active = (on: boolean, idle: string) => (on ? `${FILTER_ACTIVE} shadow-sm` : idle);

  return (
    <div className="flex flex-col gap-4 md:gap-6 lg:flex-row lg:items-start">
      <MobileFold id="tri-filters" label="Filtres du tri">
      <aside className="flex w-full shrink-0 flex-col gap-6 rounded-2xl border border-black/10 bg-white p-5 shadow-sm max-md:mt-2 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:w-72 lg:overflow-y-auto">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tri</h1>
          <p className="text-sm text-slate-500">Remplis les fiches une par une, en quelques gestes.</p>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          {(
            [
              ["shopify", "Shopify"],
              ["presta", "PrestaShop"],
              ["tier", "Tier"],
              ["resultat", "Résultat"],
              // Fiches sans pertinence d'une autre plateforme (ou sans plateforme) : l'onglet n'apparaît que s'il y en a, pour qu'aucune fiche ne reste sans onglet.
              ...(totals.autres > 0 || mode === "autres" ? ([["autres", "Autres"]] as const) : []),
              ["contacts", "À contacter"],
            ] as const
          ).map(([m, text]) => (
            <Link
              key={m}
              href={href({ mode: m, sector: undefined, status: undefined, gap: undefined, cms: undefined, relevance: undefined })}
              className={`flex min-w-0 flex-col items-center whitespace-nowrap rounded-lg px-1 py-1.5 text-center text-xs font-semibold transition-all ${mode === m ? "bg-amber-800 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
            >
              {text}
              <span className="text-xs font-medium tabular-nums opacity-70">{totals[m].toLocaleString("fr-FR")}</span>
            </Link>
          ))}
        </div>
        <p className="-mt-3 text-xs text-slate-500">
          {mode === "shopify"
            ? "Les boutiques Shopify sans critère de pertinence, classées par score de pertinence Parcel."
            : mode === "presta"
              ? "Les boutiques PrestaShop sans critère de pertinence, classées par score de pertinence Parcel."
              : mode === "tier"
                ? "Les fiches sans chiffre d'affaires ni résultat publié : Entrée ouvre la recherche Pappers, puis choisis le Tier."
              : mode === "resultat"
                ? "Les fiches sans chiffre d'affaires publié, mais avec un résultat net : choisis le Tier d'après lui (Entrée ouvre Pappers)."
              : mode === "autres"
                ? "Les entreprises sans critère de pertinence dont la plateforme n'est ni Shopify ni PrestaShop (ou inconnue)."
                : `Les entreprises déjà classées en pertinence (hors « Peu », quelle que soit la plateforme), pas encore prospectées, à qui il manque des contacts : une fiche en sort toute seule avec ${TRI_EMAILS} emails et ${TRI_MOBILES} mobile 06/07, ou avec « Terminé » quand tu as fini de la compléter.`}
        </p>

        {mode !== "contacts" && !tierLike && (
          <div className="flex flex-col gap-2.5">
            <span className={sectionTitle}>Ordre</span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["asc", "Score croissant"],
                  ["desc", "Score décroissant"],
                ] as const
              ).map(([o, text]) => (
                <Link key={o} href={href({ order: o === "desc" ? "desc" : undefined })} className={`${chipBase} ${active(order === o, "border-black/10 bg-slate-50 text-slate-700 hover:bg-slate-100")}`} data-testid={`order-${o}`}>
                  {text}
                </Link>
              ))}
            </div>
            <p className="text-xs text-slate-500">Score de pertinence Parcel : {order === "asc" ? "les moins bien notés d'abord, pour écarter vite." : "les mieux notés d'abord."}</p>
          </div>
        )}

        {mode === "contacts" && (
          <div className="flex flex-col gap-2.5">
            <span className={sectionTitle}>Ce qui manque</span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["any", "Emails ou mobile"],
                  ["phone", "Mobile 06/07"],
                  ["email", "Emails"],
                ] as const
              ).map(([g, text]) => (
                <Link key={g} href={href({ gap: g === "any" ? undefined : g })} className={`${chipBase} ${active(gap === g, "border-black/10 bg-slate-50 text-slate-700 hover:bg-slate-100")}`}>
                  {text}
                </Link>
              ))}
            </div>
          </div>
        )}

        {mode === "contacts" && (
          <div className="flex flex-col gap-2.5" data-testid="tri-relevance-filter">
            <span className={sectionTitle}>Pertinence</span>
            <div className="flex flex-wrap gap-1.5">
              <Link href={href({ relevance: undefined })} className={`${chipBase} ${!rel ? "border-slate-800 bg-slate-800 text-white" : "border-black/10 bg-slate-50 text-slate-600 hover:bg-slate-100"}`}>
                Toutes
              </Link>
              {(["EXTREMELY", "VERY", "MEDIUM"] as const).map((r) => {
                const n = relevances.find((x) => x.relevance === r)?.n ?? 0;
                return (
                  (n > 0 || rel === r) && (
                    <Link key={r} href={href({ relevance: rel === r ? undefined : r })} className={`${chipBase} ${active(rel === r, "border-black/10 bg-slate-50 text-slate-700 hover:bg-slate-100")}`}>
                      {companyRelevanceLabels[r]} <span className="font-medium tabular-nums opacity-60">{n.toLocaleString("fr-FR")}</span>
                    </Link>
                  )
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <span className={sectionTitle}>Statut</span>
          <div className="flex flex-wrap gap-1.5">
            <Link href={href({ status: undefined })} className={`${chipBase} ${!status ? "border-slate-800 bg-slate-800 text-white" : "border-black/10 bg-slate-50 text-slate-600 hover:bg-slate-100"}`}>
              Tous <span className="font-medium tabular-nums opacity-60">{statusTotal.toLocaleString("fr-FR")}</span>
            </Link>
            {FILTER_STATUS_ORDER.filter((s) => s !== ARCHIVED)
              .filter((s) => (statusCount[s] ?? 0) > 0 || status === s)
              .map((s) => (
                <Link key={s} href={href({ status: status === s ? undefined : s })} className={`${chipBase} ${active(status === s, filterStatusChip(s))}`}>
                  {filterStatusLabel(s)} <span className="font-medium tabular-nums opacity-60">{(statusCount[s] ?? 0).toLocaleString("fr-FR")}</span>
                </Link>
              ))}
          </div>
        </div>

        {cmsFilterable && (
        <div className="flex flex-col gap-2.5">
          <span className={sectionTitle}>Plateforme</span>
          <div className="flex flex-wrap gap-1.5">
            <Link href={href({ cms: undefined })} className={`${chipBase} ${!cms ? "border-slate-800 bg-slate-800 text-white" : "border-black/10 bg-slate-50 text-slate-600 hover:bg-slate-100"}`}>
              Toutes
            </Link>
            {platforms.map((p) => (
              <Link key={p.cms} href={href({ cms: cms === p.cms ? undefined : p.cms })} className={`${chipBase} ${active(cms === p.cms, "border-black/10 bg-slate-50 text-slate-700 hover:bg-slate-100")}`}>
                {p.cms === "none" ? "Non renseignée" : companyCmsLabels[p.cms as keyof typeof companyCmsLabels]}{" "}
                <span className="font-medium tabular-nums opacity-60">{p.n.toLocaleString("fr-FR")}</span>
              </Link>
            ))}
          </div>
        </div>
        )}

        <div className="flex flex-col gap-2.5">
          <span className={sectionTitle}>{mode === "presta" ? "Catégorie de boutique" : "Secteur"}</span>
          {mode === "presta" && <p className="-mt-1 text-xs text-slate-500">Le secteur de la fiche, ou une suggestion déduite du nom et du site quand il manque. À confirmer sur le site.</p>}
          <div className="flex max-h-72 flex-col gap-1 overflow-y-auto pr-1">
            <Link href={href({ sector: undefined })} className={`flex items-center justify-between rounded-lg px-3 py-1.5 text-sm ${!sector ? "bg-slate-800 font-semibold text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {mode === "presta" ? "Toutes les catégories" : "Tous les secteurs"}
            </Link>
            {sectors.map((s) => (
              <Link
                key={s.sector}
                href={href({ sector: sector?.toLowerCase() === s.sector.toLowerCase() ? undefined : s.sector })}
                className={`flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-sm ${
                  sector?.toLowerCase() === s.sector.toLowerCase() ? `${FILTER_ACTIVE} font-semibold` : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span className="truncate">{s.sector === "none" ? (mode === "presta" ? "Sans catégorie" : "Sans secteur (à classer)") : s.sector}</span>
                <span className="text-xs tabular-nums opacity-60">{s.n.toLocaleString("fr-FR")}</span>
              </Link>
            ))}
            {sectors.length === 0 && <p className="px-3 text-xs text-slate-400">{mode === "presta" ? "Aucune boutique à classer." : "Aucun secteur renseigné."}</p>}
          </div>
        </div>
      </aside>
      </MobileFold>

      <main className="min-w-0 flex-1 pb-10">
        {pendingEnrich > 0 && user?.role !== "RESTRICTED" && <EnrichProgress initialRemaining={pendingEnrich} />}
        <TriSession key={`${mode}|${gap}|${sector ?? ""}|${status ?? ""}|${cms ?? ""}|${rel ?? ""}|${order}`} mode={mode === "contacts" ? mode : tierLike ? "tier" : "relevance"} items={items} total={total} competitorOptions={competitorOptions} sectors={sectorOptions} canDelete={!!user && user.role !== "RESTRICTED"} />
      </main>
    </div>
  );
}
